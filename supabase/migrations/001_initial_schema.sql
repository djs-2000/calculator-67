-- Calculator: Initial Schema & Row Level Security Policies
-- Run in Supabase SQL Editor or via `supabase db push`

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Administrator roles table
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Game categories
CREATE TABLE IF NOT EXISTS public.game_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Games catalog
CREATE TABLE IF NOT EXISTS public.games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL,
  category_id uuid NOT NULL REFERENCES public.game_categories(id) ON DELETE RESTRICT,
  thumbnail_url text NOT NULL DEFAULT '',
  play_mode text NOT NULL DEFAULT 'builtin' CHECK (play_mode IN ('builtin', 'embed', 'external')),
  embed_url text,
  external_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Access codes (stored exclusively as SHA-256 hashes, never plaintext)
CREATE TABLE IF NOT EXISTS public.access_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash text NOT NULL UNIQUE,
  code_prefix text NOT NULL,
  label text,
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  used_at timestamptz,
  bound_browser_hash text,
  bound_at timestamptz,
  revoked_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Expiring visitor sessions tied to a specific access code and browser
CREATE TABLE IF NOT EXISTS public.access_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  access_code_id uuid NOT NULL REFERENCES public.access_codes(id) ON DELETE CASCADE,
  browser_hash text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Server-side rate limiting table for access code verification
CREATE TABLE IF NOT EXISTS public.access_rate_limits (
  ip_hash text PRIMARY KEY,
  attempts int NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz
);

-- 7. Application settings
CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Helper function to verify admin membership cleanly in RLS
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_users WHERE user_id = auth.uid() AND role = 'admin'
  );
$$;

-- Enable Row Level Security on every table
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- Policies: admin_users
DROP POLICY IF EXISTS "Admins can view own admin record" ON public.admin_users;
CREATE POLICY "Admins can view own admin record"
  ON public.admin_users FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Policies: game_categories (protected: NO anonymous SELECT)
DROP POLICY IF EXISTS "Admins full access to game_categories" ON public.game_categories;
CREATE POLICY "Admins full access to game_categories"
  ON public.game_categories FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Policies: games (protected: NO anonymous SELECT; catalog served only after authorization)
DROP POLICY IF EXISTS "Admins full access to games" ON public.games;
CREATE POLICY "Admins full access to games"
  ON public.games FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Policies: access_codes (admin read metadata; mutations via service role / Edge Functions)
DROP POLICY IF EXISTS "Admins can view access_codes" ON public.access_codes;
CREATE POLICY "Admins can view access_codes"
  ON public.access_codes FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Policies: app_settings
DROP POLICY IF EXISTS "Admins full access to app_settings" ON public.app_settings;
CREATE POLICY "Admins full access to app_settings"
  ON public.app_settings FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Explicit PostgreSQL role grants (RLS remains strictly enforced)
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT SELECT ON public.admin_users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.game_categories, public.games, public.access_codes, public.app_settings TO authenticated;

-- Seed guide categories
INSERT INTO public.game_categories (name, slug, sort_order) VALUES
  ('Spatial Mechanics', 'spatial-mechanics', 1),
  ('Number & Grid', 'number-grid', 2),
  ('Tactics & Logic', 'tactics-logic', 3),
  ('Physics & Motion', 'physics-motion', 4),
  ('Sequence & Timing', 'sequence-timing', 5),
  ('Collaborative', 'collaborative', 6),
  ('Quick Reference', 'quick-reference', 7),
  ('General', 'general', 8)
ON CONFLICT (slug) DO NOTHING;

-- Seed initial interactive guides catalog
INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'grid-path', 'Grid Pathing Guide', 'Step-by-step guide to Hamiltonian path planning, turning radius control, and spatial efficiency on a bounded grid.', id, 'builtin:grid-path', 'builtin', NULL, NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'powers-merge', 'Powers of Two Merge Guide', 'Walkthrough of corner-anchoring heuristics, monotonic row ordering, and exponential tile-merging on a 4x4 grid.', id, 'builtin:powers-merge', 'builtin', NULL, NULL, true
FROM public.game_categories WHERE slug = 'number-grid'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'elastic-reflection', 'Elastic Reflection Guide', 'Visual guide to rebound angle geometry, momentum deflection, and target-clearing sequencing with a live canvas.', id, 'builtin:elastic-reflection', 'builtin', NULL, NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'adjacency-deduction', 'Adjacency Deduction Guide', 'Logical deduction guide covering numeric neighborhood constraints and safe-cell elimination on a matrix.', id, 'builtin:adjacency-deduction', 'builtin', NULL, NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'open-chess-study', 'Classical Board Tactics Guide', 'Structured guide to opening principles, tactical forks, endgame calculation, and official external study boards.', id, '', 'external', NULL, 'https://lichess.org', true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'polytrack-kinematics', 'PolyTrack — Spline Kinematics & Friction Lab', 'Interactive low-poly kinematic simulation analyzing centripetal acceleration, banked-curve friction limits, spline curvature optimization, and angular momentum across bounded tracks.', id, '', 'embed', '/modules/polytrack/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'retrobowl-kinematics', 'Retro Bowl — Parabolic Trajectory & Expected Value Lab', 'Applied probability and projectile mechanics simulation modeling parabolic release angles, lateral intercept vectors, expected-value decision trees, and discrete interval budgeting.', id, '', 'embed', '/modules/retro-bowl/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'drivemad-kinematics', 'Drive Mad — Torque Equilibrium & Suspension Lab', 'Rigid-body mechanics simulation investigating rotational torque, center-of-mass balance, suspension impulse damping, and wheel-surface static friction across irregular terrain.', id, '', 'embed', '/modules/drive-mad/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'geometrydash-kinematics', 'Geometry Dash — Periodic Kinematics & Harmonic Timing Lab', 'Discrete-interval kinematics simulation examining periodic rhythmic synchronization, constant horizontal phase velocity, and ballistic vertical impulse trajectories.', id, '', 'embed', '/modules/geometry-dash/index.html', NULL, true
FROM public.game_categories WHERE slug = 'sequence-timing'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT '8ball-billiards-physics', '8-Ball Billiards — Elastic Collision & Vector Reflection Lab', 'Rigid-sphere 2D mechanics simulation investigating elastic momentum transfer, oblique cue-impact angles, and boundary reflection vectors.', id, '', 'embed', '/modules/8ball-billiards/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'baldis-basics-pathfinding', 'Field Camp Navigation — Heuristic Pathfinding & Resource Lab', 'First-person spatial navigation simulation modeling resource conservation, dynamic pursuit-avoidance vectors, and bounded stamina allocation.', id, '', 'embed', '/modules/baldis-basics/index.html', NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'cluster-rush-kinematics', 'Cluster Rush — Moving-Frame Projectile Kinematics Lab', 'Galilean reference-frame simulation analyzing relative horizontal momentum, parabolic leap intervals, and stacked rigid-body collision shifts.', id, '', 'embed', '/modules/cluster-rush/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'cookie-clicker-exponential', 'Cookie Clicker — Compound Growth & Marginal Yield Lab', 'Exponential production modeling simulation comparing discrete unit output, geometric cost scaling, and optimal marginal-yield investment curves.', id, '', 'embed', '/modules/cookie-clicker/index.html', NULL, true
FROM public.game_categories WHERE slug = 'number-grid'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'doodle-jump-parabola', 'Doodle Jump — Vertical Impulse & Parabolic Apex Lab', 'Vertical kinematics simulation examining uniform gravitational deceleration, periodic upward impulse resets, and horizontal torus wraparound bounds.', id, '', 'embed', '/modules/doodle-jump/index.html', NULL, true
FROM public.game_categories WHERE slug = 'sequence-timing'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'flappy-bird-gravity', 'Flappy Bird — Constant-g Impulse & Aperture Timing Lab', 'Constant-acceleration projectile simulation evaluating discrete vertical velocity impulses against fixed-aperture periodic barriers.', id, '', 'embed', '/modules/flappy-bird/index.html', NULL, true
FROM public.game_categories WHERE slug = 'sequence-timing'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'google-snake-grid', 'Hamiltonian Grid Pathing — Bounded Matrix Traversal Lab', 'Combinatorial grid simulation exploring self-avoiding spatial paths, monotonic tail expansion, and modular space-filling heuristics.', id, '', 'embed', '/modules/google-snake/index.html', NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'google-solitaire-combinatorics', 'Klondike Solitaire — Combinatorial Sorting & State Trees Lab', 'Discrete state-space deduction lab analyzing partial-information sorting permutations, alternating-parity cascades, and reveal probabilities.', id, '', 'embed', '/modules/google-solitaire/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'minecraft-voxel-space', 'Eaglercraft Voxel Lab — Discrete 3D Coordinate Geometry', 'Three-dimensional integer lattice simulation exploring Cartesian voxel indexing, surface-normal raycasting, and structural block constraints.', id, '', 'embed', '/modules/minecraft/index.html', NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'motox3m-kinematics', 'Moto X3M — Rotational Mechanics & Ramp Kinematics Lab', '2D rotational dynamics simulation modeling inclined-plane acceleration, mid-air angular velocity control, and radial centripetal loops.', id, '', 'embed', '/modules/motox3m/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'motox3m-pool-fluid', 'Moto X3M Pool — Buoyancy Damping & Fluid Drag Mechanics Lab', 'Hydrodynamic resistance and rotational kinematics simulation analyzing fluid drag transitions, buoyant impulse recovery, and ramp exit speeds.', id, '', 'embed', '/modules/motox3m-pool/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'motox3m-spooky-torque', 'Moto X3M Spooky — Variable Friction & Impulse Timing Lab', 'Non-uniform surface mechanics simulation testing oscillatory obstacles, dynamic pitch corrections, and high-angle rotational landings.', id, '', 'embed', '/modules/motox3m-spooky/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'motox3m-winter-friction', 'Moto X3M Winter — Low-Friction Coefficient & Glide Lab', 'Low-friction planar kinematics lab studying reduced kinetic drag, extended stopping distances, and steep icy incline braking control.', id, '', 'embed', '/modules/motox3m-winter/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'papas-burgeria-queueing', 'Burgeria Operations — Multi-Stage Queueing & Thermal Timing Lab', 'Operations-research simulation modeling M/M/k service queues, parallel thermal cooking intervals, and sequential stack assembly accuracy.', id, '', 'embed', '/modules/papas-burgeria/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'papas-freezeria-scheduling', 'Freezeria Operations — Parallel Scheduling & Blend Ratio Lab', 'Pipeline scheduling simulation balancing concurrent mixing durations, arrival-rate variance, and proportional ingredient layering.', id, '', 'embed', '/modules/papas-freezeria/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'papas-pizzeria-partition', 'Pizzeria Operations — Radial Partitioning & Oven Scheduling Lab', 'Geometric quadrant distribution and batch-scheduling simulation analyzing angular slice symmetry and multi-slot thermal bake cycles.', id, '', 'embed', '/modules/papas-pizzeria/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'paperio2-polygon-area', 'Paper.io 2 — Enclosed Polygon Area & Boundary Risk Lab', 'Planar computational geometry simulation quantifying closed-loop region capture against open-perimeter interception risk.', id, '', 'embed', '/modules/paperio2/index.html', NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'push-your-luck-probability', 'Push Your Luck — Cumulative Probability & Stopping-Time Lab', 'Stochastic decision simulation evaluating geometric hazard escalation, marginal expected-value thresholds, and optimal stopping rules.', id, '', 'embed', '/modules/push-your-luck/index.html', NULL, true
FROM public.game_categories WHERE slug = 'number-grid'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'slope-ball-incline', 'Slope Ball — Inclined Plane Acceleration & Reflex Lab', 'Continuous gravitational incline simulation studying exponentially rising tangential speed, lateral corridor steering, and boundary drops.', id, '', 'embed', '/modules/slope-ball/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'stick-archers-ballistics', 'Stick Archers — Ballistic Trajectory & Windage Vectors Lab', '2D projectile physics simulation solving elevation angles, initial tension velocities, and gravitational drop compensation across terrain.', id, '', 'embed', '/modules/stick-archers-battle/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'superhot-time-dilation', 'SUPERHOT — Velocity-Coupled Time Step & Vector Avoidance Lab', 'Discrete temporal-scaling simulation demonstrating linear time-step coupling where environmental projectile advancement scales with agent velocity.', id, '', 'embed', '/modules/superhot/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'tiny-fishing-depth', 'Tiny Fishing — Depth Distribution & Expected-Value Yield Lab', 'Stratified probability simulation examining depth-dependent value distributions, capacity constraints, and incremental gear reinvestment.', id, '', 'embed', '/modules/tiny-fishing/index.html', NULL, true
FROM public.game_categories WHERE slug = 'number-grid'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'whg-periodic-motion', 'Boundary Precision — Periodic Phase & Path Optimization Lab', 'Deterministic phase-synchronization lab computing safe traversal windows across periodic harmonic oscillators and narrow orthogonal corridors.', id, '', 'embed', '/modules/worlds-hardest-game/index.html', NULL, true
FROM public.game_categories WHERE slug = 'sequence-timing'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.app_settings (key, value) VALUES
  ('session_ttl_hours', '{"hours": 8}'::jsonb),
  ('rate_limit', '{"max_attempts": 25, "window_minutes": 60}'::jsonb)
ON CONFLICT (key) DO NOTHING;
