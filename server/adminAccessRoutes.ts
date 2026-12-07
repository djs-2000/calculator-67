import crypto from 'crypto';
import type { Express } from 'express';
import { generateSecureCode, sendUnconfigured, sha256Hex } from './config.js';
import { requireAdmin, requireCodeManager } from './auth.js';

const MAX_BULK_COUNT = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatIndexedLabel(
  baseLabel: string | null,
  index: number,
  total: number,
  numberLabels: boolean
): string | null {
  if (!baseLabel) {
    return total > 1 && numberLabels ? `Batch #${index + 1}` : null;
  }
  if (total === 1 || !numberLabels) {
    return baseLabel.slice(0, 80);
  }
  const suffix = ` #${index + 1}`;
  return `${baseLabel.slice(0, Math.max(1, 80 - suffix.length))}${suffix}`;
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42703' ||
    Boolean(err.message?.includes('bound_browser_hash')) ||
    Boolean(err.message?.includes('bound_at')) ||
    Boolean(err.message?.includes('used_at')) ||
    Boolean(err.message?.includes('batch_id'))
  );
}

export function registerAdminAccessRoutes(app: Express): void {
  // Staff role check (accepts admin and code_manager)
  app.get('/api/admin/me', async (req, res) => {
    const admin = await requireCodeManager(req);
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

  // Admin access code management (admin and code_manager)
  app.get('/api/admin/access-codes', async (req, res) => {
    const admin = await requireCodeManager(req);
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
        'id, code_prefix, label, batch_id, is_active, expires_at, used_at, bound_at, bound_browser_hash, revoked_at, created_at'
      )
      .order('created_at', { ascending: false });

    if (primary.error && isMissingColumnError(primary.error)) {
      const noBatch = await admin.supabase
        .from('access_codes')
        .select(
          'id, code_prefix, label, is_active, expires_at, used_at, bound_at, bound_browser_hash, revoked_at, created_at'
        )
        .order('created_at', { ascending: false });

      if (!noBatch.error) {
        res.json({
          browserBindingSupported: true,
          batchSupported: false,
          codes: (noBatch.data ?? []).map(({ bound_browser_hash, ...rest }) => ({
            ...rest,
            batch_id: null,
            is_browser_bound: Boolean(bound_browser_hash),
          })),
        });
        return;
      }

      const usedFallback = await admin.supabase
        .from('access_codes')
        .select('id, code_prefix, label, is_active, expires_at, used_at, revoked_at, created_at')
        .order('created_at', { ascending: false });

      if (!usedFallback.error) {
        res.json({
          browserBindingSupported: false,
          batchSupported: false,
          codes: (usedFallback.data ?? []).map((r) => ({
            ...r,
            batch_id: null,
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
        batchSupported: false,
        codes: rows.map((r) => ({
          ...r,
          batch_id: null,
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
      batchSupported: true,
      codes: (primary.data ?? []).map(({ bound_browser_hash, ...rest }) => ({
        ...rest,
        is_browser_bound: Boolean(bound_browser_hash),
      })),
    });
  });

  app.post('/api/admin/access-codes', async (req, res) => {
    const admin = await requireCodeManager(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const body = (req.body ?? {}) as {
      action?: 'generate' | 'rotate' | 'bulk';
      count?: unknown;
      label?: unknown;
      numberLabels?: unknown;
      revokeExisting?: unknown;
      expiresInHours?: number | null;
      expiresInMinutes?: number | null;
      expiresAt?: string | null;
    };

    const action =
      body.action === 'rotate' ? 'rotate' : body.action === 'bulk' ? 'bulk' : 'generate';

    let count = 1;
    if (body.count !== undefined && body.count !== null) {
      if (
        typeof body.count !== 'number' ||
        !Number.isInteger(body.count) ||
        body.count < 1 ||
        body.count > MAX_BULK_COUNT
      ) {
        res.status(400).json({
          error: `Code count must be an integer between 1 and ${MAX_BULK_COUNT}.`,
        });
        return;
      }
      count = body.count;
    }

    const rawLabel = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
    const baseLabel = rawLabel || null;
    const numberLabels = body.numberLabels !== false;
    const shouldRevokeExisting = action === 'rotate' || body.revokeExisting === true;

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

    if (shouldRevokeExisting) {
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

    const codeSet = new Set<string>();
    const plaintextCodes: string[] = [];
    const codeHashes: string[] = [];

    for (let round = 0; round < 6 && plaintextCodes.length < count; round++) {
      const pending: Array<{ code: string; hash: string }> = [];
      while (plaintextCodes.length + pending.length < count) {
        const candidate = generateSecureCode(6);
        if (codeSet.has(candidate)) continue;
        codeSet.add(candidate);
        pending.push({ code: candidate, hash: sha256Hex(`code:${candidate}`) });
      }

      const { data: existingCollisions } = await admin.supabase
        .from('access_codes')
        .select('code_hash')
        .in(
          'code_hash',
          pending.map((p) => p.hash)
        );

      const collisionSet = new Set((existingCollisions ?? []).map((r) => r.code_hash));
      for (const item of pending) {
        if (!collisionSet.has(item.hash)) {
          plaintextCodes.push(item.code);
          codeHashes.push(item.hash);
        }
      }
    }

    if (plaintextCodes.length < count) {
      res.status(500).json({
        error: 'Unable to allocate enough unique access codes. Please try again.',
      });
      return;
    }

    const batchId = count > 1 ? crypto.randomUUID() : null;
    const baseInsertRows = plaintextCodes.map((plaintextCode, idx) => ({
      code_hash: codeHashes[idx],
      code_prefix: plaintextCode.slice(0, 2),
      label: formatIndexedLabel(baseLabel, idx, count, numberLabels),
      is_active: true,
      expires_at: resolvedExpiresAt,
      created_by: admin.user.id,
    }));

    const primaryRows = batchId
      ? baseInsertRows.map((r) => ({ ...r, batch_id: batchId }))
      : baseInsertRows;

    const primaryInsert = await admin.supabase
      .from('access_codes')
      .insert(primaryRows)
      .select(
        'id, code_prefix, label, batch_id, is_active, expires_at, used_at, bound_at, revoked_at, created_at'
      );

    if (primaryInsert.error && isMissingColumnError(primaryInsert.error)) {
      const noBatchInsert = await admin.supabase
        .from('access_codes')
        .insert(baseInsertRows)
        .select('id, code_prefix, label, is_active, expires_at, used_at, bound_at, revoked_at, created_at');

      if (!noBatchInsert.error && noBatchInsert.data) {
        const mapped = noBatchInsert.data.map((row) => ({
          ...row,
          batch_id: null,
          is_browser_bound: false,
        }));
        res.status(201).json({
          code: mapped[0],
          plaintextCode: plaintextCodes[0],
          codes: mapped,
          plaintextCodes,
          batchId: null,
        });
        return;
      }

      const fallbackInsert = await admin.supabase
        .from('access_codes')
        .insert(baseInsertRows)
        .select('id, code_prefix, label, is_active, expires_at, revoked_at, created_at');

      if (fallbackInsert.error || !fallbackInsert.data) {
        res.status(500).json({ error: 'Unable to generate access code(s).' });
        return;
      }
      const mappedFallback = fallbackInsert.data.map((row) => ({
        ...row,
        batch_id: null,
        used_at: null,
        bound_at: null,
        is_browser_bound: false,
      }));
      res.status(201).json({
        code: mappedFallback[0],
        plaintextCode: plaintextCodes[0],
        codes: mappedFallback,
        plaintextCodes,
        batchId: null,
      });
      return;
    }

    if (primaryInsert.error || !primaryInsert.data) {
      res.status(500).json({ error: 'Unable to generate access code(s).' });
      return;
    }

    const mapped = primaryInsert.data.map((row) => ({
      ...row,
      is_browser_bound: false,
    }));

    res.status(201).json({
      code: mapped[0],
      plaintextCode: plaintextCodes[0],
      codes: mapped,
      plaintextCodes,
      batchId,
    });
  });

  app.delete('/api/admin/access-codes', async (req, res) => {
    const admin = await requireCodeManager(req);
    if (admin && 'unconfigured' in admin) {
      sendUnconfigured(res);
      return;
    }
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const batchId = typeof req.query.batchId === 'string' ? req.query.batchId.trim() : '';

    if (batchId) {
      if (!UUID_RE.test(batchId)) {
        res.status(400).json({ error: 'Invalid batch id.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const { data: batchCodes, error: batchLookupErr } = await admin.supabase
        .from('access_codes')
        .select('id')
        .eq('batch_id', batchId)
        .eq('is_active', true);

      if (batchLookupErr) {
        res.status(400).json({ error: 'Unable to revoke batch.' });
        return;
      }

      const ids = (batchCodes ?? []).map((c) => c.id);
      await admin.supabase
        .from('access_codes')
        .update({ is_active: false, revoked_at: nowIso })
        .eq('batch_id', batchId)
        .eq('is_active', true);

      if (ids.length > 0) {
        await admin.supabase
          .from('access_sessions')
          .update({ revoked_at: nowIso })
          .in('access_code_id', ids)
          .is('revoked_at', null);
      }

      res.json({ revoked: true, count: ids.length });
      return;
    }

    if (!id || !UUID_RE.test(id)) {
      res.status(400).json({ error: 'Missing or invalid code id.' });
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

  // Staff / Code Manager role management (STRICTLY full admin only)
  app.get('/api/admin/staff', async (req, res) => {
    const staffAny = await requireCodeManager(req);
    if (staffAny && 'unconfigured' in staffAny) {
      sendUnconfigured(res);
      return;
    }
    if (!staffAny) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const admin = await requireAdmin(req);
    if (!admin || 'unconfigured' in admin) {
      res.status(403).json({
        error: 'Forbidden. Only full administrators can manage staff roles.',
      });
      return;
    }

    const { data, error } = await admin.supabase
      .from('admin_users')
      .select('user_id, email, role, created_at')
      .order('created_at', { ascending: true });

    if (error) {
      res.status(500).json({ error: 'Failed to load staff roles.' });
      return;
    }
    res.json({ staff: data ?? [] });
  });

  app.post('/api/admin/staff', async (req, res) => {
    const staffAny = await requireCodeManager(req);
    if (staffAny && 'unconfigured' in staffAny) {
      sendUnconfigured(res);
      return;
    }
    if (!staffAny) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const admin = await requireAdmin(req);
    if (!admin || 'unconfigured' in admin) {
      res.status(403).json({
        error: 'Forbidden. Only full administrators can manage staff roles.',
      });
      return;
    }

    const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
    const cleanEmail =
      typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';

    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (rawPassword && (rawPassword.length < 8 || rawPassword.length > 128)) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const { data: existingStaff } = await admin.supabase
      .from('admin_users')
      .select('user_id, email, role')
      .ilike('email', cleanEmail)
      .maybeSingle();

    if (existingStaff) {
      if (existingStaff.role === 'admin') {
        res.status(409).json({
          error: 'This email already belongs to a full administrator account.',
        });
        return;
      }
      res.status(409).json({ error: 'This account already has Code Manager access.' });
      return;
    }

    let targetUserId: string | null = null;
    let createdAuthUser = false;

    for (let page = 1; page <= 5; page++) {
      const { data: listData, error: listErr } = await admin.supabase.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (listErr) break;
      const users = listData?.users ?? [];
      const found = users.find((u) => (u.email ?? '').toLowerCase() === cleanEmail);
      if (found) {
        targetUserId = found.id;
        break;
      }
      if (users.length < 200) break;
    }

    if (!targetUserId) {
      if (!rawPassword) {
        res.status(400).json({
          error:
            'No existing user found with this email. Enter an initial password (8+ characters) to create their Code Manager login.',
        });
        return;
      }
      const { data: created, error: createErr } = await admin.supabase.auth.admin.createUser({
        email: cleanEmail,
        password: rawPassword,
        email_confirm: true,
      });
      if (createErr || !created?.user) {
        res.status(400).json({
          error: createErr?.message || 'Unable to create login account.',
        });
        return;
      }
      targetUserId = created.user.id;
      createdAuthUser = true;
    }

    const { data: insertedStaff, error: insertErr } = await admin.supabase
      .from('admin_users')
      .insert({
        user_id: targetUserId,
        email: cleanEmail,
        role: 'code_manager',
      })
      .select('user_id, email, role, created_at')
      .single();

    if (insertErr || !insertedStaff) {
      const msg = insertErr?.message ?? '';
      if (msg.includes('admin_users_role_check')) {
        res.status(500).json({
          error:
            'Database migration 009_code_manager_role.sql is required before adding code managers.',
        });
        return;
      }
      res.status(500).json({ error: 'Unable to grant Code Manager role.' });
      return;
    }

    res.status(201).json({ staff: insertedStaff, createdAuthUser });
  });

  app.delete('/api/admin/staff', async (req, res) => {
    const staffAny = await requireCodeManager(req);
    if (staffAny && 'unconfigured' in staffAny) {
      sendUnconfigured(res);
      return;
    }
    if (!staffAny) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const admin = await requireAdmin(req);
    if (!admin || 'unconfigured' in admin) {
      res.status(403).json({
        error: 'Forbidden. Only full administrators can manage staff roles.',
      });
      return;
    }

    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    if (!userId || !UUID_RE.test(userId)) {
      res.status(400).json({ error: 'Missing or invalid user id.' });
      return;
    }
    if (userId === admin.user.id) {
      res.status(400).json({ error: 'Cannot remove your own administrator access.' });
      return;
    }

    const { data: targetRow } = await admin.supabase
      .from('admin_users')
      .select('user_id, role')
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetRow) {
      res.status(404).json({ error: 'Staff account not found.' });
      return;
    }
    if (targetRow.role !== 'code_manager') {
      res.status(403).json({
        error: 'Full administrator accounts cannot be removed here.',
      });
      return;
    }

    const { error: delErr } = await admin.supabase
      .from('admin_users')
      .delete()
      .eq('user_id', userId)
      .eq('role', 'code_manager');

    if (delErr) {
      res.status(500).json({ error: 'Unable to revoke Code Manager access.' });
      return;
    }
    res.json({ removed: true });
  });
}
