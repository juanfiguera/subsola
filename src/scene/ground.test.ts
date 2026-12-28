import { describe, expect, it } from 'vitest';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { createFrame } from './local';
import { addGround, emptyGround, shapeKey, type GroundGeometry } from './ground';
import { buildGround } from './build';

const frame = createFrame([-73.9855, 40.758]);

const square = (x: number, y: number, size = 0.0001): Geometry => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ],
  ],
});
const line = (x: number, y: number): Geometry => ({
  type: 'LineString',
  coordinates: [
    [x, y],
    [x + 0.0002, y],
  ],
});
const collection = (geometries: Geometry[], heightM?: number): FeatureCollection => ({
  type: 'FeatureCollection',
  features: geometries.map((geometry): Feature => ({
    type: 'Feature',
    geometry,
    properties: { heightM },
  })),
});
const cell = (x: number, buildingHeight = 12): GroundGeometry => ({
  curbs: collection([line(x, 40.758), line(x, 40.7581)]),
  roadbed: collection([square(x, 40.758)]),
  sidewalks: collection([square(x, 40.7582)]),
  buildings: collection([square(x, 40.7584), square(x + 0.0002, 40.7584)], buildingHeight),
});
/** Every cell's features, each kept once, as merging the loads one by one used to give. */
const joined = (cells: GroundGeometry[]): GroundGeometry => {
  const all = (layer: keyof GroundGeometry): FeatureCollection => {
    const seen = new Set<string>();
    return {
      type: 'FeatureCollection',
      features: cells
        .flatMap((each) => each[layer].features)
        .filter((feature) => {
          const key = JSON.stringify(feature.geometry);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }),
    };
  };
  return {
    curbs: all('curbs'),
    roadbed: all('roadbed'),
    sidewalks: all('sidewalks'),
    buildings: all('buildings'),
  };
};

describe('addGround', () => {
  it('builds cell by cell exactly what building everything at once does', () => {
    // The second cell overlaps the first: its first features are the first cell's last.
    const cells = [cell(-73.986), cell(-73.9858), cell(-73.9855)];
    cells[1]!.buildings.features.unshift(cells[0]!.buildings.features[1]!);
    let store = emptyGround();
    for (const each of cells) store = addGround(store, frame, each);
    const { roads, sidewalks, curbs, buildings } = buildGround(frame, joined(cells), []);
    expect({
      roads: store.roads,
      sidewalks: store.sidewalks,
      curbs: store.curbs,
      buildings: store.buildings,
    }).toEqual({ roads, sidewalks, curbs, buildings });
  });

  it('keeps a feature once, even when a cell carries it again', () => {
    const first = addGround(emptyGround(), frame, cell(-73.986));
    const again = addGround(first, frame, cell(-73.986));
    expect(again.buildings).toHaveLength(2);
    expect(again.counts).toEqual({ curbs: 2, roadbed: 1, sidewalks: 1, buildings: 2 });
  });

  it('leaves the arrays of the store it was given as they were', () => {
    const first = addGround(emptyGround(), frame, cell(-73.986));
    const roads = first.roads;
    addGround(first, frame, cell(-73.9858));
    expect(first.roads).toBe(roads);
    expect(first.roads).toHaveLength(1);
  });
});

describe('shapeKey', () => {
  it('tells apart shapes a coordinate apart, and is the same for the same text', () => {
    const a = JSON.stringify(square(-73.986, 40.758));
    const b = JSON.stringify(square(-73.986, 40.7580001));
    expect(shapeKey(a)).toBe(shapeKey(String(a)));
    expect(shapeKey(a)).not.toBe(shapeKey(b));
  });

  it('gives no two of 100,000 nearby shapes the same key', () => {
    const keys = new Set<string>();
    for (let i = 0; i < 100_000; i++)
      keys.add(
        shapeKey(
          JSON.stringify(square(-73.986 + (i % 400) * 1e-6, 40.758 + Math.floor(i / 400) * 1e-6)),
        ),
      );
    expect(keys.size).toBe(100_000);
  });
});
