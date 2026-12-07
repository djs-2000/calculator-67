import {
  supabase,
  isSupabaseClientConfigured,
  normalizedSupabaseUrl,
  supabaseAnonKey,
  resolveBackendMode,
} from './supabase';
import { type GuideMode } from '../guides/types';
import {
  getOrCreateBrowserToken,
  getStoredAccessSession,
  setStoredAccessSession,
  clearStoredAccessSession,
} from './storage';

export {
  type StoredAccessSession,
  getAccessCooldownUntil,
  setAccessCooldownUntil,
  getPortalUnlockedStorage,
  setPortalUnlockedStorage,
  getOrCreateBrowserToken,
  getStoredAccessSession,
  setStoredAccessSession,
  clearStoredAccessSession,
} from './storage';

const BACKEND_MODE = resolveBackendMode();
const SUPABASE_URL = normalizedSupabaseUrl;
const SUPABASE_ANON_KEY = supabaseAnonKey;

async function getAdminAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

function buildEndpointUrl(apiPath: string, edgeFunction: string, query?: string): string {
  const qs = query ? `?${query}` : '';
  if (BACKEND_MODE === 'supabase' && isSupabaseClientConfigured) {
    return `${SUPABASE_URL}/functions/v1/${edgeFunction}${qs}`;
  }
  return `${apiPath}${qs}`;
}

export async function signOutAccessSession(): Promise<void> {
  const session = getStoredAccessSession();
  if (session) {
    try {
      const headers: Record<string, string> = {
        'x-access-session': session.token,
      };
      if (BACKEND_MODE === 'supabase' && isSupabaseClientConfigured) {
        headers.apikey = SUPABASE_ANON_KEY;
      }
      if (BACKEND_MODE !== 'supabase' || session.browserBound) {
        headers['x-browser-id'] = getOrCreateBrowserToken();
      }
      await fetch(buildEndpointUrl('/api/access/session', 'verify-access-code'), {
        method: 'DELETE',
        headers,
      });
    } catch {
      // Clear local session regardless of network state
    }
  }
  clearStoredAccessSession();
}

async function requestJson<T>(
  apiPath: string,
  edgeFunction: string,
  options: {
    method?: string;
    body?: unknown;
    query?: string;
    includeAccessSession?: boolean;
    includeBrowserId?: boolean;
    includeAdminAuth?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (BACKEND_MODE === 'supabase' && isSupabaseClientConfigured) {
    headers.apikey = SUPABASE_ANON_KEY;
  }

  const session = options.includeAccessSession ? getStoredAccessSession() : null;

  if (options.includeBrowserId && (BACKEND_MODE !== 'supabase' || session?.browserBound)) {
    headers['x-browser-id'] = getOrCreateBrowserToken();
  }

  if (session) {
    headers['x-access-session'] = session.token;
  }

  if (options.includeAdminAuth) {
    const token = await getAdminAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const url = buildEndpointUrl(apiPath, edgeFunction, options.query);
  const res = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    const err = new Error('Authorization service unavailable.') as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  const data = (await res.json()) as T & {
    error?: string;
    unconfigured?: boolean;
    retryAfterSeconds?: number;
    attemptsRemaining?: number;
  };

  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      unconfigured?: boolean;
      retryAfterSeconds?: number;
      attemptsRemaining?: number;
    };
    err.status = res.status;
    err.unconfigured = data.unconfigured;
    if (typeof data.retryAfterSeconds === 'number') {
      err.retryAfterSeconds = data.retryAfterSeconds;
    }
    if (typeof data.attemptsRemaining === 'number') {
      err.attemptsRemaining = data.attemptsRemaining;
    }
    throw err;
  }

  return data;
}

export async function verifyAccessCode(code: string) {
  const browserId = getOrCreateBrowserToken();
  const data = await requestJson<{
    authorized: boolean;
    sessionToken: string;
    expiresAt: string;
    browserBound?: boolean;
  }>('/api/access/verify', 'verify-access-code', {
    method: 'POST',
    body: { code, browserId },
    includeBrowserId: true,
  });
  if (!data.authorized || !data.sessionToken || !data.expiresAt) {
    throw new Error('Invalid verification response.');
  }
  setStoredAccessSession({
    token: data.sessionToken,
    expiresAt: data.expiresAt,
    browserBound: Boolean(data.browserBound),
  });
  return data;
}

export async function checkAuthorizationStatus() {
  return requestJson<{
    authorized: boolean;
    role: 'admin' | 'code_manager' | 'visitor';
    expiresAt: string | null;
  }>('/api/access/session', 'verify-access-code', {
    method: 'GET',
    includeAccessSession: true,
    includeBrowserId: true,
    includeAdminAuth: true,
  });
}

export async function fetchProtectedCatalog() {
  const data = await requestJson<{
    categories: Array<{ id: string; name: string; slug: string; sort_order: number }>;
    guides: Array<{
      id: string;
      slug: string;
      title: string;
      description: string;
      category_id: string;
      thumbnail_url: string;
      mode: GuideMode;
      embed_url: string | null;
      external_url: string | null;
      is_active: boolean;
      created_at: string;
    }>;
  }>('/api/guides', 'guides-catalog', {
    method: 'GET',
    includeAccessSession: true,
    includeBrowserId: true,
    includeAdminAuth: true,
  });
  if (!Array.isArray(data.categories) || !Array.isArray(data.guides)) {
    throw new Error('Authorization required.');
  }
  return data;
}

export type StaffRole = 'admin' | 'code_manager';

export interface StaffAccount {
  user_id: string;
  email: string;
  role: StaffRole;
  created_at?: string;
}

export async function verifyAdminRole() {
  const data = await requestJson<{
    admin?: { user_id: string; email: string; role: StaffRole };
  }>('/api/admin/me', 'admin-access-codes', {
    method: 'GET',
    includeAdminAuth: true,
  });
  if (!data.admin?.email) {
    throw new Error('Unauthorized.');
  }
  const normalizedRole: StaffRole =
    data.admin.role === 'code_manager' ? 'code_manager' : 'admin';
  return {
    admin: {
      user_id: data.admin.user_id,
      email: data.admin.email,
      role: normalizedRole,
    },
  };
}

export async function fetchAdminAccessCodes() {
  return requestJson<{
    browserBindingSupported?: boolean;
    batchSupported?: boolean;
    codes: Array<{
      id: string;
      code_prefix: string;
      label: string | null;
      batch_id?: string | null;
      is_active: boolean;
      expires_at: string | null;
      used_at: string | null;
      bound_at?: string | null;
      is_browser_bound?: boolean;
      revoked_at: string | null;
      created_at: string;
    }>;
  }>('/api/admin/access-codes', 'admin-access-codes', {
    method: 'GET',
    includeAdminAuth: true,
  });
}

export async function createOrRotateAccessCode(payload: {
  action: 'generate' | 'rotate' | 'bulk';
  count?: number;
  label?: string;
  numberLabels?: boolean;
  revokeExisting?: boolean;
  expiresInHours?: number | null;
  expiresInMinutes?: number | null;
  expiresAt?: string | null;
}) {
  return requestJson<{
    code: {
      id: string;
      code_prefix: string;
      label: string | null;
      batch_id?: string | null;
      is_active: boolean;
      expires_at: string | null;
      used_at: string | null;
      bound_at?: string | null;
      is_browser_bound?: boolean;
      revoked_at: string | null;
      created_at: string;
    };
    plaintextCode: string;
    codes?: Array<{
      id: string;
      code_prefix: string;
      label: string | null;
      batch_id?: string | null;
      is_active: boolean;
      expires_at: string | null;
      used_at: string | null;
      bound_at?: string | null;
      is_browser_bound?: boolean;
      revoked_at: string | null;
      created_at: string;
    }>;
    plaintextCodes?: string[];
    batchId?: string | null;
  }>('/api/admin/access-codes', 'admin-access-codes', {
    method: 'POST',
    body: payload,
    includeAdminAuth: true,
  });
}

export async function revokeAccessCode(id: string) {
  return requestJson<{ revoked: boolean }>(
    '/api/admin/access-codes',
    'admin-access-codes',
    {
      method: 'DELETE',
      query: `id=${encodeURIComponent(id)}`,
      includeAdminAuth: true,
    }
  );
}

export async function revokeAccessCodeBatch(batchId: string) {
  return requestJson<{ revoked: boolean; count: number }>(
    '/api/admin/access-codes',
    'admin-access-codes',
    {
      method: 'DELETE',
      query: `batchId=${encodeURIComponent(batchId)}`,
      includeAdminAuth: true,
    }
  );
}

export async function fetchAdminGuides() {
  return requestJson<{
    guides: Array<{
      id: string;
      slug: string;
      title: string;
      description: string;
      category_id: string;
      thumbnail_url: string;
      mode: GuideMode;
      embed_url: string | null;
      external_url: string | null;
      is_active: boolean;
      created_at: string;
    }>;
  }>('/api/admin/guides', 'admin-guides', {
    method: 'GET',
    includeAdminAuth: true,
  });
}

export async function saveAdminGuide(
  mode: 'create' | 'edit',
  payload: Record<string, unknown>
) {
  return requestJson<{ guide: unknown }>('/api/admin/guides', 'admin-guides', {
    method: mode === 'create' ? 'POST' : 'PUT',
    body: payload,
    includeAdminAuth: true,
  });
}

export async function deleteAdminGuide(id: string) {
  return requestJson<{ deleted: boolean }>('/api/admin/guides', 'admin-guides', {
    method: 'DELETE',
    query: `id=${encodeURIComponent(id)}`,
    includeAdminAuth: true,
  });
}

export async function fetchAdminCategories() {
  return requestJson<{
    categories: Array<{
      id: string;
      name: string;
      slug: string;
      sort_order: number;
    }>;
  }>('/api/admin/categories', 'admin-categories', {
    method: 'GET',
    includeAdminAuth: true,
  });
}

export async function createAdminCategory(name: string) {
  return requestJson<{
    category: { id: string; name: string; slug: string; sort_order: number };
  }>('/api/admin/categories', 'admin-categories', {
    method: 'POST',
    body: { name },
    includeAdminAuth: true,
  });
}

export async function deleteAdminCategory(id: string) {
  return requestJson<{ deleted: boolean }>(
    '/api/admin/categories',
    'admin-categories',
    {
      method: 'DELETE',
      query: `id=${encodeURIComponent(id)}`,
      includeAdminAuth: true,
    }
  );
}

export async function fetchAdminStaff() {
  return requestJson<{ staff: StaffAccount[] }>(
    '/api/admin/staff',
    'admin-access-codes',
    {
      method: 'GET',
      query: 'resource=staff',
      includeAdminAuth: true,
    }
  );
}

export async function addCodeManager(payload: { email: string; password?: string }) {
  return requestJson<{ staff: StaffAccount; createdAuthUser?: boolean }>(
    '/api/admin/staff',
    'admin-access-codes',
    {
      method: 'POST',
      query: 'resource=staff',
      body: payload,
      includeAdminAuth: true,
    }
  );
}

export async function removeCodeManager(userId: string) {
  return requestJson<{ removed: boolean }>(
    '/api/admin/staff',
    'admin-access-codes',
    {
      method: 'DELETE',
      query: `resource=staff&userId=${encodeURIComponent(userId)}`,
      includeAdminAuth: true,
    }
  );
}
