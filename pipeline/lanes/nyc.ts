/**
 * New York's measured cuts: DOT Street Construction Inspections that record how far a cut sat
 * from the curb (ydkf-mpxb, feetfromcurb), on blocks whose curb-to-curb width the street
 * centerline gives (CSCL inkn-q76z, streetwidth). Each inspection is placed by its own street
 * names with the app's block locator, so no permit join is needed.
 *
 * DOT records the distance almost only when it cites a cut (a corrective action request or an
 * urgent one, a NICA). Crews' own location notes on permits ("5' S/C OF 37 ST") are a second,
 * independent source: they aren't tied to defects, and they say which curb, so they're the only
 * record of the side of the street. The calibration reports each source's median to compare.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { classifyPermit } from '../../src/sources/permits';
import { matchesStreet, parseLocationNote, type Compass } from '../../src/sources/locationNotes';
import {
  blockLocator,
  streetMatchKey,
  streetsFromRows,
  toPermitStreetName,
  type StreetRow,
} from '../../src/sources/streets';
import { LATERAL_M } from '../../src/scene/build';
import { curbLaneUtilities, INSIDE_CURB_M } from '../../src/scene/curbLanes';
import type { UtilityKind } from '../../src/utilities';
import { dataDir } from '../paths';
import type { CurrentPlacement, CutObservation } from './calibrate';

const FOOT_M = 0.3048;
const UA = 'SubsolaResearch/0.1 (+https://subsola.com)';
const PAGE = 50_000;
// NYC Open Data's robots.txt asks for a second between requests.
const PAUSE_MS = 1_200;
const cacheDir = join(dataDir, 'raw', 'lanes', 'nyc');

export const SOURCES = [
  {
    name: 'NYC DOT Street Construction Inspections',
    url: 'https://data.cityofnewyork.us/d/ydkf-mpxb',
  },
  { name: 'NYC Street Centerline (CSCL)', url: 'https://data.cityofnewyork.us/d/inkn-q76z' },
  {
    name: "NYC DOT Street Construction Permits, crews' location notes",
    url: 'https://data.cityofnewyork.us/d/tqtj-sjs8',
  },
];

// Main-line work a crew plans: the cut sits on the run, not at a building. Manholes are left out
// because a manhole cut marks a structure, which can sit apart from the run.
const MAIN_WORK = /MAJOR|CONDUIT|OPEN ELECTRICAL MAIN|DEP CONTRACTOR/;
const NOT_RUN = /MANHOLE|CASTING/;
const ROADWAY_LANES = new Set(['driving', 'parking', 'bus stop', 'bike lane']);
const BOROUGH_BY_LETTER: Record<string, string> = {
  M: 'MANHATTAN',
  X: 'BRONX',
  B: 'BROOKLYN',
  Q: 'QUEENS',
  S: 'STATEN ISLAND',
};

interface InspectionRow {
  permitnumber?: string;
  permitteename?: string;
  permittype?: string;
  onstreetname?: string;
  fromstreetname?: string;
  tostreetname?: string;
  inspectiondate?: string;
  inspectionresulttype?: string;
  feetfromcurb?: string;
  laneofcut?: string;
}
interface CenterlineRow extends StreetRow {
  physicalid?: string;
  rw_type?: string;
  streetwidth?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function pull<T>(
  name: string,
  dataset: string,
  params: Record<string, string>,
  refresh: boolean,
): Promise<T[]> {
  const path = join(cacheDir, `${name}.json`);
  if (!refresh && existsSync(path)) return JSON.parse(await readFile(path, 'utf8')) as T[];
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const query = new URLSearchParams({
      ...params,
      $order: ':id',
      $limit: String(PAGE),
      $offset: String(offset),
    });
    await sleep(PAUSE_MS);
    const res = await fetch(`https://data.cityofnewyork.us/resource/${dataset}.json?${query}`, {
      headers: { 'User-Agent': UA },
    });
    if (!res.ok) throw new Error(`${dataset} ${res.status} at offset ${offset}`);
    const page = (await res.json()) as T[];
    rows.push(...page);
    console.log(`${name}: ${rows.length.toLocaleString()} rows`);
    if (page.length < PAGE) break;
  }
  await mkdir(cacheDir, { recursive: true });
  await writeFile(path, JSON.stringify(rows));
  return rows;
}

const metersPerDegree = (lat: number) =>
  [111_320 * Math.cos((lat * Math.PI) / 180), 110_540] as const;

/** Meters from a point to the nearest point of a line, in a local flat frame. */
const distanceToLine = ([x, y]: number[], line: number[][]) => {
  const [kx, ky] = metersPerDegree(y!);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = [(line[i - 1]![0]! - x!) * kx, (line[i - 1]![1]! - y!) * ky];
    const [bx, by] = [(line[i]![0]! - x!) * kx, (line[i]![1]! - y!) * ky];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
};

/**
 * The rule is fit on inspections: one consistent measurement over twenty years. Crews' notes put
 * gas and electric about 3 ft nearer the curb than inspectors do (they may measure to the edge of
 * the work rather than the cut), so they're reported as a check and used only for the side.
 */
export const fitOn = (cut: CutObservation) => cut.finding !== 'crew note';

/** Where the app draws each NYC utility today, as meters in from the nearer curb. */
export const currentPlacement: CurrentPlacement = (utility, halfWidthM) => {
  if (curbLaneUtilities('nyc').has(utility)) return INSIDE_CURB_M;
  const fromCenter = LATERAL_M[utility];
  return fromCenter === undefined ? null : Math.max(0, halfWidthM - Math.abs(fromCenter));
};

interface PermitRow {
  permitnumber?: string;
  boroughname?: string;
  permittypedesc?: string;
  permitteename?: string;
  permitissuedate?: string;
  applicationtypeshortdesc?: string;
  onstreetname?: string;
  fromstreetname?: string;
  tostreetname?: string;
  permitlocationcomments?: string;
}

/** The block a permit or inspection names, and its curb-to-curb width in meters. */
async function blockWidths(refresh: boolean) {
  const centerline = await pull<CenterlineRow>(
    'centerline',
    'inkn-q76z',
    {
      $where: "rw_type = '1'",
      $select: 'physicalid,full_street_name,boroughcode,streetwidth,the_geom',
    },
    refresh,
  );
  const locate = blockLocator(streetsFromRows(centerline));
  const blocks = new Map<string, { width: number; lines: number[][][] }[]>();
  for (const row of centerline) {
    const width = Number(row.streetwidth);
    const [street] = streetsFromRows([row]);
    if (!street || !(width > 0)) continue;
    const key = `${street.borough}|${streetMatchKey(street.permitName)}`;
    const list = blocks.get(key) ?? [];
    list.push({ width: width * FOOT_M, lines: street.geometry.coordinates });
    blocks.set(key, list);
  }
  return (borough: string, on: string, from?: string, to?: string): number | null => {
    const at = locate(borough, on, from, to);
    if (!at) return null;
    const point =
      at.type === 'Point'
        ? at.coordinates
        : at.coordinates[0]!.map((v, i) => (v + at.coordinates[1]![i]!) / 2);
    let best: { width: number; distance: number } | null = null;
    for (const candidate of blocks.get(`${borough}|${streetMatchKey(toPermitStreetName(on))}`) ??
      [])
      for (const line of candidate.lines) {
        const distance = distanceToLine(point, line);
        if (!best || distance < best.distance) best = { width: candidate.width, distance };
      }
    // A located block's own segment passes within a few meters of its midpoint.
    return best && best.distance <= 30 ? best.width : null;
  };
}

const OPPOSITE: Record<Compass, Compass> = { N: 'S', S: 'N', E: 'W', W: 'E' };

/** Crews' location notes on new main-line permits, read from the build's permit download. */
async function crewNotes(
  widthOf: Awaited<ReturnType<typeof blockWidths>>,
  count: (key: string) => void,
): Promise<CutObservation[]> {
  const cuts: CutObservation[] = [];
  const seen = new Set<string>();
  // Only the current permit download carries the location notes.
  for (const dataset of ['permitsCurrent']) {
    const dir = join(dataDir, 'raw', dataset);
    if (!existsSync(dir)) throw new Error(`No pages for ${dataset} in ${dir}; run pnpm download`);
    for (const page of (await readdir(dir)).filter((f) => f.endsWith('.json.gz')).sort()) {
      for (const row of JSON.parse(
        gunzipSync(await readFile(join(dir, page))).toString(),
      ) as PermitRow[]) {
        const note = row.permitlocationcomments;
        if (!note) continue;
        // Renewals and reissues repeat the original's note under a new permit number, so one
        // note on one block by one owner counts once.
        const key = [
          row.permitteename,
          row.onstreetname,
          row.fromstreetname,
          row.tostreetname,
          note,
        ].join('|');
        if (seen.has(key)) continue;
        const type = (row.permittypedesc ?? '').toUpperCase();
        const utility = classifyPermit(type, row.permitteename ?? '', row.boroughname ?? '');
        if (!utility || utility === 'capital' || !MAIN_WORK.test(type) || NOT_RUN.test(type))
          continue;
        const offsets = parseLocationNote(note).filter(
          (o) => row.onstreetname && matchesStreet(o.street, row.onstreetname),
        );
        if (!offsets.length || !row.boroughname || !row.onstreetname) continue;
        seen.add(key);
        count('crew notes: main-line permits with a curb offset');
        const width = widthOf(
          row.boroughname,
          row.onstreetname,
          row.fromstreetname,
          row.tostreetname,
        );
        if (!width) continue;
        const offset = offsets[0]!;
        const fromNamed = offset.feet * FOOT_M;
        if (!(fromNamed > 0) || fromNamed > width) continue;
        count('crew notes: used');
        const nearerNamed = fromNamed <= width / 2;
        cuts.push({
          utility: utility as UtilityKind,
          fromCurbM: Math.min(fromNamed, width - fromNamed),
          halfWidthM: width / 2,
          year: Number((row.permitissuedate ?? '').slice(0, 4)),
          finding: 'crew note',
          lane: 'not recorded',
          side: nearerNamed ? offset.curb : OPPOSITE[offset.curb],
        });
      }
    }
  }
  return cuts;
}

export async function observations(
  refresh = false,
): Promise<{ cuts: CutObservation[]; counts: Record<string, number> }> {
  const inspections = await pull<InspectionRow>(
    'inspections',
    'ydkf-mpxb',
    {
      $where: 'feetfromcurb > 0',
      $select:
        'permitnumber,permitteename,permittype,onstreetname,fromstreetname,tostreetname,inspectiondate,inspectionresulttype,feetfromcurb,laneofcut',
    },
    refresh,
  );
  const widthOf = await blockWidths(refresh);

  const counts: Record<string, number> = {};
  const count = (key: string) => (counts[key] = (counts[key] ?? 0) + 1);
  const cuts: CutObservation[] = [];
  for (const row of inspections) {
    count('inspections with a curb distance');
    const type = (row.permittype ?? '').toUpperCase();
    const utility = classifyPermit(
      type,
      row.permitteename ?? '',
      BOROUGH_BY_LETTER[(row.permitnumber ?? '').charAt(0)] ?? '',
    );
    if (!utility || utility === 'capital') continue;
    count('utility permit');
    if (!MAIN_WORK.test(type) || NOT_RUN.test(type)) continue;
    count('main-line work');
    const lane = (row.laneofcut ?? '').toLowerCase();
    if (!ROADWAY_LANES.has(lane)) continue;
    count('in the roadway');
    const borough = BOROUGH_BY_LETTER[(row.permitnumber ?? '').charAt(0)];
    if (!borough || !row.onstreetname) continue;
    const width = widthOf(borough, row.onstreetname, row.fromstreetname, row.tostreetname);
    if (!width) continue;
    count('placed on a block with a width');
    const fromCurb = Number(row.feetfromcurb) * FOOT_M;
    if (!(fromCurb > 0) || fromCurb > width) continue;
    count('inspections: used');
    cuts.push({
      utility: utility as UtilityKind,
      fromCurbM: Math.min(fromCurb, width - fromCurb),
      halfWidthM: width / 2,
      year: Number((row.inspectiondate ?? '').slice(0, 4)),
      finding: (row.inspectionresulttype ?? 'unknown').toLowerCase(),
      lane,
    });
  }
  cuts.push(...(await crewNotes(widthOf, count)));
  return { cuts, counts };
}
