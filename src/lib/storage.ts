const SESSION_STORAGE_KEY = 'calculator_access_session';
const PORTAL_UNLOCK_KEY = 'calculator_portal_unlocked';
const BROWSER_TOKEN_KEY = 'calculator_browser_id';
const ACCESS_COOLDOWN_KEY = 'calculator_access_cooldown_v3';
const WINDOW_STATE_PREFIX = '__CALC_STATE__:';

let memoryBrowserToken: string | null = null;

export interface StoredAccessSession {
  token: string;
  expiresAt: string;
  browserBound?: boolean;
}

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
