import { describe, expect, it } from 'vitest';
import { findCorners, type CornerSegment } from './corners';

// About 10 m in longitude and latitude around Manhattan.
const M = 0.0001;
const at = (x: number, y: number): [number, number] => [-73.99 + x * M, 40.75 + y * M];
const segment = (name: string, ...points: [number, number][]): CornerSegment => ({
  name,
  place: 'Manhattan',
  region: 'nyc',
  lines: [points],
});

describe('findCorners', () => {
  it('finds streets that share a node, once per corner', () => {
    const corners = findCorners([
      segment('9 AVE', at(0, -10), at(0, 0)),
      segment('9 AVE', at(0, 0), at(0, 10)),
      segment('W  35 ST', at(-10, 0), at(0, 0)),
      segment('W 35 ST', at(0, 0), at(10, 0)),
    ]).get('nyc')!;
    expect(corners).toHaveLength(1);
    expect(corners[0]).toMatchObject({ streets: ['9 AVE', 'W 35 ST'], place: 'Manhattan' });
    expect(corners[0]!.lngLat[0]).toBeCloseTo(at(0, 0)[0], 6);
  });

  it("merges a divided avenue's two roadways into one corner", () => {
    const corners = findCorners([
      segment('QUEENS BLVD', at(-2, -10), at(-2, 0), at(-2, 10)),
      segment('QUEENS BLVD', at(2, 10), at(2, 0), at(2, -10)),
      segment('46 ST', at(-10, 0), at(-2, 0), at(2, 0), at(10, 0)),
    ]).get('nyc')!;
    expect(corners).toHaveLength(1);
    expect(corners[0]!.lngLat[0]).toBeCloseTo(at(0, 0)[0], 6);
  });

  it('keeps two corners for streets that meet twice, each with a street to tell it apart', () => {
    const corners = findCorners([
      segment('BROADWAY', at(0, 0), at(0, 100), at(0, 200)),
      segment('LOOP RD', at(0, 0), at(50, 100), at(0, 200)),
      segment('W 10 ST', at(-10, 0), at(0, 0)),
      segment('W 20 ST', at(-10, 200), at(0, 200)),
    ]).get('nyc')!;
    const pair = corners.filter((corner) => corner.streets.join() === 'BROADWAY,LOOP RD');
    expect(pair.map((corner) => corner.near).sort()).toEqual(['W 10 ST', 'W 20 ST']);
  });

  it('makes no corner where a street only passes over another', () => {
    expect(
      findCorners([
        segment('BROOKLYN QUEENS EXPY', at(-10, 1), at(10, 1)),
        segment('ATLANTIC AVE', at(0, -10), at(0, 10)),
      ]).get('nyc') ?? [],
    ).toEqual([]);
  });

  it('leaves out ramps, alleys, and the two halves of one street', () => {
    expect(
      findCorners([
        segment('5 AVE', at(0, -10), at(0, 10)),
        segment('HRD NB EN 5 AVE', at(-10, 0), at(0, 0)),
        segment('ALLEY', at(0, 0), at(5, 5)),
        segment('E 35 ST', at(0, 10), at(10, 10)),
        segment('W 35 ST', at(-10, 10), at(0, 10)),
      ])
        .get('nyc')!
        .map((corner) => corner.streets.join(' & ')),
    ).toEqual(['5 AVE & E 35 ST', '5 AVE & W 35 ST']);
  });
});
