-- Upsert all 27 new self-hosted simulation modules, re-enable Moto X3M,
-- and clear any legacy IP-bucket rate-limit records so only 25-attempt / 1-hour browser limits apply.

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT '8ball-billiards-physics', '8-Ball Billiards — Elastic Collision & Vector Reflection Lab', 'Rigid-sphere 2D mechanics simulation investigating elastic momentum transfer, oblique cue-impact angles, and boundary reflection vectors.', id, '', 'embed', '/modules/8ball-billiards/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'baldis-basics-pathfinding', 'Field Camp Navigation — Heuristic Pathfinding & Resource Lab', 'First-person spatial navigation simulation modeling resource conservation, dynamic pursuit-avoidance vectors, and bounded stamina allocation.', id, '', 'embed', '/modules/baldis-basics/index.html', NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'cluster-rush-kinematics', 'Cluster Rush — Moving-Frame Projectile Kinematics Lab', 'Galilean reference-frame simulation analyzing relative horizontal momentum, parabolic leap intervals, and stacked rigid-body collision shifts.', id, '', 'embed', '/modules/cluster-rush/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'cookie-clicker-exponential', 'Cookie Clicker — Compound Growth & Marginal Yield Lab', 'Exponential production modeling simulation comparing discrete unit output, geometric cost scaling, and optimal marginal-yield investment curves.', id, '', 'embed', '/modules/cookie-clicker/index.html', NULL, true
FROM public.game_categories WHERE slug = 'number-grid'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'doodle-jump-parabola', 'Doodle Jump — Vertical Impulse & Parabolic Apex Lab', 'Vertical kinematics simulation examining uniform gravitational deceleration, periodic upward impulse resets, and horizontal torus wraparound bounds.', id, '', 'embed', '/modules/doodle-jump/index.html', NULL, true
FROM public.game_categories WHERE slug = 'sequence-timing'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'flappy-bird-gravity', 'Flappy Bird — Constant-g Impulse & Aperture Timing Lab', 'Constant-acceleration projectile simulation evaluating discrete vertical velocity impulses against fixed-aperture periodic barriers.', id, '', 'embed', '/modules/flappy-bird/index.html', NULL, true
FROM public.game_categories WHERE slug = 'sequence-timing'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'google-snake-grid', 'Hamiltonian Grid Pathing — Bounded Matrix Traversal Lab', 'Combinatorial grid simulation exploring self-avoiding spatial paths, monotonic tail expansion, and modular space-filling heuristics.', id, '', 'embed', '/modules/google-snake/index.html', NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'google-solitaire-combinatorics', 'Klondike Solitaire — Combinatorial Sorting & State Trees Lab', 'Discrete state-space deduction lab analyzing partial-information sorting permutations, alternating-parity cascades, and reveal probabilities.', id, '', 'embed', '/modules/google-solitaire/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'minecraft-voxel-space', 'Eaglercraft Voxel Lab — Discrete 3D Coordinate Geometry', 'Three-dimensional integer lattice simulation exploring Cartesian voxel indexing, surface-normal raycasting, and structural block constraints.', id, '', 'embed', '/modules/minecraft/index.html', NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'motox3m-kinematics', 'Moto X3M — Rotational Mechanics & Ramp Kinematics Lab', '2D rotational dynamics simulation modeling inclined-plane acceleration, mid-air angular velocity control, and radial centripetal loops.', id, '', 'embed', '/modules/motox3m/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'motox3m-pool-fluid', 'Moto X3M Pool — Buoyancy Damping & Fluid Drag Mechanics Lab', 'Hydrodynamic resistance and rotational kinematics simulation analyzing fluid drag transitions, buoyant impulse recovery, and ramp exit speeds.', id, '', 'embed', '/modules/motox3m-pool/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'motox3m-spooky-torque', 'Moto X3M Spooky — Variable Friction & Impulse Timing Lab', 'Non-uniform surface mechanics simulation testing oscillatory obstacles, dynamic pitch corrections, and high-angle rotational landings.', id, '', 'embed', '/modules/motox3m-spooky/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'motox3m-winter-friction', 'Moto X3M Winter — Low-Friction Coefficient & Glide Lab', 'Low-friction planar kinematics lab studying reduced kinetic drag, extended stopping distances, and steep icy incline braking control.', id, '', 'embed', '/modules/motox3m-winter/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'papas-burgeria-queueing', 'Burgeria Operations — Multi-Stage Queueing & Thermal Timing Lab', 'Operations-research simulation modeling M/M/k service queues, parallel thermal cooking intervals, and sequential stack assembly accuracy.', id, '', 'embed', '/modules/papas-burgeria/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'papas-freezeria-scheduling', 'Freezeria Operations — Parallel Scheduling & Blend Ratio Lab', 'Pipeline scheduling simulation balancing concurrent mixing durations, arrival-rate variance, and proportional ingredient layering.', id, '', 'embed', '/modules/papas-freezeria/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'papas-pizzeria-partition', 'Pizzeria Operations — Radial Partitioning & Oven Scheduling Lab', 'Geometric quadrant distribution and batch-scheduling simulation analyzing angular slice symmetry and multi-slot thermal bake cycles.', id, '', 'embed', '/modules/papas-pizzeria/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'paperio2-polygon-area', 'Paper.io 2 — Enclosed Polygon Area & Boundary Risk Lab', 'Planar computational geometry simulation quantifying closed-loop region capture against open-perimeter interception risk.', id, '', 'embed', '/modules/paperio2/index.html', NULL, true
FROM public.game_categories WHERE slug = 'spatial-mechanics'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'push-your-luck-probability', 'Push Your Luck — Cumulative Probability & Stopping-Time Lab', 'Stochastic decision simulation evaluating geometric hazard escalation, marginal expected-value thresholds, and optimal stopping rules.', id, '', 'embed', '/modules/push-your-luck/index.html', NULL, true
FROM public.game_categories WHERE slug = 'number-grid'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'slope-ball-incline', 'Slope Ball — Inclined Plane Acceleration & Reflex Lab', 'Continuous gravitational incline simulation studying exponentially rising tangential speed, lateral corridor steering, and boundary drops.', id, '', 'embed', '/modules/slope-ball/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'stick-archers-ballistics', 'Stick Archers — Ballistic Trajectory & Windage Vectors Lab', '2D projectile physics simulation solving elevation angles, initial tension velocities, and gravitational drop compensation across terrain.', id, '', 'embed', '/modules/stick-archers-battle/index.html', NULL, true
FROM public.game_categories WHERE slug = 'physics-motion'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'superhot-time-dilation', 'SUPERHOT — Velocity-Coupled Time Step & Vector Avoidance Lab', 'Discrete temporal-scaling simulation demonstrating linear time-step coupling where environmental projectile advancement scales with agent velocity.', id, '', 'embed', '/modules/superhot/index.html', NULL, true
FROM public.game_categories WHERE slug = 'tactics-logic'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'tiny-fishing-depth', 'Tiny Fishing — Depth Distribution & Expected-Value Yield Lab', 'Stratified probability simulation examining depth-dependent value distributions, capacity constraints, and incremental gear reinvestment.', id, '', 'embed', '/modules/tiny-fishing/index.html', NULL, true
FROM public.game_categories WHERE slug = 'number-grid'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

INSERT INTO public.games (slug, title, description, category_id, thumbnail_url, play_mode, embed_url, external_url, is_active)
SELECT 'whg-periodic-motion', 'Boundary Precision — Periodic Phase & Path Optimization Lab', 'Deterministic phase-synchronization lab computing safe traversal windows across periodic harmonic oscillators and narrow orthogonal corridors.', id, '', 'embed', '/modules/worlds-hardest-game/index.html', NULL, true
FROM public.game_categories WHERE slug = 'sequence-timing'
ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, play_mode = EXCLUDED.play_mode, embed_url = EXCLUDED.embed_url, external_url = NULL, is_active = true;

UPDATE public.games
SET is_active = false
WHERE slug IN ('papas-hotdoggeria-throughput', 'papas-hot-doggeria', 'gun-mayhem-momentum', 'gun-mayhem', 'impossible-quiz-logic', 'the-impossible-quiz', 'motox3m2-kinematics', 'motox3m-2', 'motox3m2');

-- Clear stale IP/legacy rate-limit entries so everyone gets a clean 25-attempt / 1-hour counter
TRUNCATE TABLE public.access_rate_limits;

INSERT INTO public.app_settings (key, value) VALUES
  ('rate_limit', '{"max_attempts": 25, "window_minutes": 60}'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
