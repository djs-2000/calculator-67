import crypto from 'crypto';
import type { Express, Request } from 'express';
import {
  getSupabaseAdmin,
  normalizeBrowserToken,
  sendUnconfigured,
  sha256Hex,
} from './config.js';

const MAX_ATTEMPTS = 25;
const LOCKOUT_MS = 60 * 60 * 1000;

interface RateLimitRow {
  ip_hash: string;
  attempts: number;
  window_started_at: string;
  blocked_until: string | null;
}

export type StaffRole = 'admin' | 'code_manager';

async function getStaffContext(req: Request, allowedRoles: StaffRole[]) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { unconfigured: true as const };

  const authHeader = req.headers.authorization ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  const { data: userData, error } = await supabase.auth.getUser(token);
  if (error || !userData?.user) return null;

  const { data: adminRow } = await supabase
    .from('admin_users')
    .select('user_id, email, role')
    .eq('user_id', userData.user.id)
    .in('role', allowedRoles)
    .maybeSingle();

  if (!adminRow) return null;
  return {
    supabase,
    user: userData.user,
    admin: adminRow as { user_id: string; email: string; role: StaffRole },
  };
}

export async function requireAdmin(req: Request) {
  return getStaffContext(req, ['admin']);
}

export async function requireCodeManager(req: Request) {
  return getStaffContext(req, ['admin', 'code_manager']);
}

export async function verifyVisitorOrAdmin(req: Request) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { authorized: false as const, unconfigured: true as const };

  const staffCheck = await requireCodeManager(req);
  if (staffCheck && !('unconfigured' in staffCheck)) {
    return {
      authorized: true as const,
      role: staffCheck.admin.role,
      supabase,
    };
  }

  const rawSession = req.headers['x-access-session'];
  const sessionToken = typeof rawSession === 'string' ? rawSession.trim() : '';
  if (!sessionToken) return { authorized: false as const };

  const tokenHash = sha256Hex(sessionToken);

  type SessionRecord = {
    id: string;
    expires_at: string;
    revoked_at: string | null;
    access_code_id: string;
    browser_hash?: string | null;
    access_codes:
      | {
          is_active: boolean;
          revoked_at: string | null;
          expires_at: string | null;
          bound_browser_hash?: string | null;
        }
      | Array<{
          is_active: boolean;
          revoked_at: string | null;
          expires_at: string | null;
          bound_browser_hash?: string | null;
        }>;
  };

  let session: SessionRecord | null = null;
  const primary = await supabase
    .from('access_sessions')
    .select(
      'id, expires_at, revoked_at, access_code_id, browser_hash, access_codes!inner(is_active, revoked_at, expires_at, bound_browser_hash)'
    )
    .eq('token_hash', tokenHash)
    .is('revoked_at', null)
    .maybeSingle();

  if (
    primary.error &&
    (primary.error.code === '42703' ||
      primary.error.message?.includes('browser_hash') ||
      primary.error.message?.includes('bound_browser_hash'))
  ) {
    const fallback = await supabase
      .from('access_sessions')
      .select(
        'id, expires_at, revoked_at, access_code_id, access_codes!inner(is_active, revoked_at, expires_at)'
      )
      .eq('token_hash', tokenHash)
      .is('revoked_at', null)
      .maybeSingle();
    session = (fallback.data as SessionRecord | null) ?? null;
  } else {
    session = (primary.data as SessionRecord | null) ?? null;
  }

  if (!session) return { authorized: false as const };
  const now = Date.now();
  if (new Date(session.expires_at).getTime() <= now) {
    return { authorized: false as const };
  }

  const codeInfo = Array.isArray(session.access_codes)
    ? session.access_codes[0]
    : session.access_codes;
  if (!codeInfo || !codeInfo.is_active || codeInfo.revoked_at) {
    return { authorized: false as const };
  }
  if (codeInfo.expires_at && new Date(codeInfo.expires_at).getTime() <= now) {
    return { authorized: false as const };
  }

  const expectedBrowserHash =
    session.browser_hash ?? codeInfo.bound_browser_hash ?? null;
  if (expectedBrowserHash) {
    const rawBrowser = req.headers['x-browser-id'];
    const browserToken = normalizeBrowserToken(
      Array.isArray(rawBrowser) ? rawBrowser[0] : rawBrowser
    );
    if (!browserToken) {
      return { authorized: false as const };
    }
    const incomingBrowserHash = sha256Hex(`browser:${browserToken}`);
    if (incomingBrowserHash !== expectedBrowserHash) {
      return { authorized: false as const };
    }
    if (
      codeInfo.bound_browser_hash &&
      codeInfo.bound_browser_hash !== incomingBrowserHash
    ) {
      return { authorized: false as const };
    }
  }

  return {
    authorized: true as const,
    role: 'visitor' as const,
    expiresAt: session.expires_at,
    sessionId: session.id,
    supabase,
  };
}

export function registerAccessRoutes(app: Express): void {
  // Verify visitor access code (rate-limited, server-side hash check)
  app.post('/api/access/verify', async (req, res) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      sendUnconfigured(res);
      return;
    }

    const now = new Date();
    const nowMs = now.getTime();

    const body = (req.body ?? {}) as { code?: unknown; browserId?: unknown };
    const rawCode = typeof body.code === 'string' ? body.code.trim() : '';
    const rawBrowserHeader = req.headers['x-browser-id'];
    const browserToken =
      normalizeBrowserToken(body.browserId) ??
      normalizeBrowserToken(
        Array.isArray(rawBrowserHeader) ? rawBrowserHeader[0] : rawBrowserHeader
      );

    if (!browserToken) {
      res.status(400).json({ error: 'Browser verification token is required.' });
      return;
    }

    const browserRateKey = sha256Hex(`rl:v2:browser:${browserToken}`);
    const { data: limitRow } = await supabase
      .from('access_rate_limits')
      .select('ip_hash, attempts, window_started_at, blocked_until')
      .eq('ip_hash', browserRateKey)
      .maybeSingle<RateLimitRow>();

    if (limitRow?.blocked_until) {
      const blockedUntilMs = new Date(limitRow.blocked_until).getTime();
      if (blockedUntilMs > nowMs) {
        const retryAfterSeconds = Math.max(1, Math.ceil((blockedUntilMs - nowMs) / 1000));
        res.status(429).json({
          error: 'Too many invalid attempts. Please try again in an hour.',
          retryAfterSeconds,
          attemptsRemaining: 0,
        });
        return;
      }
    }

    const sendInvalidAttempt = async (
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
        ip_hash: browserRateKey,
        attempts: nextAttempts,
        window_started_at:
          previousAttempts === 0 ? now.toISOString() : limitRow!.window_started_at,
        blocked_until: shouldLock ? new Date(nowMs + LOCKOUT_MS).toISOString() : null,
      });

      if (shouldLock) {
        res.status(429).json({
          error: 'Too many invalid attempts. Please try again in an hour.',
          retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000),
          attemptsRemaining: 0,
        });
        return;
      }

      res.status(statusOverride ?? 401).json({
        error: customMessage ?? 'Invalid, already used, or expired access code.',
        attemptsRemaining: Math.max(0, MAX_ATTEMPTS - nextAttempts),
      });
    };

    if (!/^\d{6}$/.test(rawCode)) {
      await sendInvalidAttempt('Access code must be 6 digits.', 400);
      return;
    }

    const codeHash = sha256Hex(`code:${rawCode}`);
    const browserHash = sha256Hex(`browser:${browserToken}`);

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
      (!codeRow!.expires_at ||
        new Date(codeRow!.expires_at).getTime() > nowMs);

    if (!isCodeActive) {
      await sendInvalidAttempt();
      return;
    }

    const nowIso = now.toISOString();
    let didJustBind = false;

    if (hasBrowserColumns) {
      if (codeRow!.bound_browser_hash) {
        if (codeRow!.bound_browser_hash !== browserHash) {
          await sendInvalidAttempt('This access code is tied to another browser.');
          return;
        }
      } else if (codeRow!.used_at) {
        await sendInvalidAttempt();
        return;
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
            .select('bound_browser_hash')
            .eq('id', codeRow!.id)
            .maybeSingle();
          if (
            refreshed?.bound_browser_hash &&
            refreshed.bound_browser_hash !== browserHash
          ) {
            await sendInvalidAttempt('This access code is tied to another browser.');
            return;
          }
          await sendInvalidAttempt();
          return;
        }
        didJustBind = true;
      }
    } else if (hasUsedAtColumn) {
      if (codeRow!.used_at) {
        await sendInvalidAttempt();
        return;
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
        await sendInvalidAttempt();
        return;
      }
      didJustBind = true;
    } else {
      const { count: priorUses } = await supabase
        .from('access_sessions')
        .select('id', { count: 'exact', head: true })
        .eq('access_code_id', codeRow!.id);

      if ((priorUses ?? 0) > 0) {
        await sendInvalidAttempt();
        return;
      }
    }

    if (browserRateKey) {
      await supabase.from('access_rate_limits').delete().eq('ip_hash', browserRateKey);
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(sessionToken);

    let expiresAtMs = now.getTime() + 8 * 60 * 60 * 1000;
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
      res.status(500).json({ error: 'Unable to issue session.' });
      return;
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
        await sendInvalidAttempt();
        return;
      }
    }

    res.json({
      authorized: true,
      sessionToken,
      expiresAt,
      browserBound: hasBrowserColumns,
    });
  });

  app.get('/api/access/session', async (req, res) => {
    const check = await verifyVisitorOrAdmin(req);
    if ('unconfigured' in check && check.unconfigured) {
      sendUnconfigured(res);
      return;
    }
    if (!check.authorized) {
      res.status(401).json({ authorized: false });
      return;
    }
    res.json({
      authorized: true,
      role: check.role,
      expiresAt: 'expiresAt' in check ? check.expiresAt : null,
    });
  });

  app.delete('/api/access/session', async (req, res) => {
    const check = await verifyVisitorOrAdmin(req);
    if (check.authorized && check.role === 'visitor' && 'sessionId' in check && check.sessionId) {
      await check.supabase
        .from('access_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', check.sessionId)
        .is('revoked_at', null);
    }
    res.json({ signedOut: true });
  });
}
