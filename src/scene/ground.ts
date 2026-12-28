import type { FeatureCollection, Position } from 'geojson';
import type { StreetSegment } from '../sources/streets';
import { geometryKey } from '../sources/merge';
import { streetName } from '../ui/dom';
import { headingDegrees, linesOf, midpoint, ringsOf, type LocalFrame, type Vec2 } from './local';
import type { SceneBuilding, StreetLabel } from './build';

/**
 * The street's ground, built once per feature as each cell arrives: road and sidewalk polygons,
 * curb lines and buildings in the local frame. The features themselves aren't kept: the built
 * shapes are what the scene draws, and holding both doubled the memory of a dense area (about
 * 44 MB of features around Times Square against 17 MB built). Only how many of each came in is
 * kept besides; the lot report reads the buildings' outer rings from the built polygons.
 */
export interface GroundStore {
  roads: Vec2[][][];
  sidewalks: Vec2[][][];
  curbs: Vec2[][];
  buildings: SceneBuilding[];
  counts: Record<GroundLayer, number>;
  /** The features already built, by layer and geometry, so a cell's overlap isn't drawn twice. */
  seen: Set<string>;
}

export type GroundLayer = 'curbs' | 'roadbed' | 'sidewalks' | 'buildings';

/**
 * A short stand-in for a feature's geometry as text: two 32-bit hashes and the length. Keeping
 * the whole text for every feature took 6 MB around Times Square; two features telling apart
 * only by text that hashes the same both ways at the same length is too unlikely to matter.
 */
export const shapeKey = (text: string) => {
  let first = 0x811c9dc5;
  let second = 0x9747b28c ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x5bd1e995);
    second ^= second >>> 15;
  }
  return `${(first >>> 0).toString(36)}.${(second >>> 0).toString(36)}.${text.length}`;
};

export type GroundGeometry = Record<GroundLayer, FeatureCollection>;

export const emptyGround = (): GroundStore => ({
  roads: [],
  sidewalks: [],
  curbs: [],
  buildings: [],
  counts: { curbs: 0, roadbed: 0, sidewalks: 0, buildings: 0 },
  seen: new Set(),
});

/**
 * The store with the features not yet in it built and added after the rest, in order, so the
 * result is the same as building every feature loaded so far at once. Returns a new store with
 * new arrays, leaving the old one's arrays as they were (the scene may still be drawing them);
 * the set of features seen is shared and grows, so add only to the newest store.
 */
export const addGround = (
  store: GroundStore,
  frame: LocalFrame,
  geometry: GroundGeometry,
): GroundStore => {
  const seen = store.seen;
  const fresh = (layer: GroundLayer) =>
    geometry[layer].features.filter((feature) => {
      const key = `${layer}|${shapeKey(geometryKey(feature))}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const project = (ring: Position[]) => ring.map((point) => frame.toLocal(point));
  const curbs = fresh('curbs');
  const roadbed = fresh('roadbed');
  const sidewalks = fresh('sidewalks');
  const buildings = fresh('buildings');
  return {
    roads: [
      ...store.roads,
      ...roadbed.flatMap((f) => ringsOf(f.geometry).map((p) => p.map(project))),
    ],
    sidewalks: [
      ...store.sidewalks,
      ...sidewalks.flatMap((f) => ringsOf(f.geometry).map((p) => p.map(project))),
    ],
    curbs: [...store.curbs, ...curbsOf(frame, { type: 'FeatureCollection', features: curbs })],
    buildings: [
      ...store.buildings,
      ...buildings.flatMap((f) =>
        ringsOf(f.geometry).map((polygon) => ({
          polygon: polygon.map(project),
          heightM: Math.max(3, Number(f.properties?.heightM) || 0),
        })),
      ),
    ],
    counts: {
      curbs: store.counts.curbs + curbs.length,
      roadbed: store.counts.roadbed + roadbed.length,
      sidewalks: store.counts.sidewalks + sidewalks.length,
      buildings: store.counts.buildings + buildings.length,
    },
    seen,
  };
};

/** Curb lines in the local frame. */
export const curbsOf = (frame: LocalFrame, curbs: FeatureCollection): Vec2[][] =>
  curbs.features.flatMap((f) =>
    linesOf(f.geometry).map((line) => line.map((p) => frame.toLocal(p))),
  );

/** One label per street, on its longest segment, laid flat along the road like paint. */
export const streetLabels = (frame: LocalFrame, streets: StreetSegment[]): StreetLabel[] => {
  const longest = new Map<string, { path: Vec2[]; length: number }>();
  const pathsByStreet = new Map<string, Vec2[][]>();
  for (const street of streets) {
    for (const line of street.geometry.coordinates) {
      const path = line.map((p) => frame.toLocal(p));
      pathsByStreet.set(street.label, [...(pathsByStreet.get(street.label) ?? []), path]);
      const length = path
        .slice(1)
        .reduce((sum, p, i) => sum + Math.hypot(p[0] - path[i]![0], p[1] - path[i]![1]), 0);
      const current = longest.get(street.label);
      if (!current || length > current.length) longest.set(street.label, { path, length });
    }
  }
  return [...longest.entries()].map(([text, { path }]) => {
    let angle = headingDegrees(path);
    // Keep text upright from the default camera.
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    return {
      text: streetName(text),
      position: midpoint(path),
      angle,
      paths: pathsByStreet.get(text) ?? [path],
    };
  });
};
