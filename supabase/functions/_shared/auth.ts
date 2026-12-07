import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !serviceKey) {
    throw new Error('Missing Supabase environment configuration');
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function sha256Hex(input: string): Promise<string> {
  const pepper = Deno.env.get('ACCESS_TOKEN_SECRET') ?? '';
  const data = new TextEncoder().encode(`${pepper}:${input}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export type StaffRole = 'admin' | 'code_manager';

async function getStaffContext(req: Request, allowedRoles: StaffRole[]) {
  const authHeader = req.headers.get('Authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';
  if (!token) {
    return null;
  }

  const supabase = getAdminClient();
  const { data: userData, error } = await supabase.auth.getUser(token);
  if (error || !userData?.user) {
    console.error('[auth] auth.getUser failed:', error?.message ?? 'no user');
    return null;
  }

  const { data: adminRow, error: dbError } = await supabase
    .from('admin_users')
    .select('user_id, email, role')
    .eq('user_id', userData.user.id)
    .in('role', allowedRoles)
    .maybeSingle();

  if (dbError) {
    console.error('[auth] admin_users lookup failed:', dbError.message);
    return null;
  }

  if (!adminRow) {
    return null;
  }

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

export function normalizeBrowserToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 128) return null;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

export async function verifyVisitorOrAdmin(req: Request) {
  const staffCtx = await requireCodeManager(req);
  if (staffCtx) {
    return {
      authorized: true as const,
      role: staffCtx.admin.role,
      supabase: staffCtx.supabase,
    };
  }

  const sessionToken = (req.headers.get('x-access-session') ?? '').trim();
  if (!sessionToken) return { authorized: false as const };

  const supabase = getAdminClient();
  const tokenHash = await sha256Hex(sessionToken);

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
    const browserToken = normalizeBrowserToken(req.headers.get('x-browser-id'));
    if (!browserToken) {
      return { authorized: false as const };
    }
    const incomingBrowserHash = await sha256Hex(`browser:${browserToken}`);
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
