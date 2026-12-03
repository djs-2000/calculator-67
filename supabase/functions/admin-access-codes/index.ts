import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { requireAdmin, sha256Hex } from '../_shared/auth.ts';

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const admin = await requireAdmin(req);
    if (!admin) {
      return jsonResponse({ error: 'Unauthorized.' }, 401);
    }

    const { supabase, user } = admin;

    if (req.method === 'GET') {
      const primary = await supabase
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
        const usedFallback = await supabase
          .from('access_codes')
          .select('id, code_prefix, label, is_active, expires_at, used_at, revoked_at, created_at')
          .order('created_at', { ascending: false });

        if (!usedFallback.error) {
          return jsonResponse({
            admin: admin.admin,
            browserBindingSupported: false,
            codes: (usedFallback.data ?? []).map((r) => ({
              ...r,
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
          codes: rows.map((r) => ({
            ...r,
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
        codes: (primary.data ?? []).map(({ bound_browser_hash, ...rest }) => ({
          ...rest,
          is_browser_bound: Boolean(bound_browser_hash),
        })),
      });
    }

    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
        action?: 'generate' | 'rotate';
        label?: string;
        expiresInHours?: number | null;
        expiresInMinutes?: number | null;
        expiresAt?: string | null;
      };

      const action = body.action === 'rotate' ? 'rotate' : 'generate';
      const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : null;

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

      if (action === 'rotate') {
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

      const plaintextCode = generateSecureCode(6);
      const codeHash = await sha256Hex(`code:${plaintextCode}`);
      const codePrefix = plaintextCode.slice(0, 2);
      const expiresAt = resolvedExpiresAt;

      const primaryInsert = await supabase
        .from('access_codes')
        .insert({
          code_hash: codeHash,
          code_prefix: codePrefix,
          label,
          is_active: true,
          expires_at: expiresAt,
          created_by: user.id,
        })
        .select('id, code_prefix, label, is_active, expires_at, used_at, bound_at, revoked_at, created_at')
        .single();

      if (
        primaryInsert.error &&
        (primaryInsert.error.code === '42703' ||
          primaryInsert.error.message?.includes('bound_at') ||
          primaryInsert.error.message?.includes('used_at'))
      ) {
        const fallbackInsert = await supabase
          .from('access_codes')
          .insert({
            code_hash: codeHash,
            code_prefix: codePrefix,
            label,
            is_active: true,
            expires_at: expiresAt,
            created_by: user.id,
          })
          .select('id, code_prefix, label, is_active, expires_at, revoked_at, created_at')
          .single();

        if (fallbackInsert.error || !fallbackInsert.data) {
          return jsonResponse({ error: 'Unable to create access code.' }, 500);
        }
        return jsonResponse(
          {
            code: {
              ...fallbackInsert.data,
              used_at: null,
              bound_at: null,
              is_browser_bound: false,
            },
            plaintextCode,
          },
          201
        );
      }

      if (primaryInsert.error || !primaryInsert.data) {
        return jsonResponse({ error: 'Unable to create access code.' }, 500);
      }

      return jsonResponse(
        {
          code: { ...primaryInsert.data, is_browser_bound: false },
          plaintextCode,
        },
        201
      );
    }

    if (req.method === 'DELETE') {
      const url = new URL(req.url);
      const id = url.searchParams.get('id')?.trim() ?? '';
      if (!id) return jsonResponse({ error: 'Missing code id.' }, 400);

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
