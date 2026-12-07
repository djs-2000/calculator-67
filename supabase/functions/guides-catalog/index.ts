import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { verifyVisitorOrAdmin } from '../_shared/auth.ts';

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

const EMBED_BLUEPRINTS: Array<{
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

function resolveSelfHostedEmbed(slug: string, title: string): string | null {
  const lowerSlug = slug.toLowerCase();
  const lowerTitle = title.toLowerCase();
  for (const bp of EMBED_BLUEPRINTS) {
    if (bp.slug === lowerSlug || bp.aliases?.includes(lowerSlug)) {
      return bp.embed_url;
    }
  }
  for (const bp of EMBED_BLUEPRINTS) {
    const folderMatch = bp.embed_url.match(/^\/modules\/([^/]+)\//i);
    const folder = folderMatch?.[1]?.toLowerCase();
    const spacedFolder = folder?.replace(/-/g, ' ');
    if (
      (folder && (lowerTitle.includes(folder) || lowerSlug.includes(folder))) ||
      (spacedFolder && lowerTitle.includes(spacedFolder))
    ) {
      return bp.embed_url;
    }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const auth = await verifyVisitorOrAdmin(req);
    if (!auth.authorized) {
      return jsonResponse({ error: 'Authorization required.' }, 401);
    }

    const [{ data: rawCategories, error: catErr }, { data: rawItems, error: itemErr }] =
      await Promise.all([
        auth.supabase
          .from('game_categories')
          .select('id, name, slug, sort_order')
          .order('sort_order', { ascending: true }),
        auth.supabase
          .from('games')
          .select(
            'id, slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active, created_at'
          )
          .eq('is_active', true)
          .order('title', { ascending: true }),
      ]);

    if (catErr || itemErr) {
      return jsonResponse({ error: 'Unable to load catalog.' }, 500);
    }

    const categories = (rawCategories ?? []).map((cat) => {
      const mapped = LEGACY_CATEGORY_MAP[cat.slug];
      return mapped
        ? { ...cat, name: mapped.name, slug: mapped.slug }
        : cat;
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
        const selfHostedEmbed = resolveSelfHostedEmbed(resolvedSlug, resolvedTitle);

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

    for (const bp of EMBED_BLUEPRINTS) {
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

    return jsonResponse({ categories, guides });
  } catch {
    return jsonResponse({ error: 'Catalog service unavailable.' }, 500);
  }
});
