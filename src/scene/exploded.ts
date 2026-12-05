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

// About a city block across: enough street to see each line's run, few enough lines to read.
// Square: long sheets were tried and read worse.
export const BLOCK_HALF_M = 50;
// Between layers, in scene meters: about a third of a layer's height on screen at the view's
// tilt, so each layer mostly clears the one above and reads on its own.
export const LAYER_GAP_M = 40;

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

// Each layer sets off a little after the one above it, so the stack opens from the top down.
const STAGGER = 0.4;
// How far past its place a layer flies before it settles back, as a share of the way there.
const OVERSHOOT = 1.7;

/**
 * How far layer `index` of `count` is toward its place when the explode as a whole is `t` of
 * the way (0 to 1). Staggered and springing past its mark before it settles, so the stack
 * reads as bursting apart rather than sliding.
 */
export const layerProgress = (t: number, index: number, count: number) => {
  const delay = count > 1 ? (STAGGER * index) / (count - 1) : 0;
  const p = Math.min(1, Math.max(0, (t - delay) / (1 - STAGGER)));
  if (p === 0 || p === 1) return p;
  const q = p - 1;
  return 1 + (OVERSHOOT + 1) * q ** 3 + OVERSHOOT * q ** 2;
};
