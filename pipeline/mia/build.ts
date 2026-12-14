import type { Feature, Geometry, Position } from 'geojson';
import type { z } from 'zod';
import { permitGroupFeature, type PermitRecord } from '../../src/sources/permits';
import type { WorkGroupProperties, WorkRecord } from '../../src/sources/work';
import { gridCellOf } from '../../src/grid';
import { inPolygon } from '../../src/geo';
import { MIA_BOROUGH } from '../../src/sources/miaGeocode';
import type { BuiltMainRow } from '../../src/sources/mains';
import type { SourceKey } from '../../src/sources/catalog';
import { everyCell, middleCell } from '../placement';
import { asset, ringsToPolygons, type DcBuildTools } from '../dc/build';
import { createBlockIndex, permitStreet, type DcBlock } from '../dc/blocks';
import {
  classifyMiaPermit,
  isMiaSkip,
  miaApplication,
  miaMentionsMain,
  miaPermitStatusSkip,
  MIA_UTILITY_KINDS,
  type MiaSkip,
} from './permits';
import { buildMiaServices } from './services';
import type {
  MiaPermitRow,
  miaBoundarySchema,
  miaLightSchema,
  miaPermitAreaSchema,
  miaPermitLineSchema,
  miaPolygonSchema,
  miaSignalSchema,
  miaStormLineSchema,
  miaStreetSchema,
  miaStructureSchema,
} from './datasets';

/**
 * Writes Miami into the same cells as the other cities: the county's street centerlines and
 * building footprints, the county's stormwater lines and the city's inlets and manholes, the
 * county's street lights and signals, WASD's service line inventory, and the city's Public Works
 * permits, grouped by block and utility. Everything is kept to the city's own boundary. WASD
 * publishes no water or sewer mains, so those lines come from permits. See docs/regions/mia.md.
 */

// Flat meters around the middle of the city, for finding a permit's block.
const MIA_MIDDLE: [number, number] = [-80.22, 25.78];

// The table runs from late 2017; a year far off either way is a typing slip.
const FIRST_YEAR = 2017;
const LAST_YEAR = new Date().getUTCFullYear() + 3;

/** The day the city stopped adding permits to its table; anything newer has only a shape. */
export const MIA_TABLE_FROZEN = '2026-09-01';

const isoDate = (millis: number | null | undefined) => {
  if (!millis) return undefined;
  const date = new Date(millis);
  const year = date.getUTCFullYear();
  return year >= FIRST_YEAR && year <= LAST_YEAR ? date.toISOString().slice(0, 10) : undefined;
};

// "SE 3RD AVE" as people write it: "SE 3rd Ave".
export const tidyMiaStreet = (name: string) =>
  name
    .toLowerCase()
    .replace(/(^|\s)([a-z])/g, (_, space: string, letter: string) => space + letter.toUpperCase())
    .replace(/\b(Ne|Nw|Se|Sw)\b/g, (quadrant) => quadrant.toUpperCase())
    .replace(
      /\b(\d+)(St|Nd|Rd|Th)\b/g,
      (_, digits: string, suffix: string) => digits + suffix.toLowerCase(),
    );

/** "SE 3RD AVE", from the county's parts. */
export const miaStreetName = (
  row: Pick<
    z.infer<typeof miaStreetSchema>,
    'PRE_DIR' | 'ST_NAME' | 'ST_TYPE' | 'SUF_DIR' | 'SNAME'
  >,
) =>
  [row.PRE_DIR, row.ST_NAME, row.ST_TYPE, row.SUF_DIR]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ')
    .toUpperCase() ||
  (row.SNAME?.trim().toUpperCase() ?? '');

/** The county's diameter, "15" or "72X60", as inches; the larger side of a box. */
export const miaPipeSize = (value: string | null | undefined) => {
  const sizes = (value ?? '').split(/x/i).map((part) => Number(part.trim()));
  if (!sizes.length || sizes.some((size) => !Number.isFinite(size) || size <= 0)) return null;
  const size = Math.max(...sizes);
  return size < 200 ? size : null;
};

const MATERIALS: [RegExp, string][] = [
  [/^REIN?F?ORCED CONCRETE|^REFORCED CONCRETE/, 'Reinforced concrete'],
  [/^CONCRETE/, 'Concrete'],
  [/^CORRUGATED METAL/, 'Corrugated metal'],
  [/^CORRUGATED ALUMINUM/, 'Corrugated aluminum'],
  [/^CAST IRON/, 'Cast iron'],
  [/^DUCTILE IRON/, 'Ductile iron'],
  [/^CLAY/, 'Clay'],
  [/^PVC|POLYVINYL/, 'PVC'],
  [/^HDPE|POLYETHYLENE/, 'Plastic (HDPE)'],
];

/** The county's material as people say it; its typos ("REFORCED") read through. */
export const miaMaterial = (value: string | null | undefined) => {
  const upper = value?.trim().toUpperCase() ?? '';
  if (!upper) return null;
  return MATERIALS.find(([pattern]) => pattern.test(upper))?.[1] ?? null;
};

const middleOf = (path: Position[]): [number, number] | null => {
  const middle = path[Math.floor(path.length / 2)];
  return middle ? [middle[0]!, middle[1]!] : null;
};

const centerOf = (ring: Position[] | undefined): [number, number] | null => {
  if (!ring?.length) return null;
  const sum = ring.reduce((total, [x, y]) => [total[0]! + x!, total[1]! + y!], [0, 0]);
  return [sum[0]! / ring.length, sum[1]! / ring.length];
};

const point = (row: { geometry: { x: number; y: number } }): [number, number] => [
  row.geometry.x,
  row.geometry.y,
];

/**
 * Whether a point is inside the City of Miami, from the county's boundary rows: the county's
 * streets, footprints, lights and WASD's inventory all reach past the city line.
 */
export const miaCityTest = async (rows: AsyncIterable<unknown>) => {
  const city: Position[][][] = [];
  for await (const raw of rows) {
    const row = raw as z.infer<typeof miaBoundarySchema>;
    city.push(...ringsToPolygons(row.geometry.rings as [number, number][][]));
  }
  if (!city.length) throw new Error('No City of Miami boundary');
  return (at: [number, number]) => city.some((polygon) => inPolygon(at, polygon));
};

export const buildMia = async ({ shardDataset, readRows, shards }: DcBuildTools) => {
  const inCity = await miaCityTest(readRows('miaBoundary'));

  const blocks: DcBlock[] = [];
  await shardDataset(
    'miaStreets',
    (row: z.infer<typeof miaStreetSchema>) => {
      const paths = row.geometry.paths.filter((path) => path.length > 1);
      const street = miaStreetName(row);
      if (!paths.length || !street) return [];
      blocks.push({ key: String(row.OBJECTID), street, path: paths.flat() as [number, number][] });
      return everyCell(
        {
          full_street_name: street,
          borough: MIA_BOROUGH,
          the_geom: { type: 'MultiLineString', coordinates: paths },
        },
        paths,
      );
    },
    'centerline',
  );

  await shardDataset(
    'miaBuildings',
    (row: z.infer<typeof miaPolygonSchema>) => {
      const polygons = ringsToPolygons(row.geometry.rings as [number, number][][]);
      const center = centerOf(polygons[0]?.[0]);
      if (!polygons.length || !center || !inCity(center)) return [];
      return middleCell({ the_geom: { type: 'MultiPolygon', coordinates: polygons } }, polygons);
    },
    'buildings',
  );

  const counts = { drains: 0, sized: 0 };
  await shardDataset(
    'miaStormDrains',
    (row: z.infer<typeof miaStormLineSchema>) => {
      const paths = row.geometry.paths.filter((path) => path.length > 1);
      if (!paths.length) return [];
      counts.drains += 1;
      const size = miaPipeSize(row.DIAMETER);
      if (size) counts.sized += 1;
      const main: BuiltMainRow = {
        id: `mia-${row.OBJECTID}`,
        utility: 'sewer',
        diameter_in: size,
        material: miaMaterial(row.MATERIAL),
        installed_year: null,
        // A handful record inverts, in two vertical datums and with no ground to measure from.
        depth_ft: null,
        use: 'storm',
        source: 'miaStormDrains',
        the_geom: { type: 'MultiLineString', coordinates: paths },
      };
      return everyCell(main, paths);
    },
    'mains',
  );
  console.log(
    `miaStormDrains: ${counts.drains.toLocaleString()} storm lines, ${counts.sized.toLocaleString()} with a size`,
  );

  // The city's inlets and manholes, each with the depth its records give where they give one.
  const structure =
    (inlet: boolean, source: SourceKey) => (row: z.infer<typeof miaStructureSchema>) => {
      const status = row.LIFECYCLESTATUS?.trim().toUpperCase();
      if (status === 'RMV' || status === 'ABN' || !inCity(point(row))) return [];
      const depth = row.DEPTH && row.DEPTH > 0 && row.DEPTH < 40 ? row.DEPTH : null;
      const owner = OWNERS[row.OWNEDBY?.trim().toUpperCase().split(' ')[0] ?? ''];
      return middleCell(
        asset(
          inlet ? 'catch-basin' : 'manhole',
          'sewer',
          inlet ? 'Storm inlet' : 'Storm manhole',
          [
            [inlet ? 'Inlet' : 'Manhole', row.FACILITYID],
            ['Depth', depth ? `${depth.toFixed(1)} ft` : null],
            ['Owner', owner],
            [
              'Implies',
              inlet
                ? 'A pipe or exfiltration trench to drain the street; Miami keeps runoff out of its sanitary sewers'
                : 'A storm drain below',
            ],
          ],
          source,
          row.geometry,
        ),
        point(row),
      );
    };
  await shardDataset('miaInlets', structure(true, 'miaInlets'), 'assets');
  await shardDataset('miaStormManholes', structure(false, 'miaStormManholes'), 'assets');

  await shardDataset(
    'miaLights',
    (row: z.infer<typeof miaLightSchema>) => {
      if (!inCity(point(row))) return [];
      const owner = row.OWNED?.trim();
      return middleCell(
        asset(
          'street-lamp',
          'electric',
          'Street light',
          [
            ['Pole', POLES[row.POLETYPE?.trim() ?? ''] ?? null],
            ['Height', row.POLHEIGHT && row.POLHEIGHT > 0 ? `${row.POLHEIGHT} ft` : null],
            ['Owner', owner === 'FDOT' ? 'FDOT' : owner ? 'Miami-Dade County' : null],
            ['Implies', 'Fed by underground cable along the curb'],
          ],
          'miaLights',
          row.geometry,
        ),
        point(row),
      );
    },
    'assets',
  );
  await shardDataset(
    'miaSignals',
    (row: z.infer<typeof miaSignalSchema>) => {
      if (!inCity(point(row))) return [];
      return middleCell(
        asset(
          'traffic-signal',
          'electric',
          row.INTRSECTN?.trim() ? tidyMiaStreet(row.INTRSECTN.trim()) : 'Traffic signal',
          [['Kind', SIGNALS[row.ASSETTYPE ?? 0] ?? null]],
          'miaSignals',
          row.geometry,
        ),
        point(row),
      );
    },
    'assets',
  );

  await buildMiaServices(readRows, shards, inCity);

  // Each permit's shape, by application number: the middle of its line or the middle
  // of its area, with the day the city drew it.
  const shapes = new Map<string, { at: [number, number]; drawn: number | null }>();
  const keep = (
    appId: string | null | undefined,
    at: [number, number] | null,
    drawn?: number | null,
  ) => {
    const id = appId?.trim().toUpperCase();
    if (id && at && !shapes.has(id)) shapes.set(id, { at, drawn: drawn ?? null });
  };
  for await (const raw of readRows('miaPermitLines')) {
    const row = raw as z.infer<typeof miaPermitLineSchema>;
    keep(row.APPID, middleOf(row.geometry.paths.flat()), row.created_date);
  }
  for await (const raw of readRows('miaPermitAreas')) {
    const row = raw as z.infer<typeof miaPermitAreaSchema>;
    keep(row.APPID, centerOf(row.geometry.rings[0]), row.created_date);
  }

  return groupMiaPermits(readRows('miaPermits'), shapes, blocks, inCity, shards);
};

const OWNERS: Record<string, string> = {
  MIAMI: 'City of Miami',
  FDOT: 'FDOT',
  MDC: 'Miami-Dade County',
  PRIV: 'Private',
};

const POLES: Record<string, string> = {
  A: 'Aluminum',
  C: 'Concrete',
  F: 'Fiberglass',
  D: 'Decorative',
  W: 'Wood',
};

const SIGNALS: Record<number, string> = {
  1: 'Traffic signal',
  3: 'Flashing signal',
  4: 'Flashing beacon',
};

/** One permit, its rows merged: the table splits a permit by kind of work and by OBJECTID page. */
interface MiaPermit {
  appId: string;
  workTypes: string[];
  status: string | null;
  address: string | null;
  issued: number | null;
  effective: number | null;
  expires: number | null;
  at: [number, number] | null;
  holder: number;
}

/** The table's rows merged into one per permit. */
export const mergeMiaPermits = (rows: MiaPermitRow[]): Map<string, MiaPermit> => {
  const permits = new Map<string, MiaPermit>();
  const lower = (a: number | null, b: number | null | undefined) =>
    b == null ? a : a == null ? b : Math.min(a, b);
  for (const row of rows) {
    const appId = row.PermitApplicationNumber?.trim().toUpperCase();
    if (!appId) continue;
    const permit = permits.get(appId) ?? {
      appId,
      workTypes: [],
      status: null,
      address: null,
      issued: null,
      effective: null,
      expires: null,
      at: null,
      holder: 0,
    };
    if (row.WorkType && !permit.workTypes.includes(row.WorkType))
      permit.workTypes.push(row.WorkType);
    permit.status ??= row.PermitStatus?.trim() || null;
    permit.address ??= row.ProjectAddress?.trim() || null;
    permit.issued = lower(permit.issued, row.issued);
    permit.effective = lower(permit.effective, row.effective);
    if (row.expires != null) permit.expires = Math.max(permit.expires ?? 0, row.expires);
    if (!permit.at && row.x && row.y) permit.at = [row.x, row.y];
    permit.holder = Math.max(permit.holder, row.holder ?? 0);
    permits.set(appId, permit);
  }
  return permits;
};

/** Groups the permits by block and utility, as the other cities' are. Returns how many groups. */
const groupMiaPermits = async (
  rows: AsyncIterable<unknown>,
  shapes: Map<string, { at: [number, number]; drawn: number | null }>,
  blocks: DcBlock[],
  inCity: (at: [number, number]) => boolean,
  shards: DcBuildTools['shards'],
) => {
  const all: MiaPermitRow[] = [];
  for await (const raw of rows) all.push(raw as MiaPermitRow);
  const permits = mergeMiaPermits(all);
  const nearestBlock = createBlockIndex(blocks, MIA_MIDDLE);
  const blockByKey = new Map(blocks.map((block) => [block.key, block]));
  const groups = new Map<string, { geometry: Geometry; records: Map<string, PermitRecord> }>();
  const counts = {
    rows: all.length,
    permits: permits.size,
    skipped: {} as Partial<Record<MiaSkip | 'never issued', number>>,
    noPlace: 0,
    kept: 0,
    byShape: 0,
    onBlock: 0,
    noOpening: 0,
    assumed: 0,
    byUtility: {} as Record<string, number>,
    byOwner: {} as Record<string, number>,
  };
  const skip = (why: MiaSkip | 'never issued') => {
    counts.skipped[why] = (counts.skipped[why] ?? 0) + 1;
  };
  const place = (appId: string, street: string | null, fallback: [number, number] | null) => {
    const shape = shapes.get(appId);
    const at =
      shape && inCity(shape.at) ? shape.at : fallback && inCity(fallback) ? fallback : null;
    if (!at) return null;
    const block = nearestBlock(at, street) ?? nearestBlock(at, null);
    return {
      drawn: Boolean(shape),
      onBlock: Boolean(block),
      key: block ? block.key : `${at[0].toFixed(5)},${at[1].toFixed(5)}`,
      geometry: (block
        ? { type: 'LineString', coordinates: blockByKey.get(block.key)!.path }
        : { type: 'Point', coordinates: at }) as Geometry,
      street: block ? tidyMiaStreet(block.street) : '',
    };
  };

  for (const permit of permits.values()) {
    const status = miaPermitStatusSkip(permit.status, permit.issued);
    if (status) {
      skip(status);
      continue;
    }
    const works = classifyMiaPermit(permit.holder, permit.workTypes);
    if (isMiaSkip(works)) {
      skip(works);
      continue;
    }
    const where = place(permit.appId, permitStreet(permit.address), permit.at);
    if (!where) {
      counts.noPlace += 1;
      continue;
    }
    counts.kept += 1;
    if (where.drawn) counts.byShape += 1;
    if (where.onBlock) counts.onBlock += 1;
    const mentionsMain = miaMentionsMain(permit.workTypes);
    const kind = permit.appId.endsWith('DR') ? 'Drainage permit' : 'Utility permit';
    for (const work of works) {
      counts.byUtility[work.utility] = (counts.byUtility[work.utility] ?? 0) + 1;
      counts.byOwner[work.owner] = (counts.byOwner[work.owner] ?? 0) + 1;
      if (work.noOpening) counts.noOpening += 1;
      if (work.assumed) counts.assumed += 1;
      const key = `${work.utility}|mia|${where.key}`;
      const group = groups.get(key) ?? { geometry: where.geometry, records: new Map() };
      group.records.set(permit.appId, {
        permitNumber: permit.appId,
        utility: work.utility,
        type: work.noOpening
          ? 'No excavation (cable pulling, closure or traffic control)'
          : work.assumed
            ? `${kind}, water or sewer not stated`
            : kind,
        permittee: work.owner,
        issued: isoDate(permit.issued),
        workStart: isoDate(permit.effective ?? permit.issued),
        workEnd: isoDate(permit.expires),
        status: permit.status ?? undefined,
        street: where.street,
        purpose: undefined,
        locationNote: undefined,
        mentionsMain,
        dataset: 'miaPermits',
        ...(work.noOpening && { noOpening: true as const }),
      });
      groups.set(key, group);
    }
  }

  for (const [key, { geometry, records }] of groups) {
    const feature = permitGroupFeature(key, geometry, [...records.values()]);
    const anchor = anchorOf(geometry);
    if (anchor) await shards.add(gridCellOf(anchor).key, 'permitGroups', feature);
  }

  // Permits the city has drawn since its table stopped: utility or drainage work, by application
  // number alone. Neither the utility nor the company is published, so none is guessed: they go
  // in as street work, which never draws a line.
  const unpublished = new Map<string, { geometry: Geometry; records: WorkRecord[] }>();
  let unpublishedCount = 0;
  for (const [appId, shape] of shapes) {
    if (permits.has(appId)) continue;
    const application = miaApplication(appId);
    if (!application || !MIA_UTILITY_KINDS.has(application.kind)) continue;
    const drawn = isoDate(shape.drawn);
    if (!drawn || drawn < MIA_TABLE_FROZEN) continue;
    const where = place(appId, null, null);
    if (!where) continue;
    unpublishedCount += 1;
    const group = unpublished.get(where.key) ?? { geometry: where.geometry, records: [] };
    group.records.push({
      permitNumber: appId,
      type:
        application.kind === 'DR'
          ? 'Drainage permit; the city no longer publishes its utility or holder'
          : 'Utility permit; the city no longer publishes its utility or holder',
      permittee: 'Not published',
      // The day the city drew it on its map, the nearest date it publishes.
      issued: undefined,
      workStart: drawn,
      workEnd: undefined,
      status: undefined,
      street: where.street,
      purpose: undefined,
      locationNote: undefined,
      dataset: 'miaPermits',
      work: 'other',
    });
    unpublished.set(where.key, group);
  }
  for (const [key, { geometry, records }] of unpublished) {
    records.sort((a, b) => (b.workStart ?? '').localeCompare(a.workStart ?? ''));
    const years = records.map((record) => Number(record.workStart!.slice(0, 4)));
    const feature: Feature<Geometry, WorkGroupProperties> = {
      type: 'Feature',
      geometry,
      properties: {
        key: `work|mia|${key}`,
        count: records.length,
        firstYear: Math.min(...years),
        lastYear: Math.max(...years),
        permits: records,
        geometryKind: geometry.type.includes('Line') ? 'segment' : 'point',
      },
    };
    const anchor = anchorOf(geometry);
    if (anchor) await shards.add(gridCellOf(anchor).key, 'workGroups', feature);
  }

  console.log(
    `miaPermits: ${counts.kept.toLocaleString()} utility permits placed of ${counts.permits.toLocaleString()} permits in ${counts.rows.toLocaleString()} grouped rows (left out ${JSON.stringify(counts.skipped)}, ${counts.noPlace.toLocaleString()} with no place in the city), ${counts.byShape.toLocaleString()} by the city's drawn shape, ${counts.onBlock.toLocaleString()} on a block, by utility ${JSON.stringify(counts.byUtility)}, by owner ${JSON.stringify(counts.byOwner)}, ${counts.assumed.toLocaleString()} WASD filed as water without saying, ${counts.noOpening.toLocaleString()} kept as no dig, ${groups.size.toLocaleString()} groups; ${unpublishedCount.toLocaleString()} utility permits drawn since ${MIA_TABLE_FROZEN} with no utility or holder published, in ${unpublished.size.toLocaleString()} street work groups`,
  );
  return groups.size;
};

const anchorOf = (geometry: Geometry): Position | null =>
  geometry.type === 'Point'
    ? geometry.coordinates
    : geometry.type === 'LineString'
      ? (geometry.coordinates[Math.floor(geometry.coordinates.length / 2)] ?? null)
      : null;
