import { describe, expect, it } from 'vitest';
import type { Vec2 } from './scene/local';
import {
  FAR_CURB_MAX_M,
  crossesCut,
  farCurbOf,
  frontingStreet,
  lookingOf,
  outwardOf,
  rayCrossings,
  streetAcross,
} from './streetAcross';

const EAST: Vec2 = [1, 0];
// A north-south line at x, long enough to cross any cut from the lot line at the origin.
const northSouth = (x: number): Vec2[] => [
  [x, -60],
  [x, 60],
];

describe('lookingOf', () => {
  it('faces north from a lot on the west side of a north-south street', () => {
    // Facing north, west is on the left: the lot.
    expect(lookingOf(EAST)).toBe('north');
  });

  it('faces west from a lot on the south side of an east-west street', () => {
    expect(lookingOf([0, 1])).toBe('west');
  });

  it('faces south from a lot on the east side, and east from the north side', () => {
    expect(lookingOf([-1, 0])).toBe('south');
    expect(lookingOf([0, -1])).toBe('east');
  });

  it('gives the in-between words for a diagonal street', () => {
    // Out to the southwest: the lot is northeast of the street, on the left facing southeast.
    expect(lookingOf([-Math.SQRT1_2, -Math.SQRT1_2])).toBe('southeast');
    expect(lookingOf([Math.SQRT1_2, Math.SQRT1_2])).toBe('northwest');
  });
});

describe('outwardOf', () => {
  it('runs along the service line from the lot to the main', () => {
    expect(outwardOf([0, 0], { a: [0, -11], b: [0, 0] }, [8, 0])).toEqual([0, -1]);
  });

  it('points at the nearest main without a service line', () => {
    expect(outwardOf([0, 0], null, [8, 0])).toEqual([1, 0]);
  });

  it('is null when nothing is far enough from the lot line to give a direction', () => {
    expect(outwardOf([0, 0], { a: [0, 0.1], b: [0, 0] }, [0.2, 0])).toBeNull();
    expect(outwardOf([0, 0], null, null)).toBeNull();
  });
});

describe('crossesCut', () => {
  it('takes a line along the street in front, on either side of the centerline', () => {
    expect(crossesCut([0, 0], EAST, northSouth(6), [6, 0])).toBe(true);
    expect(crossesCut([0, 0], EAST, northSouth(18), [18, 0])).toBe(true);
  });

  it("leaves out a cross street's line, one behind the lot line, and one ending well aside", () => {
    const crossStreet: Vec2[] = [
      [-30, 8],
      [30, 8],
    ];
    expect(crossesCut([0, 0], EAST, crossStreet, [0, 8])).toBe(false);
    expect(crossesCut([0, 0], EAST, northSouth(-6), [-6, 0])).toBe(false);
    const endsAside: Vec2[] = [
      [10, 12],
      [10, 60],
    ];
    expect(crossesCut([0, 0], EAST, endsAside, [10, 12])).toBe(false);
  });

  it('keeps a block run that ends just short of the cut', () => {
    const endsNear: Vec2[] = [
      [10, 2],
      [10, 60],
    ];
    expect(crossesCut([0, 0], EAST, endsNear, [10, 2])).toBe(true);
  });
});

describe('rayCrossings', () => {
  it('measures each crossing out along the ray and skips lines running along it', () => {
    const along: Vec2[] = [
      [0, 1],
      [30, 1],
    ];
    expect(
      rayCrossings([0, 0], EAST, [northSouth(16), northSouth(4), along], 40).map(
        (hit) => hit.alongM,
      ),
    ).toEqual([4, 16]);
    expect(rayCrossings([0, 0], EAST, [northSouth(50)], 40)).toEqual([]);
  });
});

describe('farCurbOf', () => {
  const curbs = [northSouth(4), northSouth(16)];

  it('finds the curb across the street, past the centerline', () => {
    expect(farCurbOf([0, 0], EAST, curbs, 10)).toBeCloseTo(16);
  });

  it("reads past a median island's curbs to the street's far curb", () => {
    const divided = [northSouth(4), northSouth(12), northSouth(14), northSouth(22)];
    expect(farCurbOf([0, 0], EAST, divided, 8)).toBeCloseTo(22);
  });

  it('counts one curb drawn twice once', () => {
    expect(farCurbOf([0, 0], EAST, [...curbs, northSouth(16.2)], 10)).toBeCloseTo(16);
    expect(farCurbOf([0, 0], EAST, [northSouth(4), northSouth(4.3)], null)).toBeNull();
  });

  it('is null without curbs, without a near curb, or past the reach', () => {
    expect(farCurbOf([0, 0], EAST, [], 10)).toBeNull();
    expect(farCurbOf([0, 0], EAST, [northSouth(16)], 10)).toBeNull();
    expect(farCurbOf([0, 0], EAST, [northSouth(FAR_CURB_MAX_M + 5)], null)).toBeNull();
  });

  it('measures square to the curb where the cut crosses the street at a slant', () => {
    const slant: Vec2 = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    expect(farCurbOf([0, 0], slant, curbs, 10 / Math.cos(Math.PI / 6))).toBeCloseTo(16);
  });

  it("is null when the last curb in reach is an island's, crossed in and out", () => {
    const island: Vec2[] = [
      [12, -20],
      [16, -20],
      [16, 20],
      [12, 20],
      [12, -20],
    ];
    // The street's far curb at 50 m is out of reach, so the island's edge would pass for it.
    expect(farCurbOf([0, 0], EAST, [northSouth(4), island, northSouth(50)], 8)).toBeNull();
    // With the far curb in reach, the island is read past.
    expect(farCurbOf([0, 0], EAST, [northSouth(4), island, northSouth(22)], 8)).toBeCloseTo(22);
  });

  it('is null when the centerline is not between the curbs it found', () => {
    expect(farCurbOf([0, 0], EAST, curbs, 30)).toBeNull();
  });

  it('stops at half a roadway past the centerline, short of the next street', () => {
    // The next street's near curb 36 m out is past 10 + 20.
    expect(farCurbOf([0, 0], EAST, [...curbs, northSouth(36)], 10)).toBeCloseTo(16);
  });
});

describe('frontingStreet', () => {
  const streets = [
    { label: '37 ST', paths: [northSouth(10)] },
    {
      label: '25 AVE',
      paths: [
        [
          [-60, 30],
          [60, 30],
        ] as Vec2[],
      ],
    },
  ];

  it('names the street whose centerline the cut crosses', () => {
    expect(frontingStreet([0, 0], EAST, streets, null)).toEqual({
      label: '37 ST',
      centerlineM: 10,
    });
  });

  it("prefers the address's own street when the cut crosses two", () => {
    const two = [...streets, { label: 'BROADWAY', paths: [northSouth(6)] }];
    expect(frontingStreet([0, 0], EAST, two, '37 STREET')?.label).toBe('37 ST');
    expect(frontingStreet([0, 0], EAST, two, null)?.label).toBe('BROADWAY');
  });

  it('is null when the cut crosses no street', () => {
    expect(frontingStreet([0, 0], [-1, 0], streets, null)).toBeNull();
  });
});

describe('streetAcross', () => {
  it('names, faces and measures the street out front', () => {
    expect(
      streetAcross({
        lotLine: [0, 0],
        outward: EAST,
        streets: [{ label: 'E   37 ST', paths: [northSouth(10)] }],
        curbs: [northSouth(4), northSouth(16)],
        addressStreet: 'EAST 37 STREET',
      }),
    ).toEqual({ street: 'E 37th St', looking: 'north', farCurbM: 16 });
  });

  it('leaves each part null on its own when it is not known', () => {
    expect(
      streetAcross({
        lotLine: [0, 0],
        outward: EAST,
        streets: [],
        curbs: [],
        addressStreet: '37 STREET',
      }),
    ).toEqual({ street: null, looking: 'north', farCurbM: null });
    expect(
      streetAcross({
        lotLine: [0, 0],
        outward: null,
        streets: [{ label: '37 ST', paths: [northSouth(10)] }],
        curbs: [northSouth(4), northSouth(16)],
        addressStreet: null,
        frontageStreet: 'N BANNOCK ST',
      }),
    ).toEqual({ street: 'N Bannock St', looking: null, farCurbM: null });
  });
});
