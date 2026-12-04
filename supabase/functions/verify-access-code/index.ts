import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  getAdminClient,
  normalizeBrowserToken,
  sha256Hex,
  verifyVisitorOrAdmin,
} from '../_shared/auth.ts';

const MAX_ATTEMPTS = 25;
const LOCKOUT_MS = 60 * 60 * 1000;

interface RateLimitRow {
  ip_hash: string;
  attempts: number;
  window_started_at: string;
  blocked_until: string | null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    if (req.method === 'GET') {
      const check = await verifyVisitorOrAdmin(req);
      if (!check.authorized) {
        return jsonResponse({ authorized: false }, 401);
      }
      return jsonResponse({
        authorized: true,
        role: check.role,
        expiresAt: 'expiresAt' in check ? check.expiresAt : null,
      });
    }

    if (req.method === 'DELETE') {
      const check = await verifyVisitorOrAdmin(req);
      if (check.authorized && check.role === 'visitor' && 'sessionId' in check && check.sessionId) {
        await check.supabase
          .from('access_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', check.sessionId)
          .is('revoked_at', null);
      }
      return jsonResponse({ signedOut: true });
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    const supabase = getAdminClient();
    const now = new Date();
    const nowMs = now.getTime();

    const body = (await req.json().catch(() => ({}))) as {
      code?: unknown;
      browserId?: unknown;
    };
    const rawCode = typeof body.code === 'string' ? body.code.trim() : '';
    const browserToken =
      normalizeBrowserToken(body.browserId) ??
      normalizeBrowserToken(req.headers.get('x-browser-id'));

    if (!browserToken) {
      return jsonResponse({ error: 'Browser verification token is required.' }, 400);
    }

    const rateKey = await sha256Hex(`rl:v2:browser:${browserToken}`);
    const { data: limitRow } = await supabase
      .from('access_rate_limits')
      .select('ip_hash, attempts, window_started_at, blocked_until')
      .eq('ip_hash', rateKey)
      .maybeSingle<RateLimitRow>();

    if (limitRow?.blocked_until) {
      const blockedUntilMs = new Date(limitRow.blocked_until).getTime();
      if (blockedUntilMs > nowMs) {
        const retryAfterSeconds = Math.max(1, Math.ceil((blockedUntilMs - nowMs) / 1000));
        return jsonResponse(
          {
            error: 'Too many invalid attempts. Please try again in an hour.',
            retryAfterSeconds,
            attemptsRemaining: 0,
          },
          429
        );
      }
    }

    const recordInvalidAttempt = async (
      customMessage?: string,
      statusOverride?: number
    ) => {
      const priorLockExpired =
        Boolean(limitRow?.blocked_until) &&
        new Date(limitRow!.blocked_until!).getTime() <= nowMs;
      const previousAttempts =
        !limitRow || priorLockExpired || limitRow.attempts >= MAX_ATTEMPTS
          ? 0
          : limitRow.attempts;
      const nextAttempts = previousAttempts + 1;
      const shouldLock = nextAttempts >= MAX_ATTEMPTS;

      await supabase.from('access_rate_limits').upsert({
        ip_hash: rateKey,
        attempts: nextAttempts,
        window_started_at:
          previousAttempts === 0 ? now.toISOString() : limitRow!.window_started_at,
        blocked_until: shouldLock ? new Date(nowMs + LOCKOUT_MS).toISOString() : null,
      });

      if (shouldLock) {
        return jsonResponse(
          {
            error: 'Too many invalid attempts. Please try again in an hour.',
            retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000),
            attemptsRemaining: 0,
          },
          429
        );
      }

      return jsonResponse(
        {
          error: customMessage ?? 'Invalid, already used, or expired access code.',
          attemptsRemaining: Math.max(0, MAX_ATTEMPTS - nextAttempts),
        },
        statusOverride ?? 401
      );
    };

    if (!/^\d{6}$/.test(rawCode)) {
      return await recordInvalidAttempt('Access code must be 6 digits.', 400);
    }

    const codeHash = await sha256Hex(`code:${rawCode}`);
    const browserHash = await sha256Hex(`browser:${browserToken}`);

    let hasBrowserColumns = true;
    let hasUsedAtColumn = true;

    let codeRow: {
      id: string;
      is_active: boolean;
      expires_at: string | null;
      revoked_at: string | null;
      used_at: string | null;
      bound_browser_hash: string | null;
      bound_at: string | null;
    } | null = null;

    const primaryLookup = await supabase
      .from('access_codes')
      .select('id, is_active, expires_at, revoked_at, used_at, bound_browser_hash, bound_at')
      .eq('code_hash', codeHash)
      .maybeSingle();

    if (
      primaryLookup.error &&
      (primaryLookup.error.code === '42703' ||
        primaryLookup.error.message?.includes('bound_browser_hash') ||
        primaryLookup.error.message?.includes('used_at'))
    ) {
      hasBrowserColumns = false;
      const usedFallback = await supabase
        .from('access_codes')
        .select('id, is_active, expires_at, revoked_at, used_at')
        .eq('code_hash', codeHash)
        .maybeSingle();

      if (
        usedFallback.error &&
        (usedFallback.error.code === '42703' ||
          usedFallback.error.message?.includes('used_at'))
      ) {
        hasUsedAtColumn = false;
        const legacyFallback = await supabase
          .from('access_codes')
          .select('id, is_active, expires_at, revoked_at')
          .eq('code_hash', codeHash)
          .maybeSingle();
        if (legacyFallback.data) {
          codeRow = {
            ...legacyFallback.data,
            used_at: null,
            bound_browser_hash: null,
            bound_at: null,
          };
        }
      } else if (usedFallback.data) {
        codeRow = {
          ...usedFallback.data,
          bound_browser_hash: null,
          bound_at: null,
        };
      }
    } else if (primaryLookup.data) {
      codeRow = primaryLookup.data;
    }

    const isCodeActive =
      Boolean(codeRow) &&
      codeRow!.is_active &&
      !codeRow!.revoked_at &&
      (!codeRow!.expires_at || new Date(codeRow!.expires_at).getTime() > nowMs);

    if (!isCodeActive) {
      return await recordInvalidAttempt();
    }

    const nowIso = now.toISOString();
    let didJustBind = false;

    if (hasBrowserColumns) {
      if (codeRow!.bound_browser_hash) {
        if (codeRow!.bound_browser_hash !== browserHash) {
          return await recordInvalidAttempt('This access code is tied to another browser.');
        }
      } else if (codeRow!.used_at) {
        return await recordInvalidAttempt();
      } else {
        const { data: claimed, error: claimErr } = await supabase
          .from('access_codes')
          .update({
            bound_browser_hash: browserHash,
            bound_at: nowIso,
            used_at: nowIso,
          })
          .eq('id', codeRow!.id)
          .is('bound_browser_hash', null)
          .is('used_at', null)
          .eq('is_active', true)
          .is('revoked_at', null)
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
          .select('id')
          .maybeSingle();

        if (claimErr || !claimed) {
          const { data: refreshed } = await supabase
            .from('access_codes')
            .select('bound_browser_hash, is_active, revoked_at, expires_at')
            .eq('id', codeRow!.id)
            .maybeSingle();
          if (
            refreshed?.bound_browser_hash &&
            refreshed.bound_browser_hash !== browserHash
          ) {
            return await recordInvalidAttempt('This access code is tied to another browser.');
          }
          return await recordInvalidAttempt();
        }
        didJustBind = true;
      }
    } else if (hasUsedAtColumn) {
      if (codeRow!.used_at) {
        return await recordInvalidAttempt();
      }
      const { data: claimed, error: claimErr } = await supabase
        .from('access_codes')
        .update({ used_at: nowIso })
        .eq('id', codeRow!.id)
        .is('used_at', null)
        .eq('is_active', true)
        .is('revoked_at', null)
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .select('id')
        .maybeSingle();

      if (claimErr || !claimed) {
        return await recordInvalidAttempt();
      }
      didJustBind = true;
    } else {
      const { count: priorUses } = await supabase
        .from('access_sessions')
        .select('id', { count: 'exact', head: true })
        .eq('access_code_id', codeRow!.id);

      if ((priorUses ?? 0) > 0) {
        return await recordInvalidAttempt();
      }
    }

    await supabase.from('access_rate_limits').delete().eq('ip_hash', rateKey);

    const rawBytes = new Uint8Array(32);
    crypto.getRandomValues(rawBytes);
    const sessionToken = Array.from(rawBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const tokenHash = await sha256Hex(sessionToken);

    const defaultTtlMs = 8 * 60 * 60 * 1000;
    let expiresAtMs = now.getTime() + defaultTtlMs;
    if (codeRow!.expires_at) {
      expiresAtMs = Math.min(expiresAtMs, new Date(codeRow!.expires_at).getTime());
    }
    const expiresAt = new Date(expiresAtMs).toISOString();

    let insertedSession: { id: string; created_at: string } | null = null;
    if (hasBrowserColumns) {
      const sessionInsert = await supabase
        .from('access_sessions')
        .insert({
          token_hash: tokenHash,
          access_code_id: codeRow!.id,
          browser_hash: browserHash,
          expires_at: expiresAt,
        })
        .select('id, created_at')
        .single();

      if (
        sessionInsert.error &&
        (sessionInsert.error.code === '42703' ||
          sessionInsert.error.message?.includes('browser_hash'))
      ) {
        const fallbackInsert = await supabase
          .from('access_sessions')
          .insert({
            token_hash: tokenHash,
            access_code_id: codeRow!.id,
            expires_at: expiresAt,
          })
          .select('id, created_at')
          .single();
        insertedSession = fallbackInsert.data;
      } else {
        insertedSession = sessionInsert.data;
      }
    } else {
      const fallbackInsert = await supabase
        .from('access_sessions')
        .insert({
          token_hash: tokenHash,
          access_code_id: codeRow!.id,
          expires_at: expiresAt,
        })
        .select('id, created_at')
        .single();
      insertedSession = fallbackInsert.data;
    }

    if (!insertedSession) {
      if (didJustBind) {
        await supabase
          .from('access_codes')
          .update(
            hasBrowserColumns
              ? { used_at: null, bound_browser_hash: null, bound_at: null }
              : { used_at: null }
          )
          .eq('id', codeRow!.id)
          .eq('used_at', nowIso);
      }
      return jsonResponse({ error: 'Unable to create session.' }, 500);
    }

    if (!hasUsedAtColumn && !hasBrowserColumns) {
      const { data: firstSession } = await supabase
        .from('access_sessions')
        .select('id')
        .eq('access_code_id', codeRow!.id)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (firstSession && firstSession.id !== insertedSession.id) {
        await supabase.from('access_sessions').delete().eq('id', insertedSession.id);
        return await recordInvalidAttempt();
      }
    }

    return jsonResponse({
      authorized: true,
      sessionToken,
      expiresAt,
      browserBound: hasBrowserColumns,
    });
  } catch {
    return jsonResponse({ error: 'Verification service unavailable.' }, 500);
  }
});
