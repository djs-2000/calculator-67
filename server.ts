import crypto from 'crypto';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
const ACCESS_TOKEN_SECRET = (process.env.ACCESS_TOKEN_SECRET ?? '').trim();

function isSupabaseConfigured(): boolean {
  return (
    Boolean(SUPABASE_URL) &&
    Boolean(SUPABASE_SERVICE_ROLE_KEY) &&
    !SUPABASE_URL.includes('your-project-ref') &&
    !SUPABASE_SERVICE_ROLE_KEY.includes('your-supabase')
  );
}

let cachedAdminClient: SupabaseClient | null = null;
function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cachedAdminClient;
}

function sha256Hex(input: string): string {
  return crypto
    .createHash('sha256')
    .update(`${ACCESS_TOKEN_SECRET}:${input}`)
    .digest('hex');
}

function generateSecureCode(length = 6): string {
  const digits = '0123456789';
  let out = '';
  while (out.length < length) {
    const bytes = crypto.randomBytes(length * 2);
    for (const byte of bytes) {
      if (byte >= 250) continue; // avoid modulo bias
      out += digits[byte % 10];
      if (out.length === length) break;
    }
  }
  return out;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function isValidHttpUrl(value: string): boolean {
  if (value.startsWith('/')) return value.length > 1;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function requireAdmin(req: Request) {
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
    .eq('role', 'admin')
    .maybeSingle();

  if (!adminRow) return null;
  return { supabase, user: userData.user, admin: adminRow };
}

function normalizeBrowserToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 128) return null;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

async function verifyVisitorOrAdmin(req: Request) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { authorized: false as const, unconfigured: true as const };

  const adminCheck = await requireAdmin(req);
  if (adminCheck && !('unconfigured' in adminCheck)) {
    return { authorized: true as const, role: 'admin' as const, supabase };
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
      .select('id, expires_at, revoked_at, access_code_id, access_codes!inner(is_active, revoked_at, expires_at)')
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

function sendUnconfigured(res: Response) {
  res.status(503).json({
    error:
      'Supabase server credentials are not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your environment.',
    unconfigured: true,
  });
}

const MAX_ATTEMPTS = 25;
const LOCKOUT_MS = 60 * 60 * 1000;

interface RateLimitRow {
  ip_hash: string;
  attempts: number;
  window_started_at: string;
  blocked_until: string | null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      supabaseConfigured: isSupabaseConfigured(),
    });
  });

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

  const LEGACY_CATEGORY_MAP: Record<string, { name: string; slug: string }> = {
    arcade: { name: 'Spatial Mechanics', slug: 'spatial-mechanics' },
    puzzle: { name: 'Number & Grid', slug: 'number-grid' },
    strategy: { name: 'Tactics & Logic', slug: 'tactics-logic' },
    racing: { name: 'Physics & Motion', slug: 'physics-motion' },
    platformer: { name: 'Sequence & Timing', slug: 'sequence-timing' },
    multiplayer: { name: 'Collaborative', slug: 'collaborative' },
    casual: { name: 'Quick Reference', slug: 'quick-reference' },
    other: { name: 'General', slug: 'general' },
  };

  const LEGACY_GUIDE_MAP: Record<
    string,
    { slug: string; title: string; description: string; thumbnail_url: string }
  > = {
    snake: {
      slug: 'grid-path',
      title: 'Grid Pathing Guide',
      description:
        'Step-by-step guide to Hamiltonian path planning, turning radius control, and spatial efficiency on a bounded grid.',
      thumbnail_url: 'builtin:grid-path',
    },
    '2048': {
      slug: 'powers-merge',
      title: 'Powers of Two Merge Guide',
      description:
        'Walkthrough of corner-anchoring heuristics, monotonic row ordering, and exponential tile-merging on a 4x4 grid.',
      thumbnail_url: 'builtin:powers-merge',
    },
    breakout: {
      slug: 'elastic-reflection',
      title: 'Elastic Reflection Guide',
      description:
        'Visual guide to rebound angle geometry, momentum deflection, and target-clearing sequencing with a live canvas.',
      thumbnail_url: 'builtin:elastic-reflection',
    },
    minesweeper: {
      slug: 'adjacency-deduction',
      title: 'Adjacency Deduction Guide',
      description:
        'Logical deduction guide covering numeric neighborhood constraints and safe-cell elimination on a matrix.',
      thumbnail_url: 'builtin:adjacency-deduction',
    },
    lichess: {
      slug: 'open-chess-study',
      title: 'Classical Board Tactics Guide',
      description:
        'Structured guide to opening principles, tactical forks, endgame calculation, and official external study boards.',
      thumbnail_url: '',
    },
    'slow-roads': {
      slug: 'procedural-terrain',
      title: 'Procedural Horizon Guide',
      description:
        'Guide to procedural terrain generation, steering curve dynamics, and endless horizon rendering at the official showcase.',
      thumbnail_url: '',
    },
  };

  // Protected guides catalog endpoint
  app.get('/api/guides', async (req, res) => {
    const check = await verifyVisitorOrAdmin(req);
    if ('unconfigured' in check && check.unconfigured) {
      sendUnconfigured(res);
      return;
    }
    if (!check.authorized) {
      res.status(401).json({ error: 'Authorization required.' });
      return;
    }

    const [{ data: rawCategories, error: catErr }, { data: rawItems, error: itemErr }] =
      await Promise.all([
        check.supabase
          .from('game_categories')
          .select('id, name, slug, sort_order')
          .order('sort_order', { ascending: true }),
        check.supabase
          .from('games')
          .select('id, slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active, created_at')
          .eq('is_active', true)
          .order('title', { ascending: true }),
      ]);

    if (catErr || itemErr) {
      res.status(500).json({ error: 'Unable to load guides catalog.' });
      return;
    }

    const categories = (rawCategories ?? []).map((cat) => {
      const mapped = LEGACY_CATEGORY_MAP[cat.slug];
      return mapped ? { ...cat, name: mapped.name, slug: mapped.slug } : cat;
    });

    const SERVER_EMBED_BLUEPRINTS: Array<{
      slug: string;
      aliases?: string[];
      title: string;
      description: string;
      categorySlug: string;
      embed_url: string;
    }> = [
      {
        slug: 'polytrack-kinematics',
        aliases: ['polytrack'],
        title: 'PolyTrack — Spline Kinematics & Friction Lab',
        description:
          'Interactive low-poly kinematic simulation analyzing centripetal acceleration, banked-curve friction limits, spline curvature optimization, and angular momentum across bounded tracks.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/polytrack/index.html',
      },
      {
        slug: 'retrobowl-kinematics',
        aliases: ['retro-bowl', 'retrobowl'],
        title: 'Retro Bowl — Parabolic Trajectory & Expected Value Lab',
        description:
          'Applied probability and projectile mechanics simulation modeling parabolic release angles, lateral intercept vectors, expected-value decision trees, and discrete interval budgeting.',
        categorySlug: 'tactics-logic',
        embed_url: '/modules/retro-bowl/index.html',
      },
      {
        slug: 'drivemad-kinematics',
        aliases: ['drive-mad'],
        title: 'Drive Mad — Torque Equilibrium & Suspension Lab',
        description:
          'Rigid-body mechanics simulation investigating rotational torque, center-of-mass balance, suspension impulse damping, and wheel-surface static friction across irregular terrain.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/drive-mad/index.html',
      },
      {
        slug: 'geometrydash-kinematics',
        aliases: ['geometry-dash', 'geometrydash', 'geo-dash'],
        title: 'Geometry Dash — Periodic Kinematics & Harmonic Timing Lab',
        description:
          'Discrete-interval kinematics simulation examining periodic rhythmic synchronization, constant horizontal phase velocity, and ballistic vertical impulse trajectories.',
        categorySlug: 'sequence-timing',
        embed_url: '/modules/geometry-dash/index.html',
      },
      {
        slug: '8ball-billiards-physics',
        aliases: ['8ball-billiards', '8ball-billards-classic'],
        title: '8-Ball Billiards — Elastic Collision & Vector Reflection Lab',
        description:
          'Rigid-sphere 2D mechanics simulation investigating elastic momentum transfer, oblique cue-impact angles, and boundary reflection vectors.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/8ball-billiards/index.html',
      },
      {
        slug: 'baldis-basics-pathfinding',
        aliases: ['baldis-basics'],
        title: 'Field Camp Navigation — Heuristic Pathfinding & Resource Lab',
        description:
          'First-person spatial navigation simulation modeling resource conservation, dynamic pursuit-avoidance vectors, and bounded stamina allocation.',
        categorySlug: 'spatial-mechanics',
        embed_url: '/modules/baldis-basics/index.html',
      },
      {
        slug: 'cluster-rush-kinematics',
        aliases: ['cluster-rush'],
        title: 'Cluster Rush — Moving-Frame Projectile Kinematics Lab',
        description:
          'Galilean reference-frame simulation analyzing relative horizontal momentum, parabolic leap intervals, and stacked rigid-body collision shifts.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/cluster-rush/index.html',
      },
      {
        slug: 'cookie-clicker-exponential',
        aliases: ['cookie-clicker'],
        title: 'Cookie Clicker — Compound Growth & Marginal Yield Lab',
        description:
          'Exponential production modeling simulation comparing discrete unit output, geometric cost scaling, and optimal marginal-yield investment curves.',
        categorySlug: 'number-grid',
        embed_url: '/modules/cookie-clicker/index.html',
      },
      {
        slug: 'doodle-jump-parabola',
        aliases: ['doodle-jump'],
        title: 'Doodle Jump — Vertical Impulse & Parabolic Apex Lab',
        description:
          'Vertical kinematics simulation examining uniform gravitational deceleration, periodic upward impulse resets, and horizontal torus wraparound bounds.',
        categorySlug: 'sequence-timing',
        embed_url: '/modules/doodle-jump/index.html',
      },
      {
        slug: 'flappy-bird-gravity',
        aliases: ['flappy-bird', 'flappybird'],
        title: 'Flappy Bird — Constant-g Impulse & Aperture Timing Lab',
        description:
          'Constant-acceleration projectile simulation evaluating discrete vertical velocity impulses against fixed-aperture periodic barriers.',
        categorySlug: 'sequence-timing',
        embed_url: '/modules/flappy-bird/index.html',
      },
      {
        slug: 'google-snake-grid',
        aliases: ['google-snake'],
        title: 'Hamiltonian Grid Pathing — Bounded Matrix Traversal Lab',
        description:
          'Combinatorial grid simulation exploring self-avoiding spatial paths, monotonic tail expansion, and modular space-filling heuristics.',
        categorySlug: 'spatial-mechanics',
        embed_url: '/modules/google-snake/index.html',
      },
      {
        slug: 'google-solitaire-combinatorics',
        aliases: ['google-solitaire'],
        title: 'Klondike Solitaire — Combinatorial Sorting & State Trees Lab',
        description:
          'Discrete state-space deduction lab analyzing partial-information sorting permutations, alternating-parity cascades, and reveal probabilities.',
        categorySlug: 'tactics-logic',
        embed_url: '/modules/google-solitaire/index.html',
      },
      {
        slug: 'minecraft-voxel-space',
        aliases: ['minecraft', 'eaglercraft'],
        title: 'Eaglercraft Voxel Lab — Discrete 3D Coordinate Geometry',
        description:
          'Three-dimensional integer lattice simulation exploring Cartesian voxel indexing, surface-normal raycasting, and structural block constraints.',
        categorySlug: 'spatial-mechanics',
        embed_url: '/modules/minecraft/index.html',
      },
      {
        slug: 'motox3m-kinematics',
        aliases: ['moto-x3m', 'motox3m'],
        title: 'Moto X3M — Rotational Mechanics & Ramp Kinematics Lab',
        description:
          '2D rotational dynamics simulation modeling inclined-plane acceleration, mid-air angular velocity control, and radial centripetal loops.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/motox3m/index.html',
      },
      {
        slug: 'motox3m-pool-fluid',
        aliases: ['motox3m-pool'],
        title: 'Moto X3M Pool — Buoyancy Damping & Fluid Drag Mechanics Lab',
        description:
          'Hydrodynamic resistance and rotational kinematics simulation analyzing fluid drag transitions, buoyant impulse recovery, and ramp exit speeds.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/motox3m-pool/index.html',
      },
      {
        slug: 'motox3m-spooky-torque',
        aliases: ['motox3m-spooky'],
        title: 'Moto X3M Spooky — Variable Friction & Impulse Timing Lab',
        description:
          'Non-uniform surface mechanics simulation testing oscillatory obstacles, dynamic pitch corrections, and high-angle rotational landings.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/motox3m-spooky/index.html',
      },
      {
        slug: 'motox3m-winter-friction',
        aliases: ['motox3m-winter'],
        title: 'Moto X3M Winter — Low-Friction Coefficient & Glide Lab',
        description:
          'Low-friction planar kinematics lab studying reduced kinetic drag, extended stopping distances, and steep icy incline braking control.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/motox3m-winter/index.html',
      },
      {
        slug: 'papas-burgeria-queueing',
        aliases: ['papas-burgeria'],
        title: 'Burgeria Operations — Multi-Stage Queueing & Thermal Timing Lab',
        description:
          'Operations-research simulation modeling M/M/k service queues, parallel thermal cooking intervals, and sequential stack assembly accuracy.',
        categorySlug: 'tactics-logic',
        embed_url: '/modules/papas-burgeria/index.html',
      },
      {
        slug: 'papas-freezeria-scheduling',
        aliases: ['papas-freezeria'],
        title: 'Freezeria Operations — Parallel Scheduling & Blend Ratio Lab',
        description:
          'Pipeline scheduling simulation balancing concurrent mixing durations, arrival-rate variance, and proportional ingredient layering.',
        categorySlug: 'tactics-logic',
        embed_url: '/modules/papas-freezeria/index.html',
      },
      {
        slug: 'papas-pizzeria-partition',
        aliases: ['papas-pizzeria'],
        title: 'Pizzeria Operations — Radial Partitioning & Oven Scheduling Lab',
        description:
          'Geometric quadrant distribution and batch-scheduling simulation analyzing angular slice symmetry and multi-slot thermal bake cycles.',
        categorySlug: 'tactics-logic',
        embed_url: '/modules/papas-pizzeria/index.html',
      },
      {
        slug: 'paperio2-polygon-area',
        aliases: ['paperio2'],
        title: 'Paper.io 2 — Enclosed Polygon Area & Boundary Risk Lab',
        description:
          'Planar computational geometry simulation quantifying closed-loop region capture against open-perimeter interception risk.',
        categorySlug: 'spatial-mechanics',
        embed_url: '/modules/paperio2/index.html',
      },
      {
        slug: 'push-your-luck-probability',
        aliases: ['push-your-luck'],
        title: 'Push Your Luck — Cumulative Probability & Stopping-Time Lab',
        description:
          'Stochastic decision simulation evaluating geometric hazard escalation, marginal expected-value thresholds, and optimal stopping rules.',
        categorySlug: 'number-grid',
        embed_url: '/modules/push-your-luck/index.html',
      },
      {
        slug: 'slope-ball-incline',
        aliases: ['slope-ball'],
        title: 'Slope Ball — Inclined Plane Acceleration & Reflex Lab',
        description:
          'Continuous gravitational incline simulation studying exponentially rising tangential speed, lateral corridor steering, and boundary drops.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/slope-ball/index.html',
      },
      {
        slug: 'stick-archers-ballistics',
        aliases: ['stick-archers-battle', 'stick-archers'],
        title: 'Stick Archers — Ballistic Trajectory & Windage Vectors Lab',
        description:
          '2D projectile physics simulation solving elevation angles, initial tension velocities, and gravitational drop compensation across terrain.',
        categorySlug: 'physics-motion',
        embed_url: '/modules/stick-archers-battle/index.html',
      },
      {
        slug: 'superhot-time-dilation',
        aliases: ['superhot'],
        title: 'SUPERHOT — Velocity-Coupled Time Step & Vector Avoidance Lab',
        description:
          'Discrete temporal-scaling simulation demonstrating linear time-step coupling where environmental projectile advancement scales with agent velocity.',
        categorySlug: 'tactics-logic',
        embed_url: '/modules/superhot/index.html',
      },
      {
        slug: 'tiny-fishing-depth',
        aliases: ['tiny-fishing'],
        title: 'Tiny Fishing — Depth Distribution & Expected-Value Yield Lab',
        description:
          'Stratified probability simulation examining depth-dependent value distributions, capacity constraints, and incremental gear reinvestment.',
        categorySlug: 'number-grid',
        embed_url: '/modules/tiny-fishing/index.html',
      },
      {
        slug: 'whg-periodic-motion',
        aliases: ['worlds-hardest-game', 'whg'],
        title: 'Boundary Precision — Periodic Phase & Path Optimization Lab',
        description:
          'Deterministic phase-synchronization lab computing safe traversal windows across periodic harmonic oscillators and narrow orthogonal corridors.',
        categorySlug: 'sequence-timing',
        embed_url: '/modules/worlds-hardest-game/index.html',
      },
    ];

    const EXCLUDED_SLUGS = new Set([
      'slow-roads',
      'procedural-terrain',
      'bitlife-probability',
      'bitlife',
      'dadish',
      'dadish-2',
      'dadish2',
      'dadish-3',
      'dadish3',
      'papas-hotdoggeria-throughput',
      'papas-hot-doggeria',
      'papas-hotdoggeria',
      'gun-mayhem-momentum',
      'gun-mayhem',
      'impossible-quiz-logic',
      'the-impossible-quiz',
      'impossible-quiz',
      'motox3m2-kinematics',
      'motox3m-2',
      'motox3m2',
    ]);

    const resolveServerSelfHostedEmbed = (slug: string, title: string): string | null => {
      const lowerSlug = slug.toLowerCase();
      const lowerTitle = title.toLowerCase();
      for (const bp of SERVER_EMBED_BLUEPRINTS) {
        if (bp.slug === lowerSlug || bp.aliases?.includes(lowerSlug)) {
          return bp.embed_url;
        }
      }
      if (lowerTitle.includes('polytrack')) return '/modules/polytrack/index.html';
      if (lowerTitle.includes('retro bowl')) return '/modules/retro-bowl/index.html';
      if (lowerTitle.includes('drive mad')) return '/modules/drive-mad/index.html';
      if (lowerTitle.includes('geometry dash')) return '/modules/geometry-dash/index.html';
      return null;
    };

    const guides = (rawItems ?? [])
      .filter(
        (item) =>
          !EXCLUDED_SLUGS.has(item.slug.toLowerCase()) &&
          !(item.external_url ?? '').toLowerCase().includes('slowroads.io')
      )
      .map((item) => {
        const mapped = LEGACY_GUIDE_MAP[item.slug];
        const resolvedSlug = mapped ? mapped.slug : item.slug;
        const resolvedTitle = mapped ? mapped.title : item.title;
        const selfHostedEmbed = resolveServerSelfHostedEmbed(resolvedSlug, resolvedTitle);

        return {
          id: item.id,
          slug: resolvedSlug,
          title: resolvedTitle,
          description: mapped ? mapped.description : item.description,
          category_id: item.category_id,
          thumbnail_url: mapped ? mapped.thumbnail_url : item.thumbnail_url,
          mode: selfHostedEmbed ? 'embed' : item.play_mode,
          embed_url: selfHostedEmbed ?? item.embed_url,
          external_url: selfHostedEmbed ? null : item.external_url,
          is_active: item.is_active,
          created_at: item.created_at,
        };
      });

    const catBySlug = new Map(categories.map((c) => [c.slug, c.id]));
    const fallbackCatId = categories[0]?.id ?? 'general';
    const existingSlugs = new Set(guides.map((g) => g.slug));

    for (const bp of SERVER_EMBED_BLUEPRINTS) {
      if (existingSlugs.has(bp.slug)) continue;
      guides.push({
        id: `default-${bp.slug}`,
        slug: bp.slug,
        title: bp.title,
        description: bp.description,
        category_id: catBySlug.get(bp.categorySlug) ?? fallbackCatId,
        thumbnail_url: '',
        mode: 'embed',
        embed_url: bp.embed_url,
        external_url: null,
        is_active: true,
        created_at: new Date(0).toISOString(),
      });
    }

    res.json({ categories, guides });
  });

  // Admin role check
  app.get('/api/admin/me', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    res.json({ admin: admin.admin });
  });

  // Admin access code management
  app.get('/api/admin/access-codes', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const primary = await admin.supabase
      .from('access_codes')
      .select(
        'id, code_prefix, label, is_active, expires_at, used_at, bound_at, bound_browser_hash, revoked_at, created_at'
      )
      .order('created_at', { ascending: false });

    if (
      primary.error &&
      (primary.error.code === '42703' ||
        primary.error.message?.includes('bound_browser_hash') ||
        primary.error.message?.includes('used_at'))
    ) {
      const usedFallback = await admin.supabase
        .from('access_codes')
        .select('id, code_prefix, label, is_active, expires_at, used_at, revoked_at, created_at')
        .order('created_at', { ascending: false });

      if (!usedFallback.error) {
        res.json({
          browserBindingSupported: false,
          codes: (usedFallback.data ?? []).map((r) => ({
            ...r,
            bound_at: null,
            is_browser_bound: false,
          })),
        });
        return;
      }

      const fallback = await admin.supabase
        .from('access_codes')
        .select('id, code_prefix, label, is_active, expires_at, revoked_at, created_at')
        .order('created_at', { ascending: false });

      if (fallback.error) {
        res.status(500).json({ error: 'Failed to load access codes.' });
        return;
      }

      const rows = fallback.data ?? [];
      const codeIds = rows.map((r) => r.id);
      const usedMap = new Map<string, string>();
      if (codeIds.length > 0) {
        const { data: sessions } = await admin.supabase
          .from('access_sessions')
          .select('access_code_id, created_at')
          .in('access_code_id', codeIds)
          .order('created_at', { ascending: true });
        for (const s of sessions ?? []) {
          if (!usedMap.has(s.access_code_id)) {
            usedMap.set(s.access_code_id, s.created_at);
          }
        }
      }

      res.json({
        browserBindingSupported: false,
        codes: rows.map((r) => ({
          ...r,
          used_at: usedMap.get(r.id) ?? null,
          bound_at: null,
          is_browser_bound: false,
        })),
      });
      return;
    }

    if (primary.error) {
      res.status(500).json({ error: 'Failed to load access codes.' });
      return;
    }
    res.json({
      browserBindingSupported: true,
      codes: (primary.data ?? []).map(({ bound_browser_hash, ...rest }) => ({
        ...rest,
        is_browser_bound: Boolean(bound_browser_hash),
      })),
    });
  });

  app.post('/api/admin/access-codes', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const body = (req.body ?? {}) as {
      action?: 'generate' | 'rotate';
      label?: string;
      expiresInHours?: number | null;
      expiresInMinutes?: number | null;
      expiresAt?: string | null;
    };

    const action = body.action === 'rotate' ? 'rotate' : 'generate';
    const label =
      typeof body.label === 'string' ? body.label.trim().slice(0, 80) : null;

    let resolvedExpiresAt: string | null = null;
    const maxWindowMs = 5 * 365 * 24 * 60 * 60 * 1000;
    if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) {
      const parsed = new Date(body.expiresAt.trim());
      const diffMs = parsed.getTime() - Date.now();
      if (Number.isNaN(parsed.getTime()) || diffMs <= 0 || diffMs > maxWindowMs) {
        res.status(400).json({ error: 'Expiration time must be a valid future date.' });
        return;
      }
      resolvedExpiresAt = parsed.toISOString();
    } else if (
      typeof body.expiresInMinutes === 'number' &&
      Number.isFinite(body.expiresInMinutes) &&
      body.expiresInMinutes > 0
    ) {
      const clampedMs = Math.min(body.expiresInMinutes * 60 * 1000, maxWindowMs);
      resolvedExpiresAt = new Date(Date.now() + clampedMs).toISOString();
    } else if (
      typeof body.expiresInHours === 'number' &&
      Number.isFinite(body.expiresInHours) &&
      body.expiresInHours > 0
    ) {
      const clampedMs = Math.min(body.expiresInHours * 60 * 60 * 1000, maxWindowMs);
      resolvedExpiresAt = new Date(Date.now() + clampedMs).toISOString();
    }

    const nowIso = new Date().toISOString();

    if (action === 'rotate') {
      const { data: activeCodes } = await admin.supabase
        .from('access_codes')
        .select('id')
        .eq('is_active', true);

      await admin.supabase
        .from('access_codes')
        .update({ is_active: false, revoked_at: nowIso })
        .eq('is_active', true);

      if (activeCodes && activeCodes.length > 0) {
        await admin.supabase
          .from('access_sessions')
          .update({ revoked_at: nowIso })
          .in(
            'access_code_id',
            activeCodes.map((c) => c.id)
          )
          .is('revoked_at', null);
      }
    }

    const plaintextCode = generateSecureCode(6);
    const codeHash = sha256Hex(`code:${plaintextCode}`);
    const codePrefix = plaintextCode.slice(0, 2);
    const expiresAt = resolvedExpiresAt;

    const primaryInsert = await admin.supabase
      .from('access_codes')
      .insert({
        code_hash: codeHash,
        code_prefix: codePrefix,
        label,
        is_active: true,
        expires_at: expiresAt,
        created_by: admin.user.id,
      })
      .select('id, code_prefix, label, is_active, expires_at, used_at, bound_at, revoked_at, created_at')
      .single();

    if (
      primaryInsert.error &&
      (primaryInsert.error.code === '42703' ||
        primaryInsert.error.message?.includes('bound_at') ||
        primaryInsert.error.message?.includes('used_at'))
    ) {
      const fallbackInsert = await admin.supabase
        .from('access_codes')
        .insert({
          code_hash: codeHash,
          code_prefix: codePrefix,
          label,
          is_active: true,
          expires_at: expiresAt,
          created_by: admin.user.id,
        })
        .select('id, code_prefix, label, is_active, expires_at, revoked_at, created_at')
        .single();

      if (fallbackInsert.error || !fallbackInsert.data) {
        res.status(500).json({ error: 'Unable to generate access code.' });
        return;
      }
      res.status(201).json({
        code: {
          ...fallbackInsert.data,
          used_at: null,
          bound_at: null,
          is_browser_bound: false,
        },
        plaintextCode,
      });
      return;
    }

    if (primaryInsert.error || !primaryInsert.data) {
      res.status(500).json({ error: 'Unable to generate access code.' });
      return;
    }

    res.status(201).json({
      code: { ...primaryInsert.data, is_browser_bound: false },
      plaintextCode,
    });
  });

  app.delete('/api/admin/access-codes', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!id) {
      res.status(400).json({ error: 'Missing code id.' });
      return;
    }

    const nowIso = new Date().toISOString();
    await admin.supabase
      .from('access_codes')
      .update({ is_active: false, revoked_at: nowIso })
      .eq('id', id);

    await admin.supabase
      .from('access_sessions')
      .update({ revoked_at: nowIso })
      .eq('access_code_id', id)
      .is('revoked_at', null);

    res.json({ revoked: true });
  });

  // Admin guides CRUD
  const mapAdminGuideRow = (row: Record<string, unknown>) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    category_id: row.category_id,
    thumbnail_url: row.thumbnail_url,
    mode: row.play_mode,
    embed_url: row.embed_url,
    external_url: row.external_url,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  });

  app.get('/api/admin/guides', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const { data, error } = await admin.supabase
      .from('games')
      .select('id, slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active, created_at, updated_at')
      .order('created_at', { ascending: false });

    if (error) {
      res.status(500).json({ error: 'Failed to load guides.' });
      return;
    }
    res.json({ guides: (data ?? []).map(mapAdminGuideRow) });
  });

  app.post('/api/admin/guides', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 80) : '';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 320) : '';
    const categoryId = typeof body.category_id === 'string' ? body.category_id.trim() : '';
    const rawMode = body.mode ?? body.play_mode;
    const mode =
      rawMode === 'builtin' || rawMode === 'embed' || rawMode === 'external'
        ? rawMode
        : 'external';
    const thumbnailUrl =
      typeof body.thumbnail_url === 'string' ? body.thumbnail_url.trim().slice(0, 400) : '';
    const embedUrl =
      typeof body.embed_url === 'string' && body.embed_url.trim()
        ? body.embed_url.trim().slice(0, 500)
        : null;
    const externalUrl =
      typeof body.external_url === 'string' && body.external_url.trim()
        ? body.external_url.trim().slice(0, 500)
        : null;
    const isActive = typeof body.is_active === 'boolean' ? body.is_active : true;

    if (!title || !description || !categoryId) {
      res.status(400).json({ error: 'Title, description, and category are required.' });
      return;
    }
    if (mode === 'embed' && (!embedUrl || !isValidHttpUrl(embedUrl))) {
      res.status(400).json({ error: 'A valid HTTP(S) embed URL is required.' });
      return;
    }
    if (mode === 'external' && (!externalUrl || !isValidHttpUrl(externalUrl))) {
      res.status(400).json({ error: 'A valid HTTP(S) external URL is required.' });
      return;
    }

    const baseSlug = slugify(typeof body.slug === 'string' && body.slug ? body.slug : title);
    const slug = baseSlug || `guide-${Date.now()}`;

    const { data, error } = await admin.supabase
      .from('games')
      .insert({
        slug,
        title,
        description,
        category_id: categoryId,
        thumbnail_url: thumbnailUrl,
        play_mode: mode,
        embed_url: embedUrl,
        external_url: externalUrl,
        is_active: isActive,
      })
      .select()
      .single();

    if (error || !data) {
      res.status(400).json({ error: 'Unable to create guide.' });
      return;
    }
    res.status(201).json({ guide: mapAdminGuideRow(data) });
  });

  app.put('/api/admin/guides', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 80) : '';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 320) : '';
    const categoryId = typeof body.category_id === 'string' ? body.category_id.trim() : '';
    const rawMode = body.mode ?? body.play_mode;
    const mode =
      rawMode === 'builtin' || rawMode === 'embed' || rawMode === 'external'
        ? rawMode
        : 'external';
    const thumbnailUrl =
      typeof body.thumbnail_url === 'string' ? body.thumbnail_url.trim().slice(0, 400) : '';
    const embedUrl =
      typeof body.embed_url === 'string' && body.embed_url.trim()
        ? body.embed_url.trim().slice(0, 500)
        : null;
    const externalUrl =
      typeof body.external_url === 'string' && body.external_url.trim()
        ? body.external_url.trim().slice(0, 500)
        : null;
    const isActive = typeof body.is_active === 'boolean' ? body.is_active : true;

    if (!id || !title || !description || !categoryId) {
      res.status(400).json({ error: 'Missing required guide fields.' });
      return;
    }
    if (mode === 'embed' && (!embedUrl || !isValidHttpUrl(embedUrl))) {
      res.status(400).json({ error: 'A valid HTTP(S) embed URL is required.' });
      return;
    }
    if (mode === 'external' && (!externalUrl || !isValidHttpUrl(externalUrl))) {
      res.status(400).json({ error: 'A valid HTTP(S) external URL is required.' });
      return;
    }

    const { data, error } = await admin.supabase
      .from('games')
      .update({
        title,
        description,
        category_id: categoryId,
        thumbnail_url: thumbnailUrl,
        play_mode: mode,
        embed_url: embedUrl,
        external_url: externalUrl,
        is_active: isActive,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error || !data) {
      res.status(400).json({ error: 'Unable to update guide.' });
      return;
    }
    res.json({ guide: mapAdminGuideRow(data) });
  });

  app.delete('/api/admin/guides', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!id) {
      res.status(400).json({ error: 'Missing guide id.' });
      return;
    }

    const { error } = await admin.supabase.from('games').delete().eq('id', id);
    if (error) {
      res.status(400).json({ error: 'Unable to delete guide.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Admin category CRUD
  app.get('/api/admin/categories', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const { data, error } = await admin.supabase
      .from('game_categories')
      .select('id, name, slug, sort_order, created_at')
      .order('sort_order', { ascending: true });

    if (error) {
      res.status(500).json({ error: 'Failed to load categories.' });
      return;
    }
    const categories = (data ?? []).map((cat) => {
      const mapped = LEGACY_CATEGORY_MAP[cat.slug];
      return mapped ? { ...cat, name: mapped.name, slug: mapped.slug } : cat;
    });
    res.json({ categories });
  });

  app.post('/api/admin/categories', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const rawName = (req.body as { name?: unknown })?.name;
    const name = typeof rawName === 'string' ? rawName.trim().slice(0, 40) : '';
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const slug = slugify(name);
    if (!slug) {
      res.status(400).json({ error: 'Invalid category name.' });
      return;
    }

    const { data, error } = await admin.supabase
      .from('game_categories')
      .insert({ name, slug, sort_order: 50 })
      .select()
      .single();

    if (error) {
      res.status(400).json({ error: 'Unable to create category.' });
      return;
    }
    res.status(201).json({ category: data });
  });

  app.delete('/api/admin/categories', async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!id) {
      res.status(400).json({ error: 'Missing category id.' });
      return;
    }

    const { error } = await admin.supabase.from('game_categories').delete().eq('id', id);
    if (error) {
      res.status(400).json({
        error: 'Cannot delete a category that still has assigned guides.',
      });
      return;
    }
    res.json({ deleted: true });
  });

  const httpServer = http.createServer(app);

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Calculator running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
