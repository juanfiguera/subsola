import { describe, expect, it } from 'vitest';
import type { PipeRun } from './build';
import {
  ADDRESS_NEAR_M,
  blockAround,
  BLOCK_FOCUS_HALF_M,
  BLOCK_HALF_MAX_M,
  blockPlace,
  blockCorners,
  inBlock,
  layerOrder,
  layerProgress,
  layerText,
  nearestOnPaths,
  sceneFade,
} from './exploded';

const run = (utility: PipeRun['utility'], depthFt: number, measured?: number) =>
  ({
    ref: `${utility}-${depthFt}`,
    utility,
    path: [],
    depthFt,
    digSpots: 0,
    ...(measured !== undefined ? { surveyed: { depthFt: measured } } : {}),
  }) as PipeRun;

describe('inBlock', () => {
  it('turns the square with the street grid', () => {
    const square = { center: [0, 0] as [number, number], halfAcross: 10, halfUp: 10, bearing: 0 };
    const turned = { ...square, bearing: 45 };
    // 12 m out on the diagonal: inside the square's corner, past the turned one's edge.
    expect(inBlock(square, [8.5, 8.5])).toBe(true);
    expect(inBlock(turned, [8.5, 8.5])).toBe(false);
    // 13 m north: past the square's edge, inside the turned one's corner.
    expect(inBlock(square, [0, 13])).toBe(false);
    expect(inBlock(turned, [0, 13])).toBe(true);
  });

  it('runs long across the grid and short up it', () => {
    const block = { center: [0, 0] as [number, number], halfAcross: 20, halfUp: 5, bearing: 0 };
    expect(inBlock(block, [18, 0])).toBe(true);
    expect(inBlock(block, [0, 8])).toBe(false);
  });

  it('has its corners on its edge', () => {
    const block = { center: [5, 5] as [number, number], halfAcross: 20, halfUp: 10, bearing: 20 };
    for (const corner of blockCorners(block))
      expect(inBlock({ ...block, halfAcross: 20.001, halfUp: 10.001 }, corner)).toBe(true);
  });
});

describe('layerOrder', () => {
  it('stacks the shallowest utility on top, crews order for ties', () => {
    expect(
      layerOrder([
        run('sewer', 8),
        run('water', 4),
        run('sewer', 5),
        run('gas', 4),
        run('telecom', 4),
      ]),
    ).toEqual(['telecom', 'gas', 'water', 'sewer']);
  });
});

describe('layerText', () => {
  it('gives the published depths of the layer, all marked as estimates, recorded ones too', () => {
    expect(layerText('sewer', [run('sewer', 9, 9), run('sewer', 16.4, 16.4)])).toBe(
      'Sewer, est. 9 ft to 16 ft 6 in',
    );
    expect(layerText('sewer', [run('sewer', 9, 9), run('sewer', 5)])).toMatch(/^Sewer, est\. /);
    expect(layerText('electric', [run('electric', 3)])).toBe('Electric, depth unknown');
  });
});

describe('the explode', () => {
  const path = (curve: (t: number) => number) =>
    Array.from({ length: 21 }, (_, step) => curve(step / 20));

  it('starts and ends in place, never past it', () => {
    for (const curve of [layerProgress, sceneFade]) {
      expect(curve(0)).toBe(0);
      expect(curve(1)).toBe(1);
      const steps = path(curve);
      steps.slice(1).forEach((value, i) => expect(value).toBeGreaterThanOrEqual(steps[i]!));
    }
  });

  it('fades the city before the layers spread', () => {
    expect(layerProgress(0.15)).toBe(0);
    expect(sceneFade(0.35)).toBe(1);
    expect(layerProgress(0.35)).toBeLessThan(0.1);
  });
});

describe('blockAround', () => {
  const block = { center: [0, 0] as [number, number], halfAcross: 20, halfUp: 20, bearing: 30 };

  it('leaves a block that already holds the point', () => {
    expect(blockAround(block, [5, 5], 4)).toEqual(block);
  });

  it('slides the least that brings a nearby point inside', () => {
    const moved = blockAround(block, [30, 0], 4);
    expect(inBlock(moved, [30, 0])).toBe(true);
    expect(inBlock({ ...moved, halfAcross: 16, halfUp: 16 }, [30, 0])).toBe(true);
    expect(Math.hypot(...moved.center)).toBeLessThan(15);
  });

  it('stays put for a point far off', () => {
    expect(blockAround(block, [200, 0], 4)).toEqual(block);
  });
});

describe('blockPlace', () => {
  // Two streets running east, 80 m apart, with lots between them.
  const streets: [number, number][][] = [
    [
      [-200, 0],
      [200, 0],
    ],
    [
      [-200, 80],
      [200, 80],
    ],
  ];

  it('finds the nearest point on a line', () => {
    expect(nearestOnPaths(streets, [10, 30])).toEqual([10, 0]);
    expect(nearestOnPaths([], [10, 30])).toBeNull();
  });

  it('centers on the street nearest the view, wide enough to hold a nearby address', () => {
    const { center, leastHalf } = blockPlace([0, 40], [20, 30], streets);
    // The street at y = 80 is 40 m off; the one at y = 0, 40 m too, wins the tie by coming first.
    expect(center[0]).toBeCloseTo(0);
    expect([0, 80]).toContain(Math.round(center[1]));
    expect(
      inBlock({ center, halfAcross: leastHalf, halfUp: leastHalf, bearing: 30 }, [20, 30]),
    ).toBe(true);
  });

  it('is at least about an avenue block across, so lines show a run', () => {
    const { leastHalf } = blockPlace([10, 5], [10, 8], streets);
    expect(leastHalf).toBe(BLOCK_FOCUS_HALF_M);
  });

  it('keeps the street when the address is deeper in its lot than a block spans', () => {
    const lot: [number, number][][] = [
      [
        [-200, 0],
        [200, 0],
      ],
    ];
    const { center, leastHalf } = blockPlace([0, 100], [0, 120], lot);
    expect(center).toEqual([0, 0]);
    expect(leastHalf).toBe(BLOCK_HALF_MAX_M);
  });

  it('takes the street nearest the view when the address is far', () => {
    expect(blockPlace([0, 30], [ADDRESS_NEAR_M + 10, 30], streets).center).toEqual([0, 0]);
    expect(blockPlace([0, 30], undefined, streets).center).toEqual([0, 0]);
  });

  it('keeps the view when there are no streets', () => {
    expect(blockPlace([5, 5], undefined, []).center).toEqual([5, 5]);
  });
});
