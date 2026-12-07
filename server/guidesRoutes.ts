import type { Express } from 'express';
import { isValidHttpUrl, sendUnconfigured, slugify } from './config.js';
import { requireAdmin, verifyVisitorOrAdmin } from './auth.js';
import {
  EXCLUDED_SLUGS,
  LEGACY_CATEGORY_MAP,
  LEGACY_GUIDE_MAP,
  SERVER_EMBED_BLUEPRINTS,
  resolveServerSelfHostedEmbed,
} from './catalogData.js';

function mapAdminGuideRow(row: Record<string, unknown>) {
  return {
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
  };
}

export function registerGuideRoutes(app: Express): void {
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
          .select(
            'id, slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active, created_at'
          )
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

  // Admin guides CRUD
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
      .select(
        'id, slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active, created_at, updated_at'
      )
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
}
