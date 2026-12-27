import { describe, expect, it } from 'vitest';
import type { StreetLabel } from './build';
import type { Vec2 } from './local';
import { streetTagsNear } from './streetTags';
import { byNearestRun } from './labelOrder';

const street = (text: string, paths: Vec2[][]): StreetLabel => ({
  text,
  position: [0, 0],
  angle: 0,
  paths,
});

// Two streets crossing at the view center, each in two pieces that meet there: every piece is the
// same distance from the center, the tie that used to fall to arrival order.
const broadway = street('Broadway', [
  [
    [-100, 0],
    [0, 0],
  ],
  [
    [0, 0],
    [100, 0],
  ],
]);
const crossStreet = street('W 42 St', [
  [
    [0, -100],
    [0, 0],
  ],
  [
    [0, 0],
    [0, 100],
  ],
]);

const reversedPaths = (label: StreetLabel) => ({ ...label, paths: [...label.paths].reverse() });

describe('street tags', () => {
  it('come out the same whichever order the streets and their pieces arrived in', () => {
    const tags = streetTagsNear([broadway, crossStreet], [0, 0], 0.1);
    expect(streetTagsNear([crossStreet, broadway], [0, 0], 0.1)).toEqual(tags);
    expect(
      streetTagsNear([reversedPaths(crossStreet), reversedPaths(broadway)], [0, 0], 0.1),
    ).toEqual(tags);
  });
});

describe('pipe labels', () => {
  const run = (utility: string, depthFt: number, path: Vec2[]) => ({ utility, depthFt, path });
  // Three runs ending at the corner nearest the center, and one farther off.
  const candidates = [
    {
      r: run('water', 5, [
        [0, 0],
        [0, 80],
      ]),
      at: [0, 0] as Vec2,
    },
    {
      r: run('gas', 3, [
        [0, 0],
        [80, 0],
      ]),
      at: [0, 0] as Vec2,
    },
    {
      r: run('gas', 3, [
        [0, 0],
        [-80, 0],
      ]),
      at: [0, 0] as Vec2,
    },
    {
      r: run('sewer', 9, [
        [10, 10],
        [10, 90],
      ]),
      at: [10, 10] as Vec2,
    },
  ];

  it('rank nearest first, and ties the same whichever order the runs arrived in', () => {
    const order = (list: typeof candidates) =>
      [...list].sort(byNearestRun([0, 0])).map(({ r }) => `${r.utility}${r.path[1]!.join()}`);
    const expected = ['gas-80,0', 'gas80,0', 'water0,80', 'sewer10,90'];
    expect(order(candidates)).toEqual(expected);
    expect(order([...candidates].reverse())).toEqual(expected);
    expect(order([candidates[2]!, candidates[0]!, candidates[3]!, candidates[1]!])).toEqual(
      expected,
    );
  });
});
