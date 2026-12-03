import {
  supabase,
  isSupabaseClientConfigured,
  normalizedSupabaseUrl,
  supabaseAnonKey,
  resolveBackendMode,
} from './supabase';
import { type GuideMode } from '../guides/types';

const SESSION_STORAGE_KEY = 'calculator_access_session';
const PORTAL_UNLOCK_KEY = 'calculator_portal_unlocked';
const BROWSER_TOKEN_KEY = 'calculator_browser_id';
const ACCESS_COOLDOWN_KEY = 'calculator_access_cooldown_v2';
const WINDOW_STATE_PREFIX = '__CALC_STATE__:';
const BACKEND_MODE = resolveBackendMode();
const SUPABASE_URL = normalizedSupabaseUrl;
const SUPABASE_ANON_KEY = supabaseAnonKey;

let memoryBrowserToken: string | null = null;

interface WindowPersistedState {
  unlocked?: boolean;
  session?: StoredAccessSession | null;
  cooldownUntil?: number | null;
}

function readWindowState(): WindowPersistedState {
  try {
    if (typeof window === 'undefined' || typeof window.name !== 'string') return {};
    if (!window.name.startsWith(WINDOW_STATE_PREFIX)) return {};
    const parsed = JSON.parse(window.name.slice(WINDOW_STATE_PREFIX.length));
    return parsed && typeof parsed === 'object' ? (parsed as WindowPersistedState) : {};
  } catch {
    return {};
  }
}

function writeWindowState(patch: Partial<WindowPersistedState>): void {
  try {
    if (typeof window === 'undefined') return;
    const current = readWindowState();
    const next: WindowPersistedState = { ...current, ...patch };
    if (!next.unlocked && !next.session && !next.cooldownUntil) {
      if (typeof window.name === 'string' && window.name.startsWith(WINDOW_STATE_PREFIX)) {
        window.name = '';
      }
      return;
    }
    window.name = `${WINDOW_STATE_PREFIX}${JSON.stringify(next)}`;
  } catch {
    // Ignore window.name write restrictions
  }
}

export function getAccessCooldownUntil(): number | null {
  const candidates: Array<string | null> = [];
  try {
    candidates.push(localStorage.getItem(ACCESS_COOLDOWN_KEY));
  } catch {
    // Ignore storage error
  }
  try {
    candidates.push(sessionStorage.getItem(ACCESS_COOLDOWN_KEY));
  } catch {
    // Ignore storage error
  }
  const winVal = readWindowState().cooldownUntil;
  if (typeof winVal === 'number' && Number.isFinite(winVal)) {
    candidates.push(String(winVal));
  }

  let maxTs = 0;
  for (const raw of candidates) {
    if (!raw) continue;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > maxTs) {
      maxTs = parsed;
    }
  }

  if (maxTs <= Date.now()) {
    if (maxTs > 0) setAccessCooldownUntil(null);
    return null;
  }
  return maxTs;
}

export function setAccessCooldownUntil(timestampMs: number | null): void {
  const valid =
    typeof timestampMs === 'number' && Number.isFinite(timestampMs) && timestampMs > Date.now();
  try {
    if (valid) {
      localStorage.setItem(ACCESS_COOLDOWN_KEY, String(Math.floor(timestampMs)));
    } else {
      localStorage.removeItem(ACCESS_COOLDOWN_KEY);
    }
  } catch {
    // Ignore storage error
  }
  try {
    if (valid) {
      sessionStorage.setItem(ACCESS_COOLDOWN_KEY, String(Math.floor(timestampMs)));
    } else {
      sessionStorage.removeItem(ACCESS_COOLDOWN_KEY);
    }
  } catch {
    // Ignore storage error
  }
  writeWindowState({ cooldownUntil: valid ? Math.floor(timestampMs) : null });
}

export function getPortalUnlockedStorage(): boolean {
  try {
    if (localStorage.getItem(PORTAL_UNLOCK_KEY) === '1') return true;
  } catch {
    // Ignore storage error
  }
  try {
    if (sessionStorage.getItem(PORTAL_UNLOCK_KEY) === '1') return true;
  } catch {
    // Ignore storage error
  }
  return Boolean(readWindowState().unlocked);
}

export function setPortalUnlockedStorage(unlocked: boolean): void {
  try {
    if (unlocked) {
      localStorage.setItem(PORTAL_UNLOCK_KEY, '1');
    } else {
      localStorage.removeItem(PORTAL_UNLOCK_KEY);
    }
  } catch {
    // Ignore storage error
  }
  try {
    if (unlocked) {
      sessionStorage.setItem(PORTAL_UNLOCK_KEY, '1');
    } else {
      sessionStorage.removeItem(PORTAL_UNLOCK_KEY);
    }
  } catch {
    // Ignore storage error
  }
  writeWindowState({ unlocked });
}

function generateBrowserToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getOrCreateBrowserToken(): string {
  try {
    const existing = localStorage.getItem(BROWSER_TOKEN_KEY)?.trim() ?? '';
    if (existing.length >= 16 && /^[a-zA-Z0-9_-]+$/.test(existing)) {
      memoryBrowserToken = existing;
      return existing;
    }
    const created = memoryBrowserToken ?? generateBrowserToken();
    localStorage.setItem(BROWSER_TOKEN_KEY, created);
    memoryBrowserToken = created;
    return created;
  } catch {
    if (!memoryBrowserToken) {
      memoryBrowserToken = generateBrowserToken();
    }
    return memoryBrowserToken;
  }
}

export interface StoredAccessSession {
  token: string;
  expiresAt: string;
  browserBound?: boolean;
}

export function getStoredAccessSession(): StoredAccessSession | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
  if (!raw) {
    try {
      raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }

  let parsed: StoredAccessSession | null = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw) as StoredAccessSession;
    } catch {
      parsed = null;
    }
  } else {
    parsed = readWindowState().session ?? null;
  }

  if (!parsed || !parsed.token || !parsed.expiresAt) return null;
  if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
    clearStoredAccessSession();
    return null;
  }

  if (!raw) {
    setStoredAccessSession(parsed);
  }
  return parsed;
}

export function setStoredAccessSession(session: StoredAccessSession): void {
  const serialized = JSON.stringify(session);
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, serialized);
  } catch {
    // Fallback to sessionStorage / window.name if localStorage is full/blocked
  }
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, serialized);
  } catch {
    // Ignore storage error
  }
  writeWindowState({ session });
}

export function clearStoredAccessSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
  writeWindowState({ session: null });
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
    role: 'admin' | 'visitor';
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

export async function verifyAdminRole() {
  const data = await requestJson<{
    admin?: { user_id: string; email: string; role: string };
  }>('/api/admin/me', 'admin-access-codes', {
    method: 'GET',
    includeAdminAuth: true,
  });
  if (!data.admin?.email) {
    throw new Error('Unauthorized.');
  }
  return { admin: data.admin };
}

export async function fetchAdminAccessCodes() {
  return requestJson<{
    browserBindingSupported?: boolean;
    codes: Array<{
      id: string;
      code_prefix: string;
      label: string | null;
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
  action: 'generate' | 'rotate';
  label?: string;
  expiresInHours?: number | null;
  expiresInMinutes?: number | null;
  expiresAt?: string | null;
}) {
  return requestJson<{
    code: {
      id: string;
      code_prefix: string;
      label: string | null;
      is_active: boolean;
      expires_at: string | null;
      used_at: string | null;
      bound_at?: string | null;
      is_browser_bound?: boolean;
      revoked_at: string | null;
      created_at: string;
    };
    plaintextCode: string;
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
