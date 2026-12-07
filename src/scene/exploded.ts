import { depthStandards, drawnDepthFt, formatFeet } from '../depth';
import { UTILITY_STYLES, type UtilityKind } from '../utilities';
import type { PipeRun } from './build';
import type { Vec2 } from './local';
import { clipToSection, type Section } from './section';

/**
 * The exploded view: the lines under one block lifted apart, each utility on its own layer, so
 * lines that share a few feet of street can be told apart. Only the drawing moves; labels keep
 * the published depths. A diagram, so the layers are evenly spaced, not to scale. Lifting the
 * whole map was tried: every layer then covers the screen and the lines tangle, so it's a block.
 */

/** A rectangle of street, turned to the street grid. */
export interface Block {
  center: Vec2;
  /** Half its size across the grid and up it, in meters. */
  halfAcross: number;
  halfUp: number;
  /** Degrees clockwise from north, as `gridBearing` gives it. */
  bearing: number;
}

// The block is the street the 3D view was showing, so the exploded view keeps about its zoom
// and detail; a fixed city block made it zoom far out from a close look. At most a city block
// across, few enough lines to read; at least enough street to see each line's run. Square:
// long sheets were tried and read worse.
export const BLOCK_HALF_MAX_M = 50;
export const BLOCK_HALF_MIN_M = 15;
// Between layers, as a share of the block's half width: tight, so the stack stays short and the
// block can be wide at about the 3D view's zoom. Wider gaps made a tall tower of a small patch.
const LAYER_GAP_PER_HALF = 0.5;

/** Between layers, in scene meters. Scales with the block, so the stack keeps its shape. */
export const layerGap = (block: Block) => block.halfAcross * LAYER_GAP_PER_HALF;
// Degrees off the street grid the view turns. Seen square on, a line's place across the street
// reads as a difference in depth, so the exploded view, and the first view of a street to
// match it, look in from a corner.
export const CORNER_TURN = 35;

// Shallow to deep, as crews usually find them, for utilities at the same depth (depthLayers.ts).
const ORDER: UtilityKind[] = ['telecom', 'electric', 'gas', 'capital', 'steam', 'water', 'sewer'];

const axes = (bearing: number) => {
  const radians = (bearing * Math.PI) / 180;
  // Up the grid, then across it to the right.
  const up: Vec2 = [Math.sin(radians), Math.cos(radians)];
  const across: Vec2 = [Math.cos(radians), -Math.sin(radians)];
  return { up, across };
};

export const inBlock = ({ center, halfAcross, halfUp, bearing }: Block, [x, y]: Vec2) => {
  const { up, across } = axes(bearing);
  const [dx, dy] = [x - center[0], y - center[1]];
  return (
    Math.abs(dx * across[0] + dy * across[1]) <= halfAcross &&
    Math.abs(dx * up[0] + dy * up[1]) <= halfUp
  );
};

/**
 * The block slid the least that puts `point` inside it, `margin` meters in from its edges, or
 * the block as it is when the point lies further than its own size away.
 */
export const blockAround = (block: Block, point: Vec2, margin: number): Block => {
  const { up, across } = axes(block.bearing);
  const [dx, dy] = [point[0] - block.center[0], point[1] - block.center[1]];
  const [a, u] = [dx * across[0] + dy * across[1], dx * up[0] + dy * up[1]];
  if (Math.abs(a) > block.halfAcross * 2 || Math.abs(u) > block.halfUp * 2) return block;
  const past = (offset: number, half: number) =>
    Math.sign(offset) * Math.max(0, Math.abs(offset) - Math.max(0, half - margin));
  const [slideA, slideU] = [past(a, block.halfAcross), past(u, block.halfUp)];
  return {
    ...block,
    center: [
      block.center[0] + slideA * across[0] + slideU * up[0],
      block.center[1] + slideA * across[1] + slideU * up[1],
    ],
  };
};

/** The nearest point to `point` on any of `paths`, or null when there are none. */
export const nearestOnPaths = (paths: Vec2[][], [x, y]: Vec2): Vec2 | null => {
  let best: { at: Vec2; distance: number } | null = null;
  for (const path of paths)
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1]!, path[i]!];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const length2 = dx * dx + dy * dy;
      const t = length2
        ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / length2))
        : 0;
      const at: Vec2 = [a[0] + dx * t, a[1] + dy * t];
      const distance = Math.hypot(x - at[0], y - at[1]);
      if (!best || distance < best.distance) best = { at, distance };
    }
  return best?.at ?? null;
};

// An address this near the view's center is what the view is about, so the block takes it in.
export const ADDRESS_NEAR_M = 150;
// A street's lines run within about this far of the nearest one, an avenue's roadbed and a bit.
const STREET_REACH_M = 15;

/**
 * Where the exploded block centers, and the least half size that holds what it's for: halfway
 * between the address and the nearest line in front of it, big enough for both, so the top layer
 * holds the address and the layers under it that street's whole run; with no address near, on
 * the line nearest the view's center. Centered on the view itself, a block on the middle of a
 * lot caught one street of the two around it, or none, and often missed the address. `lines` are
 * the drawn pipe runs, not street centerlines: the nearest centerline was sometimes a walkway
 * through a campus with nothing under it, and the block came up empty. An address deeper in its
 * lot than one block can span keeps the street, and its tag fades off the block.
 */
export const blockPlace = (
  view: Vec2,
  address: Vec2 | undefined,
  lines: Vec2[][],
): { center: Vec2; leastHalf: number } => {
  const near = address && Math.hypot(address[0] - view[0], address[1] - view[1]) <= ADDRESS_NEAR_M;
  if (near) {
    const line = nearestOnPaths(lines, address);
    if (!line) return { center: address, leastHalf: BLOCK_HALF_MIN_M };
    const apart = Math.hypot(address[0] - line[0], address[1] - line[1]);
    const toward = Math.min(apart / 2, BLOCK_HALF_MAX_M - STREET_REACH_M) / (apart || 1);
    return {
      center: [
        line[0] + (address[0] - line[0]) * toward,
        line[1] + (address[1] - line[1]) * toward,
      ],
      leastHalf: Math.min(BLOCK_HALF_MAX_M, Math.max(BLOCK_HALF_MIN_M, apart / 2 + STREET_REACH_M)),
    };
  }
  return { center: nearestOnPaths(lines, view) ?? view, leastHalf: BLOCK_HALF_MIN_M };
};

/** The block's corners, going around. */
export const blockCorners = ({ center, halfAcross, halfUp, bearing }: Block): Vec2[] => {
  const { up, across } = axes(bearing);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, u]) => [
    center[0] + a! * across[0] * halfAcross + u! * up[0] * halfUp,
    center[1] + a! * across[1] * halfAcross + u! * up[1] * halfUp,
  ]);
};

/** The utilities in the block, shallowest first: the order their layers stack in. */
export const layerOrder = (runs: Pick<PipeRun, 'utility' | 'depthFt'>[]): UtilityKind[] => {
  const shallowest = new Map<UtilityKind, number>();
  for (const run of runs)
    shallowest.set(run.utility, Math.min(shallowest.get(run.utility) ?? Infinity, run.depthFt));
  return [...shallowest.keys()].sort(
    (a, b) => shallowest.get(a)! - shallowest.get(b)! || ORDER.indexOf(a) - ORDER.indexOf(b),
  );
};

/** What a layer's tag says: the utility and the published depths of its lines in the block. */
export const layerText = (utility: UtilityKind, runs: PipeRun[]) => {
  const standard = depthStandards()[utility];
  const depths = runs
    .filter((run) => run.utility === utility)
    .map((run) => {
      const measured = run.surveyed?.depthFt;
      if (measured != null) return { feet: Math.round(measured * 2) / 2, estimated: false };
      if (!standard || standard.basis === 'unknown') return null;
      return { feet: drawnDepthFt(standard), estimated: true };
    })
    .filter((depth) => depth !== null);
  const name = UTILITY_STYLES[utility].label;
  if (!depths.length) return `${name}, depth unknown`;
  const est = depths.some((depth) => depth.estimated) ? 'est. ' : '';
  const feet = depths.map((depth) => depth.feet);
  const [low, high] = [Math.min(...feet), Math.max(...feet)];
  return low === high
    ? `${name}, ${est}${formatFeet(low)}`
    : `${name}, ${est}${formatFeet(low)} to ${formatFeet(high)}`;
};

/** The block's square as two slices across each other, for `clipToSection`. */
const slicesOf = ({ center, halfAcross, halfUp, bearing }: Block): Section[] => {
  const { up, across } = axes(bearing);
  return [
    { center, depth: across, halfWidth: halfAcross },
    { center, depth: up, halfWidth: halfUp },
  ];
};

/** A polygon ring cut to the block; empty when none of it is inside. */
export const clipRingToBlock = (ring: Vec2[], block: Block): Vec2[] =>
  slicesOf(block).reduce(
    (points, slice) => (points.length ? clipToSection(points, slice) : points),
    ring,
  );

/** A line cut to the block, as the pieces of it inside (a curb can leave and come back). */
export const clipPathToBlock = (path: Vec2[], block: Block): Vec2[][] => {
  const { up, across } = axes(block.bearing);
  const local = ([x, y]: Vec2): Vec2 => {
    const [dx, dy] = [x - block.center[0], y - block.center[1]];
    return [dx * across[0] + dy * across[1], dx * up[0] + dy * up[1]];
  };
  const pieces: Vec2[][] = [];
  let current: Vec2[] = [];
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1]!, path[i]!];
    const [la, lb] = [local(a), local(b)];
    // Liang–Barsky: the part of a to b inside the rectangle, as t0..t1.
    let [t0, t1] = [0, 1];
    const d: Vec2 = [lb[0] - la[0], lb[1] - la[1]];
    for (const [p, q] of [
      [-d[0], la[0] + block.halfAcross],
      [d[0], block.halfAcross - la[0]],
      [-d[1], la[1] + block.halfUp],
      [d[1], block.halfUp - la[1]],
    ] as [number, number][]) {
      if (p === 0) {
        if (q < 0) t0 = 2;
        continue;
      }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
    if (t0 > t1) {
      if (current.length > 1) pieces.push(current);
      current = [];
      continue;
    }
    const at = (t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (!current.length || t0 > 0) {
      if (current.length > 1) pieces.push(current);
      current = [at(t0)];
    }
    current.push(at(t1));
    if (t1 < 1) {
      pieces.push(current);
      current = [];
    }
  }
  if (current.length > 1) pieces.push(current);
  return pieces;
};

// Opening, the city fades out and the block's panes fade in first, then the layers spread, so
// the stack bursts out of a quiet street. The overlap keeps it from reading as two steps.
// Closing runs the same path backwards: the layers draw together, then the city comes back.
// Springing the layers out at once was tried: on a phone they landed in a frame or two, before
// the city had faded, and the panes arrived last, so it read backwards.
const FADE_END = 0.35;
export const LIFT_START = 0.2;

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const easeInOut = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);

/** How far the city has faded out and the block's panes in, for the explode at `t` (0 to 1). */
export const sceneFade = (t: number) => easeInOut(clamp01(t / FADE_END));

/** How far the layers are toward their places, for the explode at `t` (0 to 1). */
export const layerProgress = (t: number) => easeInOut(clamp01((t - LIFT_START) / (1 - LIFT_START)));
