import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  getAdminClient,
  normalizeBrowserToken,
  sha256Hex,
  verifyVisitorOrAdmin,
} from '../_shared/auth.ts';

const MAX_BROWSER_ATTEMPTS = 25;
const MAX_IP_ATTEMPTS = 25;
const DECAY_WINDOW_MS = 2 * 60 * 60 * 1000;

interface RateLimitRow {
  ip_hash: string;
  attempts: number;
  window_started_at: string;
  blocked_until: string | null;
}

function getBrowserBlockDurationMs(attempts: number): number {
  if (attempts >= 35) return 60 * 60 * 1000;
  if (attempts >= 30) return 30 * 60 * 1000;
  return 15 * 60 * 1000;
}

function getIpBlockDurationMs(attempts: number): number {
  if (attempts >= 35) return 60 * 60 * 1000;
  if (attempts >= 30) return 30 * 60 * 1000;
  return 15 * 60 * 1000;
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
    const clientIp =
      req.headers.get('cf-connecting-ip') ??
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      'unknown';
    const ipRateKey = await sha256Hex(`rl:ip:${clientIp}`);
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
    const browserRateKey = browserToken
      ? await sha256Hex(`rl:browser:${browserToken}`)
      : null;

    const rateKeys = browserRateKey ? [ipRateKey, browserRateKey] : [ipRateKey];
    const { data: limitRows } = await supabase
      .from('access_rate_limits')
      .select('ip_hash, attempts, window_started_at, blocked_until')
      .in('ip_hash', rateKeys);

    const typedRows = (limitRows ?? []) as RateLimitRow[];
    const ipLimitRow = typedRows.find((r) => r.ip_hash === ipRateKey) ?? null;
    const browserLimitRow = browserRateKey
      ? typedRows.find((r) => r.ip_hash === browserRateKey) ?? null
      : null;

    let maxBlockedUntilMs = 0;
    for (const row of typedRows) {
      if (row.blocked_until) {
        const ts = new Date(row.blocked_until).getTime();
        if (ts > maxBlockedUntilMs) maxBlockedUntilMs = ts;
      }
    }

    if (maxBlockedUntilMs > nowMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((maxBlockedUntilMs - nowMs) / 1000));
      return jsonResponse(
        {
          error: 'Too many invalid attempts. Please try again later.',
          retryAfterSeconds,
          attemptsRemaining: 0,
        },
        429
      );
    }

    const recordInvalidAttempt = async (
      customMessage?: string,
      statusOverride?: number
    ) => {
      const ipWindowExpired =
        !ipLimitRow ||
        nowMs - new Date(ipLimitRow.window_started_at).getTime() > DECAY_WINDOW_MS;
      const nextIpAttempts = ipWindowExpired ? 1 : ipLimitRow.attempts + 1;
      const ipBlockedMs =
        nextIpAttempts >= MAX_IP_ATTEMPTS
          ? getIpBlockDurationMs(nextIpAttempts)
          : 0;

      const upserts: RateLimitRow[] = [
        {
          ip_hash: ipRateKey,
          attempts: nextIpAttempts,
          window_started_at: ipWindowExpired
            ? now.toISOString()
            : ipLimitRow!.window_started_at,
          blocked_until:
            ipBlockedMs > 0 ? new Date(nowMs + ipBlockedMs).toISOString() : null,
        },
      ];

      let nextBrowserAttempts = 0;
      let browserBlockedMs = 0;
      if (browserRateKey) {
        const browserWindowExpired =
          !browserLimitRow ||
          nowMs - new Date(browserLimitRow.window_started_at).getTime() > DECAY_WINDOW_MS;
        nextBrowserAttempts = browserWindowExpired
          ? 1
          : browserLimitRow.attempts + 1;
        browserBlockedMs =
          nextBrowserAttempts >= MAX_BROWSER_ATTEMPTS
            ? getBrowserBlockDurationMs(nextBrowserAttempts)
            : 0;

        upserts.push({
          ip_hash: browserRateKey,
          attempts: nextBrowserAttempts,
          window_started_at: browserWindowExpired
            ? now.toISOString()
            : browserLimitRow!.window_started_at,
          blocked_until:
            browserBlockedMs > 0
              ? new Date(nowMs + browserBlockedMs).toISOString()
              : null,
        });
      }

      await supabase.from('access_rate_limits').upsert(upserts);

      const maxBlockMs = Math.max(ipBlockedMs, browserBlockedMs);
      if (maxBlockMs > 0) {
        return jsonResponse(
          {
            error: 'Too many invalid attempts. Please try again later.',
            retryAfterSeconds: Math.ceil(maxBlockMs / 1000),
            attemptsRemaining: 0,
          },
          429
        );
      }

      const ipRemaining = Math.max(0, MAX_IP_ATTEMPTS - nextIpAttempts);
      const browserRemaining = browserRateKey
        ? Math.max(0, MAX_BROWSER_ATTEMPTS - nextBrowserAttempts)
        : ipRemaining;
      const attemptsRemaining = Math.min(ipRemaining, browserRemaining);

      return jsonResponse(
        {
          error: customMessage ?? 'Invalid, already used, or expired access code.',
          attemptsRemaining,
        },
        statusOverride ?? 401
      );
    };

    if (!browserToken) {
      return await recordInvalidAttempt('Browser verification token is required.', 400);
    }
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
        // Legacy one-time code already redeemed prior to browser-binding migration
        return await recordInvalidAttempt();
      } else {
        // Atomically bind this code on first use to this browser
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

    if (browserRateKey) {
      await supabase.from('access_rate_limits').delete().eq('ip_hash', browserRateKey);
    }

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
