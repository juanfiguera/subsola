import { describe, expect, it } from 'vitest';
import { blockLocator, streetMatchKey, type BlockLocator, type StreetSegment } from './streets';

// The all-pairs scan blockLocator used before its grid, kept as the answer the grid must give.
const allPairsLocator = (streets: StreetSegment[]): BlockLocator => {
  const metersBetween = ([lng1, lat1]: number[], [lng2, lat2]: number[]) => {
    const dx = (lng2! - lng1!) * 111_320 * Math.cos((lat1! * Math.PI) / 180);
    const dy = (lat2! - lat1!) * 110_540;
    return Math.hypot(dx, dy);
  };
  const vertices = new Map<string, number[][]>();
  for (const street of streets) {
    const name = `${street.borough}|${streetMatchKey(street.permitName)}`;
    vertices.set(name, [...(vertices.get(name) ?? []), ...street.geometry.coordinates.flat()]);
  }
  const corner = (a: string, b: string): number[] | null => {
    let best: { distance: number; point: number[] } | null = null;
    for (const p of vertices.get(a) ?? [])
      for (const q of vertices.get(b) ?? []) {
        const distance = metersBetween(p, q);
        if (!best || distance < best.distance) best = { distance, point: p };
      }
    return best && best.distance <= 15 ? best.point : null;
  };
  return (borough, on, from, to) => {
    const named = (name: string) => `${borough.toUpperCase()}|${streetMatchKey(name)}`;
    const start = from ? corner(named(on), named(from)) : null;
    const end = to ? corner(named(on), named(to)) : null;
    if (start && end && metersBetween(start, end) >= 1)
      return { type: 'LineString', coordinates: [start, end] };
    const known = start ?? end;
    return known ? { type: 'Point', coordinates: known } : null;
  };
};

// A fixed-seed generator, so a failure reproduces.
const randomFrom = (seed: number) => () => {
  seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
  return seed / 2 ** 32;
};

const segment = (name: string, coordinates: [number, number][][]): StreetSegment => ({
  label: name,
  permitName: name,
  borough: 'QUEENS',
  geometry: { type: 'MultiLineString', coordinates },
});

describe('blockLocator', () => {
  it('finds the corners of a block between two cross streets', () => {
    const locate = blockLocator([
      segment('37 STREET', [
        [
          [-73.9, 40.75],
          [-73.9, 40.751],
          [-73.9, 40.752],
        ],
      ]),
      segment('30 AVENUE', [
        [
          [-73.901, 40.75],
          [-73.9, 40.75001],
        ],
      ]),
      segment('31 AVENUE', [
        [
          [-73.9, 40.75201],
          [-73.899, 40.752],
        ],
      ]),
    ]);
    expect(locate('queens', '37 ST', '30 AVE', '31 AVE')).toEqual({
      type: 'LineString',
      coordinates: [
        [-73.9, 40.75],
        [-73.9, 40.752],
      ],
    });
    expect(locate('QUEENS', '37 STREET', '30 AVENUE', 'DEAD END')).toEqual({
      type: 'Point',
      coordinates: [-73.9, 40.75],
    });
    expect(locate('QUEENS', '37 STREET', 'NOWHERE', undefined)).toBeNull();
  });

  it('agrees with the all-pairs scan, ties and near misses included', () => {
    const random = randomFrom(7);
    // Vertices on a coarse lattice near the tolerance, so many pairs tie or fall just either side.
    const vertex = (): [number, number] => [
      -73.9 + Math.round(random() * 60) * 0.0001,
      40.7 + Math.round(random() * 60) * 0.0001,
    ];
    const names = Array.from({ length: 12 }, (_, i) => `${i + 1} STREET`);
    const streets = Array.from({ length: 60 }, (_, i) =>
      segment(
        names[i % names.length]!,
        Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
          Array.from({ length: 2 + Math.floor(random() * 5) }, vertex),
        ),
      ),
    );
    const fast = blockLocator(streets);
    const slow = allPairsLocator(streets);
    const kinds = { LineString: 0, Point: 0, none: 0 };
    for (const on of names)
      for (const from of names)
        for (const to of [...names, undefined]) {
          const found = fast('QUEENS', on, from, to);
          expect(found).toEqual(slow('QUEENS', on, from, to));
          kinds[found?.type ?? 'none'] += 1;
        }
    // Otherwise the comparison above proves little.
    expect(Math.min(kinds.LineString, kinds.Point, kinds.none)).toBeGreaterThan(10);
  });

  it('agrees with the all-pairs scan far from the equator, where a degree of longitude is short', () => {
    const random = randomFrom(11);
    const vertex = (): [number, number] => [10 + random() * 0.002, 69.5 + random() * 0.0005];
    const names = ['A STREET', 'B STREET', 'C STREET', 'D STREET'];
    const streets = names.flatMap((name) =>
      Array.from({ length: 5 }, () => segment(name, [Array.from({ length: 8 }, vertex)])),
    );
    const fast = blockLocator(streets);
    const slow = allPairsLocator(streets);
    for (const on of names)
      for (const from of names)
        for (const to of names)
          expect(fast('QUEENS', on, from, to)).toEqual(slow('QUEENS', on, from, to));
  });
});
