import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { requireAdmin, requireCodeManager, sha256Hex } from '../_shared/auth.ts';

const MAX_BULK_COUNT = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generateSecureCode(length = 6): string {
  const digits = '0123456789';
  let out = '';
  while (out.length < length) {
    const bytes = new Uint8Array(length * 2);
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte >= 250) continue; // avoid modulo bias
      out += digits[byte % 10];
      if (out.length === length) break;
    }
  }
  return out;
}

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const reqUrl = new URL(req.url);
    const resource = reqUrl.searchParams.get('resource')?.trim() ?? '';

    if (resource === 'staff') {
      const staffAny = await requireCodeManager(req);
      if (!staffAny) {
        return jsonResponse({ error: 'Unauthorized.' }, 401);
      }
      const admin = await requireAdmin(req);
      if (!admin) {
        return jsonResponse(
          { error: 'Forbidden. Only full administrators can manage staff roles.' },
          403
        );
      }

      const { supabase, user } = admin;

      if (req.method === 'GET') {
        const { data, error } = await supabase
          .from('admin_users')
          .select('user_id, email, role, created_at')
          .order('created_at', { ascending: true });
        if (error) {
          return jsonResponse({ error: 'Failed to load staff roles.' }, 500);
        }
        return jsonResponse({ staff: data ?? [] });
      }

      if (req.method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as {
          email?: unknown;
          password?: unknown;
        };
        const cleanEmail =
          typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
        const rawPassword = typeof body.password === 'string' ? body.password : '';

        if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
          return jsonResponse({ error: 'Enter a valid email address.' }, 400);
        }
        if (rawPassword && (rawPassword.length < 8 || rawPassword.length > 128)) {
          return jsonResponse(
            { error: 'Password must be between 8 and 128 characters.' },
            400
          );
        }

        const { data: existingStaff } = await supabase
          .from('admin_users')
          .select('user_id, email, role')
          .ilike('email', cleanEmail)
          .maybeSingle();

        if (existingStaff) {
          if (existingStaff.role === 'admin') {
            return jsonResponse(
              { error: 'This email already belongs to a full administrator account.' },
              409
            );
          }
          return jsonResponse(
            { error: 'This account already has Code Manager access.' },
            409
          );
        }

        let targetUserId: string | null = null;
        let createdAuthUser = false;

        for (let page = 1; page <= 5; page++) {
          const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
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
            return jsonResponse(
              {
                error:
                  'No existing user found with this email. Enter an initial password (8+ characters) to create their Code Manager login.',
              },
              400
            );
          }
          const { data: created, error: createErr } = await supabase.auth.admin.createUser({
            email: cleanEmail,
            password: rawPassword,
            email_confirm: true,
          });
          if (createErr || !created?.user) {
            return jsonResponse(
              { error: createErr?.message || 'Unable to create login account.' },
              400
            );
          }
          targetUserId = created.user.id;
          createdAuthUser = true;
        }

        const { data: insertedStaff, error: insertErr } = await supabase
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
            return jsonResponse(
              {
                error:
                  'Database migration 009_code_manager_role.sql is required before adding code managers.',
              },
              500
            );
          }
          return jsonResponse({ error: 'Unable to grant Code Manager role.' }, 500);
        }

        return jsonResponse({ staff: insertedStaff, createdAuthUser }, 201);
      }

      if (req.method === 'DELETE') {
        const userId = reqUrl.searchParams.get('userId')?.trim() ?? '';
        if (!userId || !UUID_RE.test(userId)) {
          return jsonResponse({ error: 'Missing or invalid user id.' }, 400);
        }
        if (userId === user.id) {
          return jsonResponse({ error: 'Cannot remove your own administrator access.' }, 400);
        }

        const { data: targetRow } = await supabase
          .from('admin_users')
          .select('user_id, role')
          .eq('user_id', userId)
          .maybeSingle();

        if (!targetRow) {
          return jsonResponse({ error: 'Staff account not found.' }, 404);
        }
        if (targetRow.role !== 'code_manager') {
          return jsonResponse(
            { error: 'Full administrator accounts cannot be removed here.' },
            403
          );
        }

        const { error: delErr } = await supabase
          .from('admin_users')
          .delete()
          .eq('user_id', userId)
          .eq('role', 'code_manager');

        if (delErr) {
          return jsonResponse({ error: 'Unable to revoke Code Manager access.' }, 500);
        }
        return jsonResponse({ removed: true });
      }

      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    const admin = await requireCodeManager(req);
    if (!admin) {
      return jsonResponse({ error: 'Unauthorized.' }, 401);
    }

    const { supabase, user } = admin;

    if (req.method === 'GET') {
      const primary = await supabase
        .from('access_codes')
        .select(
          'id, code_prefix, label, batch_id, is_active, expires_at, used_at, bound_at, bound_browser_hash, revoked_at, created_at'
        )
        .order('created_at', { ascending: false });

      if (primary.error && isMissingColumnError(primary.error)) {
        const noBatch = await supabase
          .from('access_codes')
          .select(
            'id, code_prefix, label, is_active, expires_at, used_at, bound_at, bound_browser_hash, revoked_at, created_at'
          )
          .order('created_at', { ascending: false });

        if (!noBatch.error) {
          return jsonResponse({
            admin: admin.admin,
            browserBindingSupported: true,
            batchSupported: false,
            codes: (noBatch.data ?? []).map(({ bound_browser_hash, ...rest }) => ({
              ...rest,
              batch_id: null,
              is_browser_bound: Boolean(bound_browser_hash),
            })),
          });
        }

        const usedFallback = await supabase
          .from('access_codes')
          .select('id, code_prefix, label, is_active, expires_at, used_at, revoked_at, created_at')
          .order('created_at', { ascending: false });

        if (!usedFallback.error) {
          return jsonResponse({
            admin: admin.admin,
            browserBindingSupported: false,
            batchSupported: false,
            codes: (usedFallback.data ?? []).map((r) => ({
              ...r,
              batch_id: null,
              bound_at: null,
              is_browser_bound: false,
            })),
          });
        }

        const legacyFallback = await supabase
          .from('access_codes')
          .select('id, code_prefix, label, is_active, expires_at, revoked_at, created_at')
          .order('created_at', { ascending: false });

        if (legacyFallback.error) {
          return jsonResponse({ error: 'Failed to load access codes.' }, 500);
        }

        const rows = legacyFallback.data ?? [];
        const codeIds = rows.map((r) => r.id);
        const usedMap = new Map<string, string>();
        if (codeIds.length > 0) {
          const { data: sessions } = await supabase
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

        return jsonResponse({
          admin: admin.admin,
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
      }

      if (primary.error) return jsonResponse({ error: 'Failed to load access codes.' }, 500);

      return jsonResponse({
        admin: admin.admin,
        browserBindingSupported: true,
        batchSupported: true,
        codes: (primary.data ?? []).map(({ bound_browser_hash, ...rest }) => ({
          ...rest,
          is_browser_bound: Boolean(bound_browser_hash),
        })),
      });
    }

    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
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
          return jsonResponse(
            { error: `Code count must be an integer between 1 and ${MAX_BULK_COUNT}.` },
            400
          );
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
          return jsonResponse({ error: 'Expiration time must be a valid future date.' }, 400);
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
        const { data: activeCodes } = await supabase
          .from('access_codes')
          .select('id')
          .eq('is_active', true);

        await supabase
          .from('access_codes')
          .update({ is_active: false, revoked_at: nowIso })
          .eq('is_active', true);

        if (activeCodes && activeCodes.length > 0) {
          await supabase
            .from('access_sessions')
            .update({ revoked_at: nowIso })
            .in(
              'access_code_id',
              activeCodes.map((c) => c.id)
            )
            .is('revoked_at', null);
        }
      }

      // Generate unique 6-digit codes and verify no collisions against existing rows
      const codeSet = new Set<string>();
      const plaintextCodes: string[] = [];
      const codeHashes: string[] = [];

      for (let round = 0; round < 6 && plaintextCodes.length < count; round++) {
        const pending: Array<{ code: string; hash: string }> = [];
        while (plaintextCodes.length + pending.length < count) {
          const candidate = generateSecureCode(6);
          if (codeSet.has(candidate)) continue;
          codeSet.add(candidate);
          pending.push({ code: candidate, hash: await sha256Hex(`code:${candidate}`) });
        }

        const { data: existingCollisions } = await supabase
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
        return jsonResponse(
          { error: 'Unable to allocate enough unique access codes. Please try again.' },
          500
        );
      }

      const batchId = count > 1 ? crypto.randomUUID() : null;
      const baseInsertRows = plaintextCodes.map((plaintextCode, idx) => ({
        code_hash: codeHashes[idx],
        code_prefix: plaintextCode.slice(0, 2),
        label: formatIndexedLabel(baseLabel, idx, count, numberLabels),
        is_active: true,
        expires_at: resolvedExpiresAt,
        created_by: user.id,
      }));

      const primaryRows = batchId
        ? baseInsertRows.map((r) => ({ ...r, batch_id: batchId }))
        : baseInsertRows;

      const primaryInsert = await supabase
        .from('access_codes')
        .insert(primaryRows)
        .select(
          'id, code_prefix, label, batch_id, is_active, expires_at, used_at, bound_at, revoked_at, created_at'
        );

      if (primaryInsert.error && isMissingColumnError(primaryInsert.error)) {
        const noBatchInsert = await supabase
          .from('access_codes')
          .insert(baseInsertRows)
          .select('id, code_prefix, label, is_active, expires_at, used_at, bound_at, revoked_at, created_at');

        if (!noBatchInsert.error && noBatchInsert.data) {
          const mapped = noBatchInsert.data.map((row) => ({
            ...row,
            batch_id: null,
            is_browser_bound: false,
          }));
          return jsonResponse(
            {
              code: mapped[0],
              plaintextCode: plaintextCodes[0],
              codes: mapped,
              plaintextCodes,
              batchId: null,
            },
            201
          );
        }

        const fallbackInsert = await supabase
          .from('access_codes')
          .insert(baseInsertRows)
          .select('id, code_prefix, label, is_active, expires_at, revoked_at, created_at');

        if (fallbackInsert.error || !fallbackInsert.data) {
          return jsonResponse({ error: 'Unable to create access code(s).' }, 500);
        }
        const mappedFallback = fallbackInsert.data.map((row) => ({
          ...row,
          batch_id: null,
          used_at: null,
          bound_at: null,
          is_browser_bound: false,
        }));
        return jsonResponse(
          {
            code: mappedFallback[0],
            plaintextCode: plaintextCodes[0],
            codes: mappedFallback,
            plaintextCodes,
            batchId: null,
          },
          201
        );
      }

      if (primaryInsert.error || !primaryInsert.data) {
        return jsonResponse({ error: 'Unable to create access code(s).' }, 500);
      }

      const mapped = primaryInsert.data.map((row) => ({
        ...row,
        is_browser_bound: false,
      }));

      return jsonResponse(
        {
          code: mapped[0],
          plaintextCode: plaintextCodes[0],
          codes: mapped,
          plaintextCodes,
          batchId,
        },
        201
      );
    }

    if (req.method === 'DELETE') {
      const url = new URL(req.url);
      const id = url.searchParams.get('id')?.trim() ?? '';
      const batchId = url.searchParams.get('batchId')?.trim() ?? '';

      if (batchId) {
        if (!UUID_RE.test(batchId)) {
          return jsonResponse({ error: 'Invalid batch id.' }, 400);
        }
        const nowIso = new Date().toISOString();
        const { data: batchCodes, error: batchLookupErr } = await supabase
          .from('access_codes')
          .select('id')
          .eq('batch_id', batchId)
          .eq('is_active', true);

        if (batchLookupErr) {
          return jsonResponse({ error: 'Unable to revoke batch.' }, 400);
        }

        const ids = (batchCodes ?? []).map((c) => c.id);
        await supabase
          .from('access_codes')
          .update({ is_active: false, revoked_at: nowIso })
          .eq('batch_id', batchId)
          .eq('is_active', true);

        if (ids.length > 0) {
          await supabase
            .from('access_sessions')
            .update({ revoked_at: nowIso })
            .in('access_code_id', ids)
            .is('revoked_at', null);
        }

        return jsonResponse({ revoked: true, count: ids.length });
      }

      if (!id || !UUID_RE.test(id)) {
        return jsonResponse({ error: 'Missing or invalid code id.' }, 400);
      }

      const nowIso = new Date().toISOString();
      await supabase
        .from('access_codes')
        .update({ is_active: false, revoked_at: nowIso })
        .eq('id', id);

      await supabase
        .from('access_sessions')
        .update({ revoked_at: nowIso })
        .eq('access_code_id', id)
        .is('revoked_at', null);

      return jsonResponse({ revoked: true });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  } catch {
    return jsonResponse({ error: 'Access code service unavailable.' }, 500);
  }
});
