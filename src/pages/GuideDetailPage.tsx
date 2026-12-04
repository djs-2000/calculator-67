import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Loader2, Maximize2, Minimize2 } from 'lucide-react';
import {
  fetchProtectedCatalog,
  clearStoredAccessSession,
  signOutAccessSession,
} from '../lib/api';
import { supabase } from '../lib/supabase';
import { type GuideCategory, type GuideItem } from '../guides/types';
import { mergeDefaultEmbeddedModules } from '../guides/defaultEmbeddedModules';
import { GuidesAccessGate } from '../guides/GuidesAccessGate';
import { GridPathCanvas } from '../guides/interactive/GridPathCanvas';
import { MatrixMergeBoard } from '../guides/interactive/MatrixMergeBoard';
import { ReflectionCanvas } from '../guides/interactive/ReflectionCanvas';
import { DeductionGrid } from '../guides/interactive/DeductionGrid';

interface GuideDetailPageProps {
  slug: string;
  backendConfigured: boolean;
  onNavigate: (to: string) => void;
  onAuthChange?: (authorized: boolean) => void;
}

interface AcademicSupplement {
  courseAlignment: string;
  objectives: string[];
  formulas: Array<{ label: string; expression: string; note: string }>;
  methodology: string;
  questions: string[];
}

function getAcademicSupplement(slug: string): AcademicSupplement {
  if (slug === 'polytrack-kinematics') {
    return {
      courseAlignment:
        'AP Physics 1 (Circular Motion & Energy) · Multivariable Calculus (Parametric Splines)',
      objectives: [
        'Analyze how centripetal acceleration (a_c = v² / r) constrains maximum tangential speed along variable-radius curves.',
        'Observe banked-surface normal-force components and static friction thresholds during rapid directional transitions.',
        'Evaluate optimal geometric trajectory paths (minimum curvature pathing) to minimize elapsed phase time.',
      ],
      formulas: [
        {
          label: 'Centripetal Force Requirement',
          expression: 'F_c = (m · v²) / r',
          note: 'Smaller curve radii require proportionally lower entry velocity to maintain lateral traction.',
        },
        {
          label: 'Ideal Banked Curve Angle',
          expression: 'tan(θ) = v² / (r · g)',
          note: 'Eliminates lateral friction dependency at the critical equilibrium speed v = √(r · g · tan θ).',
        },
        {
          label: 'Parametric Curvature',
          expression: 'κ(t) = |r′(t) × r″(t)| / |r′(t)|³',
          note: 'Measures instantaneous turning intensity along piecewise cubic track segments.',
        },
      ],
      methodology:
        'During this laboratory simulation, inspect each elevated loop, crest, and hairpin segment as a piecewise-smooth parametric curve r(t). Notice how late-apex braking reduces kinetic energy prior to high-curvature transitions, allowing sustained acceleration out of the tangent point while conserving angular stability.',
      questions: [
        'Explain why widening the effective radius of turn entry reduces peak lateral acceleration even when forward velocity increases.',
        'Identify where gravitational potential energy (mgh) converts into translational kinetic energy (½mv²) across vertical track drops.',
        'Compare two distinct path trajectories through a 180-degree curve and record which yields a superior elapsed benchmark.',
      ],
    };
  }

  if (slug === 'retrobowl-kinematics') {
    return {
      courseAlignment:
        'Algebra II (Quadratic Modeling) · AP Physics 1 (2D Kinematics) · AP Statistics (Expected Value)',
      objectives: [
        'Model two-dimensional parabolic trajectories under uniform vertical gravitational acceleration and variable horizontal release velocities.',
        'Calculate real-time linear intercept points between a moving receiver vector and a projectile flight path.',
        'Apply expected-value decision theory and clock-interval budgeting across finite four-trial conversion sequences.',
      ],
      formulas: [
        {
          label: 'Vertical Displacement',
          expression: 'y(t) = y₀ + (v₀ · sin θ)t − ½ · g · t²',
          note: 'Determines flight duration and apex height for a parabolic release angle θ.',
        },
        {
          label: 'Horizontal Range',
          expression: 'R = (v₀² · sin 2θ) / g',
          note: 'Relates launch magnitude and angle to downfield spatial reach.',
        },
        {
          label: 'Expected Value Optimization',
          expression: 'E[X] = Σ pᵢ · xᵢ',
          note: 'Balances high-probability short-interval gains against low-probability long-range variance.',
        },
      ],
      methodology:
        'Treat each offensive sequence as a stochastic optimization problem constrained by discrete spatial thresholds (10-unit intervals) and bounded time intervals. Before releasing each pass vector, estimate the receiver’s future displacement x_r(t) = x₀ + v_r·t so projectile arrival coincides with the predicted coordinate.',
      questions: [
        'How does increasing launch elevation change total hang time t_flight and increase vulnerability to lateral defender convergence?',
        'Given two high-percentage 6-unit routes versus one low-probability 25-unit route, compute the break-even probability required for equal expected value.',
        'Describe how discrete interval budgeting influences risk tolerance when remaining clock time drops below 30 seconds.',
      ],
    };
  }

  if (slug === 'drivemad-kinematics') {
    return {
      courseAlignment:
        'AP Physics 1 (Rotational Torque, Center of Mass & Impulse) · Applied Mechanical Engineering',
      objectives: [
        'Analyze rigid-body pitch equilibrium (Στ = I · α) as drive-wheel torque counters gravitational tipping moments across inclined surfaces and vertical steps.',
        'Observe suspension impulse absorption (J = ∫ F dt = Δp) and elastic rebound dynamics upon impact with uneven terrain.',
        'Balance front-axle and rear-axle normal force distribution (N_f + N_r = m · g · cos θ) to maintain static friction traction without exceeding rotational stability thresholds.',
      ],
      formulas: [
        {
          label: 'Rotational Torque & Angular Acceleration',
          expression: 'τ = r × F = I · α',
          note: 'Excessive axle torque on steep climbs rotates the chassis backward around the rear contact point.',
        },
        {
          label: 'Static Traction Limit',
          expression: 'f_s,max = μ_s · N',
          note: 'Maximum horizontal drive force depends on normal reaction force and wheel-surface friction coefficient.',
        },
        {
          label: 'Linear Impulse-Momentum Theorem',
          expression: 'J = ∫ F_net dt = m · Δv',
          note: 'Suspension compression lengthens impact duration Δt to reduce peak structural impulse forces.',
        },
        {
          label: 'Pitch Stability Equilibrium',
          expression: 'Στ_com = (N_f · d_f) − (N_r · d_r) + τ_axle = 0',
          note: 'Modulating forward and reverse acceleration in mid-air shifts angular momentum to align landing angles.',
        },
      ],
      methodology:
        'Approach each obstacle course as a sequential statics and rotational-dynamics experiment. Because rigid bodies conserve angular momentum during airborne intervals, brief counter-torque adjustments before touchdown align both axles with the landing gradient, minimizing rebound impulse and preserving traction across bridges, hinges, and inclined ramps.',
      questions: [
        'Why does rapid throttle application on an upward ramp pitch the front axle upward, and how does counter-braking restore equilibrium?',
        'Use the impulse-momentum relationship (J = F_avg · Δt) to explain how landing flat across both axles lowers structural rebound compared to a single-axle impact.',
        'Identify where normal force N drops toward zero on convex crests and describe how reducing tangential velocity preserves wheel contact.',
      ],
    };
  }

  if (slug === 'geometrydash-kinematics') {
    return {
      courseAlignment:
        'AP Physics 1 (Projectile Kinematics & Periodic Motion) · Precalculus (Harmonic Sequences & Phase Timing)',
      objectives: [
        'Analyze parabolic jump arcs y(t) = v₀t − ½gt² under constant horizontal translation speed v_x.',
        'Map discrete obstacle spacing Δx onto periodic temporal intervals Δt = Δx / v_x synchronized to rhythmic beats.',
        'Compare instantaneous reaction latency bounds and safe initiation windows across varying obstacle geometries.',
      ],
      formulas: [
        {
          label: 'Ballistic Vertical Trajectory',
          expression: 'y(t) = v_{y,0} · t − ½ · g · t²',
          note: 'Fixed vertical impulse v_{y,0} produces deterministic apex height h_max = v_{y,0}² / (2g) and hang time 2v_{y,0} / g.',
        },
        {
          label: 'Horizontal Phase Relation',
          expression: 'Δx = v_x · Δt',
          note: 'Constant forward speed converts spatial obstacle gaps directly into fixed reaction intervals.',
        },
        {
          label: 'Harmonic Tempo Period',
          expression: 'T = 60 / BPM',
          note: 'Obstacle cadences align with integer fractions or multiples of the underlying rhythmic period T.',
        },
      ],
      methodology:
        'Observe each sequence as a deterministic coordinate transformation moving along x(t) = v_x·t. Because horizontal velocity remains piecewise constant within each phase, every vertical impulse traces an identical parabola—allowing initiation thresholds to be calculated from rhythmic beat intervals and leading-edge clearance margins.',
      questions: [
        'Calculate how doubling horizontal phase speed v_x alters the required initiation distance before a fixed-height vertical barrier.',
        'Explain why landing slightly short of a periodic beat shifts subsequent jump phases even though individual parabola durations remain constant.',
        'Contrast continuous acceleration transitions against discrete impulse inputs when navigating elevated step sequences.',
      ],
    };
  }

  const SUPPLEMENT_MAP: Record<string, AcademicSupplement> = {
    '8ball-billiards-physics': {
      courseAlignment: 'AP Physics 1 (Linear Momentum Conservation) · Analytic Geometry (Vector Reflection)',
      objectives: [
        'Apply two-dimensional conservation of momentum (Σp_x, Σp_y) across oblique equal-mass sphere collisions.',
        'Predict post-impact target trajectories using the center-to-center line of impact and orthogonal tangent vectors.',
        'Evaluate kinetic energy dissipation under rolling table friction f_k = μ_k · N.',
      ],
      formulas: [
        { label: '2D Elastic Momentum Conservation', expression: 'm·v₁ = m·v₁′ + m·v₂′', note: 'Orthogonal separation angle approaches 90° for unspun equal-mass elastic impacts.' },
        { label: 'Law of Cushion Reflection', expression: 'θ_i ≈ θ_r', note: 'Banked cushion rebounds invert the normal velocity component while damping tangential spin.' },
      ],
      methodology:
        'Before initiating each cue impulse, trace the ghost-sphere contact tangent orthogonal to the pocket vector. Compare low-speed rolling friction deceleration against high-velocity collision deflection to verify angle separation.',
      questions: [
        'Why do two equal-mass spheres separate at approximately 90 degrees following an unspun oblique elastic collision?',
        'How does increasing cue offset (spin torque) alter the rebound reflection angle off a cushion rail?',
      ],
    },
    'baldis-basics-pathfinding': {
      courseAlignment: 'Discrete Mathematics (Graph Pathfinding) · Operations Research (Resource Allocation)',
      objectives: [
        'Model connected corridor networks as weighted graphs to determine shortest-path objective collection routes.',
        'Balance finite stamina regeneration rates against pursuit-agent velocity intervals.',
        'Maintain situational spatial awareness across branching hallway topologies.',
      ],
      formulas: [
        { label: 'Shortest Path Distance', expression: 'd(u, v) = min Σ w(e_i)', note: 'Minimizes cumulative corridor traversal steps between mandatory nodes.' },
        { label: 'Net Stamina Balance', expression: 'S(t) = S₀ + ∫ (r_rec − r_sprint) dt', note: 'Depleting reserves below threshold restricts maximum escape velocity.' },
      ],
      methodology:
        'Treat the facility map as an undirected planar graph where intersections represent vertices and corridors represent weighted edges. Prioritize closed loops over dead-end branches when conserving stamina.',
      questions: [
        'Which topological graph structure (loop vs. tree branch) minimizes entrapment probability under dynamic pursuit?',
        'How does reserving 25% of maximum stamina improve mean survival interval across multi-objective routes?',
      ],
    },
    'cluster-rush-kinematics': {
      courseAlignment: 'AP Physics 1 (Galilean Relativity & Projectile Motion) · Classical Mechanics',
      objectives: [
        'Analyze projectile transfers across moving reference frames v_rel = v_agent − v_platform.',
        'Track momentum conservation when airborne trajectories bridge accelerating vehicles.',
        'Anticipate multi-body collision cascades altering platform spacing in real time.',
      ],
      formulas: [
        { label: 'Relative Frame Velocity', expression: 'v_world = v_platform + v_jump', note: 'Horizontal momentum inherited at takeoff governs downrange reach.' },
        { label: 'Time of Flight', expression: 'Δy = v_y,0·t − ½·g·t²', note: 'Vertical jump clearance must match the closing distance between successive moving frames.' },
      ],
      methodology:
        'Observe how platform acceleration continuously shifts target coordinates during airborne intervals. Initiate lateral vector adjustments early in the parabolic arc while relative sightlines remain unobstructed.',
      questions: [
        'How does leaping from an accelerating carrier change horizontal displacement relative to a stationary ground observer?',
        'Why do rear-vehicle collisions trigger forward momentum surges down the column?',
      ],
    },
    'cookie-clicker-exponential': {
      courseAlignment: 'Precalculus (Exponential Functions) · AP Macroeconomics (Marginal Return & Opportunity Cost)',
      objectives: [
        'Model geometric cost progression C(n) = C₀ · r^n versus linear unit output rates.',
        'Compute payback period τ = Cost / ΔRate to rank competing capital upgrades objectively.',
        'Observe asymptotic growth curves under multiplicative production modifiers.',
      ],
      formulas: [
        { label: 'Geometric Asset Cost', expression: 'C(n) = C₀ · 1.15^n', note: 'Each successive asset scales exponentially while base output remains linear.' },
        { label: 'Marginal Efficiency Metric', expression: 'ROI = Δ(Output/sec) / Cost', note: 'Maximizing ROI per unit invested accelerates compound growth.' },
      ],
      methodology:
        'Log marginal cost-per-unit-rate before acquiring each tier. Compare short-term linear manual increments against automated compound multipliers to observe crossover points.',
      questions: [
        'At what unit count does a low-tier asset with a 2× efficiency upgrade outperform an un-upgraded high-tier asset?',
        'Why does saving indefinitely before purchasing high-cost tiers slow cumulative output compared to continuous reinvestment?',
      ],
    },
    'doodle-jump-parabola': {
      courseAlignment: 'AP Physics 1 (1D Kinematics) · Algebra II (Quadratic Functions)',
      objectives: [
        'Measure constant gravitational deceleration g across symmetric upward and downward vertical arcs.',
        'Verify periodic boundary wraparound continuity across horizontal domain limits [0, W].',
        'Distinguish standard elastic rebound impulses from amplified spring impulse multipliers.',
      ],
      formulas: [
        { label: 'Parabolic Apex Height', expression: 'h_max = v_0² / (2 · g)', note: 'Maximum vertical reach scales quadratically with initial rebound speed.' },
        { label: 'Periodic Horizontal Wrap', expression: 'x_next = (x + Δx) mod W', note: 'Allows shortest-distance lateral intercepts across screen boundaries.' },
      ],
      methodology:
        'Focus on vertical apex velocity v_y = 0 to identify the optimal landing alignment interval before downward acceleration builds. Use modular boundary wraparound whenever direct horizontal spans exceed half the frame width.',
      questions: [
        'If an elastic booster doubles upward velocity v₀, by what factor does maximum apex height increase?',
        'When is wrapping across the boundary mathematically shorter than traversing across the interior?',
      ],
    },
    'flappy-bird-gravity': {
      courseAlignment: 'AP Physics 1 (Kinematics Under Constant Acceleration) · Control Theory',
      objectives: [
        'Analyze piecewise-parabolic vertical flight paths formed by discrete upward velocity resets.',
        'Estimate vertical clearance margins relative to uniform aperture height H_gap.',
        'Calibrate pulse frequency f = Δn / Δt to maintain horizontal equilibrium altitude.',
      ],
      formulas: [
        { label: 'Piecewise Trajectory', expression: 'y(t) = y_k + v_impulse·(t − t_k) − ½·g·(t − t_k)²', note: 'Each input resets vertical velocity instantaneously to v_impulse.' },
        { label: 'Aperture Tolerance', expression: 'y_bottom < y(t_barrier) < y_top', note: 'Requires entry phase alignment prior to the vertical barrier threshold.' },
      ],
      methodology:
        'Avoid initiating upward velocity resets above the midpoint of upcoming apertures; instead trigger pulses near the lower third so downward acceleration shapes a predictable glide into the next corridor.',
      questions: [
        'Why does triggering two rapid upward impulses back-to-back increase variance in vertical altitude?',
        'How does constant horizontal velocity convert aperture spacing into a fixed beat interval?',
      ],
    },
    'google-snake-grid': {
      courseAlignment: 'Discrete Mathematics (Graph Theory & Hamiltonian Cycles) · Algorithms',
      objectives: [
        'Plan self-avoiding lattice paths on an M × N grid under strictly growing tail constraints.',
        'Partition interior space to avoid creating disconnected parity regions or closed dead-end pockets.',
        'Balance greedy shortest-path collection against cycle-preserving safe heuristics.',
      ],
      formulas: [
        { label: 'Manhattan Grid Distance', expression: 'd_M = |x₂ − x₁| + |y₂ − y₁|', note: 'Minimum discrete steps between current coordinate and target node.' },
        { label: 'Grid Occupancy Ratio', expression: 'ρ = L / (M · N)', note: 'High occupancy values require parity-preserving Hamiltonian traversal.' },
      ],
      methodology:
        'As occupied length L exceeds 40% of total grid cells, prioritize sweeping outer perimeters in alternating parity lanes rather than bisecting open interior regions.',
      questions: [
        'How can bisecting an empty board trap the path later even when both halves look spacious?',
        'Why is a full Hamiltonian cycle guaranteed only when at least one grid dimension is even?',
      ],
    },
    'google-solitaire-combinatorics': {
      courseAlignment: 'Combinatorics · Probability Theory · State-Space Search',
      objectives: [
        'Maximize information gain by uncovering hidden state stacks early in the decision tree.',
        'Maintain alternating-parity descending sequences without prematurely locking foundation dependencies.',
        'Evaluate branching factor trade-offs between greedy foundation moves and tableau flexibility.',
      ],
      formulas: [
        { label: 'Information Gain Priority', expression: 'P(unblock) > Immediate Score', note: 'Revealing face-down nodes expands total reachable permutations.' },
        { label: 'Tableau Invariant', expression: 'rank(child) = rank(parent) − 1, parity(child) ≠ parity(parent)', note: 'Preserves reversible transfer options between columns.' },
      ],
      methodology:
        'Prioritize column transitions that expose concealed tableau elements before advancing mid-rank values to foundations, ensuring complementary alternating paths remain open.',
      questions: [
        'Why can advancing an early middle-rank element to a foundation block lower-rank transfers across the tableau?',
        'Which column should be cleared first when multiple valid single-step reveals exist?',
      ],
    },
    'minecraft-voxel-space': {
      courseAlignment: 'Spatial Geometry (3D Cartesian Lattices) · Computer Graphics (Raycasting & Voxels)',
      objectives: [
        'Navigate discrete integer coordinate spaces (x, y, z) ∈ ℤ³ using relative directional vectors.',
        'Apply surface-normal intersection logic for structural placement and excavation.',
        'Evaluate structural symmetry, volume ratios V = l·w·h, and resource conservation.',
      ],
      formulas: [
        { label: 'Discrete Voxel Metric', expression: 'd₁ = |Δx| + |Δy| + |Δz|', note: 'Counts minimum orthogonal block steps between two spatial coordinates.' },
        { label: 'Surface-to-Volume Ratio', expression: 'S / V = (2lw + 2lh + 2wh) / (lwh)', note: 'Determines perimeter material cost for enclosing volumetric structures.' },
      ],
      methodology:
        'Map each constructed structure onto orthogonal (x, y, z) axes before placing elements, verifying elevation alignment and minimal perimeter resource expenditure.',
      questions: [
        'How does doubling all linear dimensions of a cubic enclosure scale required perimeter units versus enclosed volume?',
        'Explain how unit normal vectors determine which face of a targeted voxel receives an adjacent placement.',
      ],
    },
    'motox3m-kinematics': {
      courseAlignment: 'AP Physics 1 (Rotational Kinematics & Work-Energy Theorem)',
      objectives: [
        'Analyze potential-to-kinetic energy conversion mgh = ½mv² + ½Iω² across steep descents.',
        'Control mid-air angular momentum so chassis angle θ aligns smoothly with landing inclines.',
        'Maintain minimum critical speed v_min = √(g·r) around inverted circular loops.',
      ],
      formulas: [
        { label: 'Loop Minimum Speed', expression: 'v_top ≥ √(g · r)', note: 'Ensures centripetal acceleration meets gravitational pull at the loop apex.' },
        { label: 'Rotational Alignment', expression: 'θ(t) = θ₀ + ω₀·t + ½·α·t²', note: 'Mid-air torque shifts orientation prior to ramp impact.' },
      ],
      methodology:
        'Approach loops with maximum entrance kinetic energy and apply controlled angular rotation during airborne jumps so both wheels touch down parallel to the receiving slope.',
      questions: [
        'Why does landing on the rear wheel perpendicular to a slope dissipate forward kinetic energy?',
        'Calculate the minimum vertical entry height needed to traverse a frictionless loop of radius r.',
      ],
    },
    'motox3m-pool-fluid': {
      courseAlignment: 'AP Physics 1 & 2 (Buoyancy, Fluid Drag & Kinematics)',
      objectives: [
        'Compare quadratic hydrodynamic drag F_d = ½ρv²C_dA against dry-surface rolling resistance.',
        'Predict buoyant recovery depth and upward restoring force F_b = ρVg upon water entry.',
        'Optimize entry angle θ_entry to skip or transition cleanly out of fluid basins.',
      ],
      formulas: [
        { label: 'Fluid Drag Force', expression: 'F_d = ½ · ρ · v² · C_d · A', note: 'Submerged velocity decays rapidly due to high fluid density ρ.' },
        { label: 'Buoyant Upthrust', expression: 'F_b = ρ_fluid · V_sub · g', note: 'Restores chassis toward the free surface following steep plunges.' },
      ],
      methodology:
        'Keep entry angles shallow when contacting fluid surfaces to minimize vertical submersion depth and retain horizontal exit velocity toward ascending ramps.',
      questions: [
        'Why does quadratic drag penalize high-speed vertical plunges more severely than shallow skim entries?',
        'How does upward buoyancy affect pitch angle equilibrium when exiting a submerged basin?',
      ],
    },
    'motox3m-spooky-torque': {
      courseAlignment: 'AP Physics 1 (Rotational Dynamics & Periodic Collisions)',
      objectives: [
        'Time horizontal surges relative to swinging pendulum and rotating gear phases.',
        'Maintain rotational stability over discontinuous oscillating platforms.',
        'Balance aggressive angular rotation bonuses against safe two-wheel touchdown tolerances.',
      ],
      formulas: [
        { label: 'Pendulum Period', expression: 'T ≈ 2π · √(L / g)', note: 'Oscillating hazards exhibit deterministic phase windows.' },
        { label: 'Normal Force on Crest', expression: 'N = m·g·cos θ − m·v²/r', note: 'Zeroes out at high speed over sharp convex arcs.' },
      ],
      methodology:
        'Observe one complete oscillation cycle of moving hazards before committing full throttle, aligning takeoff velocity with the opening window.',
      questions: [
        'How does speed over a convex crest determine whether tires maintain static friction contact?',
        'Why can completing an extra half-rotation mid-air lower landing impact impulse if aligned to a down-slope?',
      ],
    },
    'motox3m-winter-friction': {
      courseAlignment: 'AP Physics 1 (Kinetic Friction Coefficients & Stopping Distance)',
      objectives: [
        'Analyze extended braking distances s = v² / (2μ_k·g) on low-friction icy planes.',
        'Prevent over-rotation when drive torque exceeds reduced surface static traction.',
        'Exploit low kinetic friction along long declines to traverse wide airborne gaps.',
      ],
      formulas: [
        { label: 'Friction-Limited Stopping Distance', expression: 'd_stop = v² / (2 · μ · g)', note: 'Halving friction coefficient μ doubles required braking distance.' },
        { label: 'Traction Envelope', expression: 'F_drive ≤ μ_s · N', note: 'Excess wheel spin lowers effective acceleration on inclined ice.' },
      ],
      methodology:
        'Initiate braking and pitch adjustments earlier than on high-friction surfaces because reduced μ decreases both deceleration force and surface grip.',
      questions: [
        'Why must braking begin twice as early when surface friction μ drops by 50%?',
        'How does low rolling friction benefit climb momentum following a steep descent?',
      ],
    },
    'papas-burgeria-queueing': {
      courseAlignment: 'AP Statistics & Operations Research (Queueing Theory & Scheduling)',
      objectives: [
        'Manage concurrent M/M/k service stages (intake, thermal grill, vertical assembly) under variable arrival rates.',
        'Track parallel thermal cooking progress timers to hit target midpoints without thermal overshoot.',
        'Optimize task-switching order to maximize composite service accuracy and throughput.',
      ],
      formulas: [
        { label: 'System Utilization', expression: 'ρ = λ / (c · μ)', note: 'Queues grow rapidly as arrival rate λ approaches multi-server capacity c·μ.' },
        { label: 'Weighted Accuracy Score', expression: 'A = w₁·A_queue + w₂·A_thermal + w₃·A_stack', note: 'Balanced attention across stages prevents bottleneck penalties.' },
      ],
      methodology:
        'Batch intake orders during idle thermal intervals and stage thermal cycles symmetrically so flipping and extraction events do not collide simultaneously.',
      questions: [
        'How does batching parallel thermal starts reduce total station switching overhead?',
        'What happens to average wait time when utilization ρ exceeds 0.90 across a three-stage pipeline?',
      ],
    },
    'papas-freezeria-scheduling': {
      courseAlignment: 'Industrial Engineering (Pipeline Scheduling & Proportional Ratios)',
      objectives: [
        'Coordinate asynchronous blending cycle durations alongside real-time arrival intake.',
        'Estimate radial nozzle alignment and symmetric ingredient layering proportions.',
        'Prevent pipeline starvation and overflow across four sequential workstations.',
      ],
      formulas: [
        { label: 'Little’s Law', expression: 'L = λ · W', note: 'Average in-progress orders equal arrival rate times mean cycle duration.' },
        { label: 'Proportional Variance Error', expression: 'ε = |r_actual − r_target|', note: 'Precision timing determines final composite blend accuracy.' },
      ],
      methodology:
        'Use Little’s Law to monitor work-in-progress count: start long-duration blending cycles first while handling rapid intake and final topping steps in short bursts.',
      questions: [
        'Why should the longest-duration automated stage be initiated prior to rapid manual steps?',
        'Explain how staging similar target durations together cuts context-switching latency.',
      ],
    },
    'papas-pizzeria-partition': {
      courseAlignment: 'Geometry (Circular Sectors & Symmetry) · Operations Scheduling',
      objectives: [
        'Partition circular domains evenly into congruent angular sectors (2π / k radians).',
        'Schedule parallel oven baking slots with heterogeneous thermal completion targets.',
        'Enforce radial distribution constraints across overlapping subset regions.',
      ],
      formulas: [
        { label: 'Sector Central Angle', expression: 'θ = 360° / n', note: 'Equal radial cuts require uniform angular spacing through the circle center.' },
        { label: 'Quarter-Region Density', expression: 'd_q = N_items / 4', note: 'Balanced quadrant distribution maintains symmetry targets.' },
      ],
      methodology:
        'Distribute elements uniformly by quadrant before slicing along true diameters through the center point to avoid asymmetric area errors.',
      questions: [
        'Why does offsetting a straight cut from the circle center create disproportionate sector areas?',
        'How can staggering oven insertion intervals prevent simultaneous expiration spikes?',
      ],
    },
    'paperio2-polygon-area': {
      courseAlignment: 'Computational Geometry (Planar Polygons) · Risk Optimization',
      objectives: [
        'Understand enclosed polygon area calculation via boundary vertex traversal.',
        'Balance expected marginal area gain ΔA against open-perimeter vulnerability window Δt.',
        'Identify geometric concave pinch points vulnerable to adversarial bisection.',
      ],
      formulas: [
        { label: 'Shoelace Area Formula', expression: 'A = ½ |Σ (x_i·y_{i+1} − x_{i+1}·y_i)|', note: 'Closed loop reconnection converts any perimeter path into interior area.' },
        { label: 'Risk-Adjusted Yield', expression: 'E[ΔA] = ΔA · (1 − P_intercept(L))', note: 'Exposure risk rises with open trail length L.' },
      ],
      methodology:
        'Favor compact convex territory loops near secured boundaries when rival trajectories converge nearby, expanding outward only when perimeter defense sightlines are clear.',
      questions: [
        'Why do long narrow excursions carry disproportionately higher interception probability per unit area gained?',
        'How does smoothing concave corners reduce future defensive perimeter length?',
      ],
    },
    'push-your-luck-probability': {
      courseAlignment: 'AP Statistics (Geometric Probability & Optimal Stopping Theory)',
      objectives: [
        'Calculate exact conditional failure probabilities as safe selections are removed without replacement.',
        'Determine optimal stopping thresholds where expected incremental gain turns negative.',
        'Compare risk-neutral expected value E[X] against variance-sensitive bank timing.',
      ],
      formulas: [
        { label: 'Hypergeometric Hazard', expression: 'P(loss | k safe picked) = h / (N − k)', note: 'Hazard rate escalates hyperbolically as unpicked safe pool N − k shrinks.' },
        { label: 'Stopping Criterion', expression: 'Stop when E[ΔGain] < P(loss) · Banked', note: 'Once staked return outweighs marginal upside, banking maximizes long-run yield.' },
      ],
      methodology:
        'Compute remaining hazard ratio before every draw. Bank accumulated state whenever the expected loss P(loss)·Banked exceeds the incremental gain of one additional selection.',
      questions: [
        'Show why expected marginal gain turns negative after crossing a specific banked threshold.',
        'How does sampling without replacement change risk faster than independent fixed-probability trials?',
      ],
    },
    'slope-ball-incline': {
      courseAlignment: 'AP Physics 1 (Inclined Plane Acceleration) · Exponential Growth Kinematics',
      objectives: [
        'Observe continuously rising tangential velocity v(t) down an unbounded inclined coordinate plane.',
        'Minimize lateral oversteer oscillations across narrow elevated corridors.',
        'Predict parabolic drop arcs across discontinuous platform gaps.',
      ],
      formulas: [
        { label: 'Incline Component', expression: 'a_parallel = g · sin θ', note: 'Gravitational component parallel to the slope continuously accelerates forward speed.' },
        { label: 'Lateral Impulse Window', expression: 'Δt_react ∝ 1 / v(t)', note: 'Available reaction window shrinks inversely with rising speed.' },
      ],
      methodology:
        'Use minimal micro-corrections centered near the axis of straightaways rather than wide corrective sweeps, preventing lateral oscillation build-up at high velocities.',
      questions: [
        'Why do identical lateral steering durations shift horizontal position differently as speed increases?',
        'How does forward momentum carry the sphere cleanly across narrow downward gaps without jumping?',
      ],
    },
    'stick-archers-ballistics': {
      courseAlignment: 'AP Physics 1 (2D Projectile Kinematics & Drag-Free Trajectories)',
      objectives: [
        'Solve elevation angle θ and initial velocity v₀ to intersect stationary or dynamic targets.',
        'Compare complementary launch angles (θ and 90° − θ) yielding equal horizontal range on flat terrain.',
        'Adjust ballistic arcs for elevated and depressed vertical target offsets Δy ≠ 0.',
      ],
      formulas: [
        { label: 'Trajectory Equation', expression: 'y(x) = x·tan θ − (g·x²) / (2·v₀²·cos² θ)', note: 'Defines parabolic altitude at horizontal coordinate x.' },
        { label: 'Symmetric Range Angle', expression: 'R = (v₀² · sin 2θ) / g', note: 'Maximum flat-plane range occurs at θ = 45°.' },
      ],
      methodology:
        'Anchor initial draw tension consistently across shots, then vary only elevation angle θ between successive iterations to perform binary bracketing onto the target coordinate.',
      questions: [
        'When targeting an elevated position (Δy > 0), why must optimal launch angle exceed 45 degrees?',
        'How does binary bracketing converge faster than varying tension and angle simultaneously?',
      ],
    },
    'superhot-time-dilation': {
      courseAlignment: 'Differential Equations (Time-Step Scaling) · Vector Avoidance Geometry',
      objectives: [
        'Analyze coupled dynamical systems where simulation time step Δτ scales directly with agent speed ||v_agent||.',
        'Compute static vector intersections while time progression approaches zero during pauses.',
        'Sequence optimal dodge trajectories through multi-vector projectile fields.',
      ],
      formulas: [
        { label: 'Coupled Temporal Step', expression: 'dτ / dt = ε + k · ||v_agent||', note: 'Halting translation slows environmental projectile integration nearly to zero.' },
        { label: 'Closest Approach Distance', expression: 'd_min = |(p₀ − x) × û_dir|', note: 'Evaluates perpendicular clearance from incoming projectile ray.' },
      ],
      methodology:
        'Pause translational inputs immediately after state updates to inspect all incoming velocity vectors statically, then execute short orthogonal steps to clear multiple rays at once.',
      questions: [
        'Why does moving perpendicular to an incoming ray minimize the required step duration to clear its collision radius?',
        'How does coupled time scaling turn a real-time tactical problem into a piecewise static geometry puzzle?',
      ],
    },
    'tiny-fishing-depth': {
      courseAlignment: 'Probability Distributions · Capital Allocation & Diminishing Marginal Utility',
      objectives: [
        'Sample stratified value distributions across increasing depth layers.',
        'Optimize upgrade allocations between maximum depth z_max, basket capacity C, and passive yield.',
        'Observe diminishing returns versus threshold unlocks at deeper probability strata.',
      ],
      formulas: [
        { label: 'Expected Yield Per Cycle', expression: 'E[Y] = C · E[V | z ≤ z_max]', note: 'Increasing either depth tier or capacity C scales expected return multiplicatively.' },
        { label: 'Capital Payback Horizon', expression: 'N_cycles = Cost / ΔE[Y]', note: 'Quantifies cycles required to recoup any equipment upgrade.' },
      ],
      methodology:
        'Calculate whether expanding line depth z_max (unlocking higher-value strata) or container capacity C (capturing more units per cycle) offers the shorter payback horizon at each tier.',
      questions: [
        'When depth access unlocks high-variance rare targets, why does capacity C become a bottleneck if left at baseline?',
        'Compare linear capacity upgrades against multiplicative strata unlocks in early vs. late progression.',
      ],
    },
    'whg-periodic-motion': {
      courseAlignment: 'Precalculus (Harmonic Oscillations) · Path Synchronization & Phase Timing',
      objectives: [
        'Decompose periodic hazard patrols into phase-locked sinusoidal and piecewise-linear cycles.',
        'Identify safe spatial pockets and minimum-exposure crossing windows between moving obstacles.',
        'Minimize traversal latency across coupled checkpoint segments under zero-collision invariants.',
      ],
      formulas: [
        { label: 'Periodic Position', expression: 'x_i(t) = x₀ + A · sin(ωt + φ_i)', note: 'Phase offset φ_i governs gap opening between adjacent oscillators.' },
        { label: 'Safe Crossing Window', expression: 'Δt_cross ≤ Δt_gap − (d_agent / v_agent)', note: 'Crossing requires steady tangential speed inside the phase gap.' },
      ],
      methodology:
        'Wait inside neutral safe zones to measure the least common period T_lcm of adjacent oscillating obstacles, then traverse smoothly in a single committed sweep without mid-corridor hesitation.',
      questions: [
        'Why does hesitating inside a narrow periodic corridor increase collision probability compared to crossing at constant speed?',
        'How does the phase difference Δφ between two counter-moving obstacles define the maximum crossing window?',
      ],
    },
  };

  if (SUPPLEMENT_MAP[slug]) {
    return SUPPLEMENT_MAP[slug];
  }

  return {
    courseAlignment:
      'Algebra I–II · Discrete Mathematics · Computational Logic & Reasoning',
    objectives: [
      'Formulate invariant state rules before executing sequential transformations.',
      'Evaluate trade-offs between immediate local gains and long-term structural stability.',
      'Compare observed accuracy metrics against recorded baseline benchmarks.',
    ],
    formulas: [
      {
        label: 'State Transition Function',
        expression: 'S_{n+1} = f(S_n, u_n)',
        note: 'Each step deterministically or stochastically updates system configuration based on input u_n.',
      },
      {
        label: 'Relative Benchmark Ratio',
        expression: 'η = Accuracy / Benchmark',
        note: 'Normalizes session efficiency across successive phases.',
      },
    ],
    methodology:
      'Analyze each phase carefully by identifying boundary conditions before initiating input sequences. Record deviations from expected equilibrium states and verify how incremental adjustments propagate across the diagram.',
    questions: [
      'Which structural invariant is easiest to violate during high-speed sequences, and what early heuristic prevents failure?',
      'Summarize how dividing the problem into discrete phases improved your overall accuracy rate.',
    ],
  };
}

export const GuideDetailPage: React.FC<GuideDetailPageProps> = ({
  slug,
  backendConfigured,
  onNavigate,
  onAuthChange,
}) => {
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [moduleItem, setModuleItem] = useState<GuideItem | null>(null);
  const [categoryName, setCategoryName] = useState('General');
  const [diagramRevealed, setDiagramRevealed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cssFullscreen, setCssFullscreen] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active || cssFullscreen);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && cssFullscreen) {
        setCssFullscreen(false);
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [cssFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      setCssFullscreen(false);
      setIsFullscreen(false);
      return;
    }
    if (cssFullscreen) {
      setCssFullscreen(false);
      setIsFullscreen(false);
      return;
    }

    const target = viewportRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (target?.requestFullscreen) {
      try {
        await target.requestFullscreen();
        setIsFullscreen(true);
        return;
      } catch {
        // Fallback for browsers such as iPad Safari that restrict element fullscreen
      }
    } else if (target?.webkitRequestFullscreen) {
      try {
        await target.webkitRequestFullscreen();
        setIsFullscreen(true);
        return;
      } catch {
        // Fallback below
      }
    }

    setCssFullscreen(true);
    setIsFullscreen(true);
  }, [cssFullscreen]);

  const loadModule = useCallback(async () => {
    setChecking(true);
    try {
      const data = await fetchProtectedCatalog();
      if (!Array.isArray(data.guides) || !Array.isArray(data.categories)) {
        throw new Error('Authorization required.');
      }
      const mergedGuides = mergeDefaultEmbeddedModules(data.guides, data.categories);
      const found = mergedGuides.find((g) => g.slug === slug) ?? null;
      const cat = data.categories.find(
        (c: GuideCategory) => c.id === found?.category_id
      );
      setModuleItem(found);
      setCategoryName(cat?.name ?? 'General');
      setAuthorized(true);
      setDiagramRevealed(false);
      onAuthChange?.(true);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        clearStoredAccessSession();
      }
      setModuleItem(null);
      setAuthorized(false);
      onAuthChange?.(false);
    } finally {
      setChecking(false);
    }
  }, [slug, onAuthChange]);

  const handleSignOut = useCallback(async () => {
    await signOutAccessSession();
    if (supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    setModuleItem(null);
    setAuthorized(false);
    onAuthChange?.(false);
    onNavigate('/guides');
  }, [onAuthChange, onNavigate]);

  useEffect(() => {
    loadModule();
  }, [loadModule]);

  if (checking) {
    return (
      <div
        className="min-h-[50vh] flex items-center justify-center text-sm gap-2 bg-white"
        style={{ fontFamily: "Georgia, 'Times New Roman', serif", color: '#333333' }}
      >
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading reading assignment...</span>
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="max-w-[800px] mx-auto px-4 sm:px-6 py-8 bg-white">
        <GuidesAccessGate
          backendConfigured={backendConfigured}
          onAuthorized={loadModule}
        />
      </div>
    );
  }

  if (!moduleItem) {
    return (
      <div
        className="max-w-[800px] mx-auto px-4 sm:px-6 py-12 bg-white"
        style={{ fontFamily: "Georgia, 'Times New Roman', serif", color: '#333333' }}
      >
        <h1 className="text-xl font-normal">Module Not Found</h1>
        <p className="mt-2 text-sm leading-relaxed">
          This module entry may have been removed or archived from the curriculum index.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/guides')}
          className="mt-4 text-sm underline underline-offset-4 bg-transparent p-0 cursor-pointer"
          style={{ color: '#333333' }}
        >
          ← Return to Module Index
        </button>
      </div>
    );
  }

  const supplement = getAcademicSupplement(moduleItem.slug);

  const renderInteractiveModule = () => {
    switch (moduleItem.slug) {
      case 'grid-path':
        return <GridPathCanvas />;
      case 'powers-merge':
        return <MatrixMergeBoard />;
      case 'elastic-reflection':
        return <ReflectionCanvas />;
      case 'adjacency-deduction':
        return <DeductionGrid />;
      default:
        return (
          <p className="text-sm py-8 text-center italic">
            Interactive diagram is not registered for this module identifier.
          </p>
        );
    }
  };

  return (
    <article
      className="max-w-[800px] mx-auto px-6 py-10 bg-white space-y-8"
      style={{
        fontFamily: "Georgia, 'Times New Roman', serif",
        color: '#333333',
        backgroundColor: '#ffffff',
      }}
    >
      <nav className="flex items-center justify-between gap-4 text-sm">
        <button
          type="button"
          onClick={() => onNavigate('/guides')}
          className="underline underline-offset-4 bg-transparent p-0 cursor-pointer"
          style={{ color: '#333333' }}
        >
          ← Return to Module Index
        </button>
        <button
          type="button"
          onClick={handleSignOut}
          className="text-xs underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#555555] hover:text-[#333333]"
        >
          Sign Out
        </button>
      </nav>

      <header className="space-y-2 pb-4 border-b border-[#e0e0e0]">
        <div className="text-xs uppercase tracking-widest text-[#666666]">
          Reading Assignment · {categoryName} ·{' '}
          {moduleItem.mode === 'external'
            ? 'External Reference Module'
            : moduleItem.mode === 'embed'
              ? 'Embedded Simulation Module'
              : 'Interactive Diagram Module'}
        </div>
        <h1 className="text-3xl font-normal leading-tight text-[#333333]">
          The Role of Logic in Computational Thinking
        </h1>
        <p className="text-sm italic text-[#555555]">
          Applied Case Study: {moduleItem.title} — {moduleItem.description}
        </p>
        <p className="text-xs text-[#666666] pt-1">
          Curricular Alignment: {supplement.courseAlignment}
        </p>
      </header>

      <section className="space-y-5 text-[16px] leading-[1.8] text-[#333333]">
        <p>
          Computational thinking is the systematic formulation of problems and their
          solutions so that information-processing agents—whether human analysts or
          automated instruments—can execute them reliably. At the foundation of this
          discipline lies formal logic, which establishes explicit rules for representing
          relationships, verifying internal consistency, and deriving valid conclusions
          from stated premises. Whether a student is balancing an algebraic equation,
          constructing a geometric proof, or tracing an iterative procedure, logical
          structure determines whether a chain of reasoning holds under scrutiny. Without
          a disciplined framework for evaluating truth values, conditional branches, and
          invariant properties, complex systems quickly become unpredictable and
          difficult to verify.
        </p>

        <p>
          A central contribution of logic to computational thinking is the joint practice
          of abstraction and decomposition. Rather than confronting an intricate problem
          all at once, an analyst isolates individual state transitions, identifies
          boundary conditions, and expresses constraints in unambiguous notation.
          Deductive inference allows learners to rule out impossible configurations before
          testing candidate states, conserving both instructional time and cognitive
          effort. Similarly, inductive reasoning supports the recognition of recurring
          patterns across successive phases of an investigation. By separating essential
          structural rules from incidental surface details, logical modeling transforms
          open-ended scenarios into manageable sequences of verifiable steps.
        </p>

        <p>
          Equally important is the role of spatial and relational reasoning within
          algorithmic problem solving. Many quantitative models map abstract dependencies
          onto discrete coordinate grids, adjacency tables, or state matrices. Evaluating
          how a single local adjustment propagates through neighboring elements trains
          learners to anticipate cascading effects and preserve system invariants. In
          physics and applied mathematics, trajectory prediction, conservation principles,
          and discrete optimization rely on this exact interplay between symbolic rules
          and geometric intuition. Careful observation of intermediate metrics enables
          practitioners to refine their strategies systematically rather than relying on
          uninformed trial and error.
        </p>

        <p>
          The accompanying diagram and simulation module below illustrate how formal
          constraints govern dynamic state transitions within a bounded environment. As
          you examine the figure, pay close attention to how each local choice alters
          subsequent possibilities, how benchmark records reflect cumulative efficiency,
          and how adherence to invariant rules prevents invalid configurations. Complete
          this reading passage first, then select the subtle simulation link below to
          observe these principles in an interactive setting. Record your observations
          across each phase and compare your accuracy rate against the established
          benchmark.
        </p>
      </section>

      <section className="pt-4 border-t border-[#e0e0e0] space-y-5 text-[15px] leading-[1.75] text-[#333333]">
        <div className="space-y-2">
          <h2 className="text-lg font-normal text-[#333333]">
            Applied Quantitative Objectives &amp; Governing Equations
          </h2>
          <p className="text-sm text-[#4a4a4a] leading-relaxed">
            {supplement.methodology}
          </p>
          <ul className="list-disc pl-6 space-y-1.5 text-sm text-[#333333]">
            {supplement.objectives.map((obj, idx) => (
              <li key={idx}>{obj}</li>
            ))}
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm uppercase tracking-widest text-[#666666]">
            Reference Formulas for Observation
          </h3>
          <div className="space-y-2.5 pl-4">
            {supplement.formulas.map((f, idx) => (
              <div key={idx} className="text-sm">
                <div className="font-bold text-[#333333]">
                  {f.label}: <span className="font-normal italic">{f.expression}</span>
                </div>
                <div className="text-xs text-[#555555]">{f.note}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pt-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-normal text-[#333333]">
            Figure 1.1: {moduleItem.title}
          </h2>
          <p className="text-sm italic text-[#555555]">
            Interactive computational diagram illustrating state transitions, accuracy rate
            tracking, and phase progression.
          </p>
        </div>

        {!diagramRevealed ? (
          <div className="py-12 px-6 bg-white text-center space-y-4">
            <p className="text-xs uppercase tracking-widest text-[#666666]">
              Read First
            </p>
            <h3 className="text-base font-normal text-[#333333]">
              Prerequisite Reading Verification
            </h3>
            <p className="text-sm text-[#4a4a4a] max-w-md mx-auto leading-relaxed">
              Ensure you have reviewed the reading passage and governing equations above
              before activating the interactive diagram.
            </p>
            <div className="pt-2 flex items-center justify-center gap-6">
              {moduleItem.mode === 'external' && moduleItem.external_url ? (
                <a
                  href={moduleItem.external_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm underline underline-offset-4 text-[#333333]"
                >
                  Launch Simulation ↗
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setDiagramRevealed(true)}
                  className="text-sm underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#333333]"
                >
                  {moduleItem.mode === 'embed' ? 'Launch Simulation →' : 'Begin Exercise →'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-white py-4">
            {moduleItem.mode === 'builtin' && renderInteractiveModule()}

            {moduleItem.mode === 'embed' && moduleItem.embed_url && (
              <div
                ref={viewportRef}
                className={
                  cssFullscreen
                    ? 'fixed inset-0 z-50 bg-white flex flex-col p-3 sm:p-4'
                    : isFullscreen
                      ? 'bg-white flex flex-col w-full h-full p-2'
                      : 'space-y-3 bg-white'
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#555555] pb-2">
                  <span>
                    Phase: Active Observation · Target Metric: Accuracy Rate vs. Benchmark
                  </span>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      className="inline-flex items-center gap-1.5 underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#333333]"
                    >
                      {isFullscreen ? (
                        <>
                          <Minimize2 className="w-3.5 h-3.5" />
                          <span>Exit Fullscreen</span>
                        </>
                      ) : (
                        <>
                          <Maximize2 className="w-3.5 h-3.5" />
                          <span>Fullscreen</span>
                        </>
                      )}
                    </button>
                    {!isFullscreen && (
                      <button
                        type="button"
                        onClick={() => setDiagramRevealed(false)}
                        className="underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#555555]"
                      >
                        Collapse Diagram
                      </button>
                    )}
                  </div>
                </div>
                <div
                  className={
                    isFullscreen || cssFullscreen
                      ? 'flex-1 w-full min-h-0 overflow-hidden bg-white'
                      : 'aspect-[16/10] w-full min-h-[480px] overflow-hidden bg-white'
                  }
                >
                  <iframe
                    src={moduleItem.embed_url}
                    title={moduleItem.title}
                    className="w-full h-full border-0"
                    allow="autoplay; fullscreen; pointer-lock"
                    allowFullScreen
                  />
                </div>
                {!isFullscreen && !cssFullscreen && (
                  <p className="text-xs italic text-[#555555]">
                    Figure 1.1b: Click inside the simulation viewport to focus keyboard or
                    pointer vectors.
                  </p>
                )}
              </div>
            )}

            {moduleItem.mode === 'external' && moduleItem.external_url && (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm text-[#4a4a4a] max-w-md mx-auto leading-relaxed">
                  This module opens an external reference simulation in a separate window.
                </p>
                <a
                  href={moduleItem.external_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm underline underline-offset-4 text-[#333333]"
                >
                  Launch Simulation ↗
                </a>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="pt-6 border-t border-[#e0e0e0] space-y-3 text-sm text-[#333333]">
        <h2 className="text-base font-normal text-[#333333]">
          Post-Simulation Analysis Prompts
        </h2>
        <ol className="list-decimal pl-6 space-y-2 leading-relaxed text-[#4a4a4a]">
          {supplement.questions.map((q, idx) => (
            <li key={idx}>{q}</li>
          ))}
        </ol>
      </section>
    </article>
  );
};
