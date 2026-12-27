import { describe, expect, it } from 'vitest';
import type { PipeRun } from './build';
import { MAX_LANE_FROM_CENTER_M, MIN_PARALLEL, directionOf, laneFinder } from './lanesAcross';
import { midpoint, offsetPolyline, sideOffset, type Vec2 } from './local';

const seeded = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

/** What the finder stands in for: every run checked against the block. */
const byEveryRun = (centerline: Vec2[], runs: PipeRun[]): number[] => {
  const [dx, dy] = directionOf(centerline);
  return runs.flatMap((run) => {
    if (run.path.length < 2) return [];
    const [ex, ey] = directionOf(run.path);
    if (Math.abs(dx * ex + dy * ey) < MIN_PARALLEL) return [];
    const offset = sideOffset(centerline, midpoint(run.path));
    return offset !== null && Math.abs(offset) <= MAX_LANE_FROM_CENTER_M ? [offset] : [];
  });
};

const runOf = (path: Vec2[], index: number): PipeRun => ({
  ref: `permit-${index}`,
  utility: 'gas',
  path,
  depthFt: 3,
  digSpots: 0,
});

describe('laneFinder', () => {
  const random = seeded(11);
  const blockAt = (): Vec2[] => {
    const [x, y] = [random() * 600 - 300, random() * 600 - 300];
    const angle = random() < 0.5 ? 0 : random() * Math.PI;
    const length = 40 + random() * 200;
    const end: Vec2 = [x + Math.cos(angle) * length, y + Math.sin(angle) * length];
    // Some blocks bend, where nearness says nothing about the offset.
    return random() < 0.3
      ? [[x, y], [(x + end[0]) / 2 + random() * 30, (y + end[1]) / 2 + random() * 30], end]
      : [[x, y], end];
  };
  const runs = Array.from({ length: 500 }, (_, i) => {
    const block = blockAt();
    return runOf(random() < 0.02 ? [block[0]!] : offsetPolyline(block, random() * 30 - 15), i);
  });

  it('finds the same lanes, in the same order, as checking every run', () => {
    const finder = laneFinder(runs);
    for (let i = 0; i < 200; i++) {
      const block = random() < 0.5 ? blockAt() : runs[i]!.path;
      expect(finder.across(block)).toEqual(byEveryRun(block, runs));
    }
  });

  it('leaves out the run it is placing and reads moved runs where they moved to', () => {
    const current = [...runs];
    const finder = laneFinder(runs);
    for (let i = 0; i < 200; i++) {
      const block = runs[i]!.path;
      const others = current.filter((_, position) => position !== i);
      expect(finder.across(block, i)).toEqual(byEveryRun(block, others));
      if (block.length < 2) continue;
      // Moved across the street and some way along, as a placing pass might.
      const moved = runOf(offsetPolyline(block, random() * 40 - 20), i);
      current[i] = moved;
      finder.replace(i, moved);
    }
  });
});
