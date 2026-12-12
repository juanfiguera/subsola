/**
 * Finds every corner in the built cells' street centerlines and writes the corner index
 * (src/sources/corners.ts): data/addresses/v{version}/{city}/corners/{key}.json.gz. Run by
 * build-addresses after build-cells, so it reads the same streets the map draws, in every city.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { gridCell, gridCellBounds } from '../../src/grid';
import { NYC, REGIONS, regionAt, type RegionId } from '../../src/regions';
import { ADDRESS_INDEX_VERSION, keyFile } from '../../src/sources/addressIndex';
import {
  buildCornerFiles,
  streetCore,
  streetWords,
  type IndexedCorner,
} from '../../src/sources/corners';

/** A named stretch of street from a cell. */
export interface CornerSegment {
  name: string;
  place: string;
  region: RegionId;
  lines: [number, number][][];
}

// Ramps, pedestrian overpasses, alleys and park paths have names no one searches a corner by,
// and ramps meet the street they serve where the street itself does ("HRD NB EN FREDERICK
// DOUGLASS BL").
const NOT_A_STREET =
  /^(ALLEY|ALY|UNNAMED|PRIVATE|DRIVEWAY|CONNECTOR)\b|\b(EN|EX|ENT|EXIT|ENTRANCE|RAMP|OPAS|PEDESTRIAN|APPROACH)\b|\b(PATH|BIKEWAY|GREENWAY|WALKWAY)$/;

// Segments that meet share an end point, to the digit in every city's data; rounding to about a
// meter only forgives the last float digits.
const NODE_DIGITS = 1e5;
// One corner of two divided roads is up to four nodes, and a wide avenue's two roadways can be
// 50 m apart (Queens Blvd). Nodes of one pair closer than this are one corner; streets that meet
// twice, farther apart, stay two.
const SAME_CORNER_M = 60;

const metersBetween = ([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]) => {
  const x = (lng2 - lng1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180) * 111_320;
  const y = (lat2 - lat1) * 110_540;
  return Math.hypot(x, y);
};

/** One spelling of a name, so "W  35 ST" and "W 35 ST" are one street. */
const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ').toUpperCase();

/**
 * The corners where differently named streets share a node. Each pair's nodes in one place are
 * grouped into corners SAME_CORNER_M apart; a pair that meets in more than one corner in a place
 * gets a third street at each to tell them apart, where there is one.
 */
export const findCorners = (segments: CornerSegment[]): Map<RegionId, IndexedCorner[]> => {
  const nodes = new Map<
    string,
    { lngLat: [number, number]; region: RegionId; place: string; names: Set<string> }
  >();
  for (const { name, place, region, lines } of segments) {
    const clean = cleanName(name);
    if (!clean || NOT_A_STREET.test(clean)) continue;
    for (const line of lines)
      for (const point of line) {
        const id = `${Math.round(point[0] * NODE_DIGITS)},${Math.round(point[1] * NODE_DIGITS)}`;
        const node = nodes.get(id) ?? { lngLat: point, region, place, names: new Set() };
        nodes.set(id, node);
        node.names.add(clean);
      }
  }

  // Every pair of streets at each node, by region, place and pair.
  const pairs = new Map<
    string,
    {
      region: RegionId;
      place: string;
      streets: [string, string];
      nodes: { lngLat: [number, number]; names: Set<string> }[];
    }
  >();
  for (const node of nodes.values()) {
    if (node.names.size < 2) continue;
    const names = [...node.names].sort();
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++) {
        const [a, b] = [names[i]!, names[j]!];
        // E 35 ST and W 35 ST meet at Fifth Avenue; that's not a corner anyone asks for.
        if (
          streetCore(a) === streetCore(b) ||
          streetWords(a).join(' ') === streetWords(b).join(' ')
        )
          continue;
        const id = `${node.region}|${node.place}|${a}|${b}`;
        const pair = pairs.get(id) ?? {
          region: node.region,
          place: node.place,
          streets: [a, b] as [string, string],
          nodes: [],
        };
        pairs.set(id, pair);
        pair.nodes.push({ lngLat: node.lngLat, names: node.names });
      }
  }

  const corners = new Map<RegionId, IndexedCorner[]>();
  for (const { region, place, streets, nodes: pairNodes } of pairs.values()) {
    // Single linkage: a node joins every group it's near, and groups it bridges merge.
    const groups: { lngLat: [number, number]; names: Set<string> }[][] = [];
    for (const node of pairNodes) {
      const near = groups.filter((group) =>
        group.some((other) => metersBetween(other.lngLat, node.lngLat) <= SAME_CORNER_M),
      );
      const merged = [...near.flat(), node];
      for (const group of near) groups.splice(groups.indexOf(group), 1);
      groups.push(merged);
    }
    const list = corners.get(region) ?? [];
    corners.set(region, list);
    for (const group of groups) {
      const lngLat: [number, number] = [
        group.reduce((sum, node) => sum + node.lngLat[0], 0) / group.length,
        group.reduce((sum, node) => sum + node.lngLat[1], 0) / group.length,
      ];
      const others = [...new Set(group.flatMap((node) => [...node.names]))]
        .filter((name) => !streets.includes(name))
        .sort();
      list.push({
        streets,
        place,
        lngLat,
        ...(groups.length > 1 && others[0] && { near: others[0] }),
      });
    }
  }
  return corners;
};

// CSCL numbers New York's boroughs.
const NYC_BOROUGHS: Record<string, string> = {
  '1': 'Manhattan',
  '2': 'Bronx',
  '3': 'Brooklyn',
  '4': 'Queens',
  '5': 'Staten Island',
};

interface CellStreet {
  full_street_name?: string;
  boroughcode?: string;
  the_geom?: { coordinates: [number, number][][] };
}

/** Which city each built cell is in, by the middle of the cell. */
export const cellsByCity = async (cellDir: string): Promise<Map<RegionId, string[]>> => {
  const byCity = new Map<RegionId, string[]>();
  for (const file of await readdir(cellDir)) {
    const key = /^(-?\d+)_(-?\d+)\.json\.gz$/.exec(file);
    if (!key) continue;
    const [west, south, east, north] = gridCellBounds(gridCell(Number(key[1]), Number(key[2])));
    const region = regionAt([(west + east) / 2, (south + north) / 2]);
    if (region) byCity.set(region.id, [...(byCity.get(region.id) ?? []), file]);
  }
  return byCity;
};

/**
 * The named streets in the cells given, once each though a street is kept whole in every cell it
 * crosses.
 */
export const readCellStreets = async (
  cellDir: string,
  files: string[],
): Promise<CornerSegment[]> => {
  const seen = new Set<string>();
  const segments: CornerSegment[] = [];
  for (const file of files) {
    const cell = JSON.parse(gunzipSync(await readFile(join(cellDir, file))).toString()) as {
      centerline?: CellStreet[];
    };
    for (const row of cell.centerline ?? []) {
      const lines = row.the_geom?.coordinates;
      const first = lines?.[0]?.[0];
      if (!row.full_street_name || !lines || !first) continue;
      const id = `${row.full_street_name}|${JSON.stringify(first)}|${JSON.stringify(lines.at(-1)!.at(-1))}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const region = regionAt(first);
      if (!region) continue;
      const place = region === NYC ? (NYC_BOROUGHS[row.boroughcode ?? ''] ?? '') : region.name;
      segments.push({ name: row.full_street_name, place, region: region.id, lines });
    }
  }
  return segments;
};

/**
 * Writes each city's corner files under its address folder, and answers which keys each city
 * has, for the manifest. A city with no streets in the cells tonight keeps no corner files.
 */
export const writeCornerFiles = async (
  cellDir: string,
  addressRoot: string,
  cities: RegionId[],
): Promise<void> => {
  if (!existsSync(cellDir)) {
    console.warn(`No ${cellDir}; no corners tonight`);
    return;
  }
  // A city at a time, so only one city's streets are in memory: New York's alone are 118,000
  // segments.
  const byCity = await cellsByCity(cellDir);
  for (const city of cities) {
    const dir = join(addressRoot, `v${ADDRESS_INDEX_VERSION}`, city, 'corners');
    await rm(dir, { recursive: true, force: true });
    const list =
      findCorners(await readCellStreets(cellDir, byCity.get(city) ?? [])).get(city) ?? [];
    if (!list.length) {
      console.warn(`${city}: no corners in the cells tonight`);
      continue;
    }
    await mkdir(dir, { recursive: true });
    let bytes = 0;
    const files = buildCornerFiles(list);
    for (const [key, file] of files) {
      const gz = gzipSync(JSON.stringify(file));
      bytes += gz.length;
      await writeFile(join(dir, `${keyFile(key)}.json.gz`), gz);
    }
    const repeated = list.filter((corner) => corner.near).length;
    console.log(
      `${city}: ${list.length.toLocaleString()} corners (${repeated} of pairs that meet more than once), ` +
        `${files.size.toLocaleString()} files, ${(bytes / 1e6).toFixed(2)} MB`,
    );
  }
};

export const CORNER_CITIES = REGIONS.map((region) => region.id);
