import type { Feature, Geometry } from 'geojson';
import type { z } from 'zod';
import { permitGroupFeature, scrubPurpose, type PermitRecord } from '../../src/sources/permits';
import { byPermitDayDesc } from '../../src/sources/permitDay';
import { BUILDING_PERMIT_HOLDER, SD_GAS_SERVICE_TYPE } from '../../src/sources/gasService';
import type { WorkGroupProperties, WorkRecord } from '../../src/sources/work';
import { gridCellOf } from '../../src/grid';
import { SD_BOROUGH } from '../../src/sources/sdGeocode';
import type { BuiltMainRow } from '../../src/sources/mains';
import { everyCell, middleCell } from '../placement';
import { asset, ringsToPolygons, type DcBuildTools } from '../dc/build';
import { createBlockIndex, permitStreet, type DcBlock } from '../dc/blocks';
import {
  classifySdPermit,
  namesGasService,
  SAME_DIG_DAYS,
  sdCrewOwner,
  sdHundredBlock,
} from './permits';
import { endKey, stormDrainCover, stormDrainMaterial, stormDrainSizeIn } from './drains';
import { buildSdServices } from './services';
import { subdivisionOf, subdivisionStreets } from './subdivisions';
import type {
  sdHydrantSchema,
  sdInletSchema,
  sdLightSchema,
  sdLotSchema,
  sdGasPermitSchema,
  sdManholeSchema,
  sdPermitSchema,
  sdPolygonSchema,
  sdRecycledMainSchema,
  sdSewerSchema,
  sdSignalSchema,
  sdStormDrainSchema,
  sdStreetSchema,
  sdWaterMainSchema,
} from './datasets';

/**
 * Writes the City of San Diego into the same cells as the other cities: SanGIS road segments and
 * building outlines, right of way permits grouped by block and utility, the city's sewers and
 * storm drains at their measured depth, its water and recycled water mains on their mapped
 * routes, its service line inventory by address, and point assets ready-made.
 * See docs/regions/sd.md.
 */

// Flat meters around the middle of the city, for finding a permit's block.
const SD_MIDDLE: [number, number] = [-117.14, 32.8];

const PURPOSE_CHARS = 240;

// SanGIS files "05TH AVE"; people and the permits write "5th Av".
const withoutLeadingZeros = (name: string) => name.replace(/\b0+(\d)/g, '$1');

// Permits filed with no place of their own sit on the permit office, 1222 First Avenue. Some
// say so in the address; others keep their real address (Bellevue Av, El Cajon Bl) but carry
// the office's point, about 60 of them in the 2026-11 file.
const PLACEHOLDER = /^1222\s+0?1st\s+av/i;
const PERMIT_OFFICE: [number, number] = [-117.16334, 32.71832];

/** Whether a point is the permit office's, within the 60 m or so its copies wander. */
export const atPermitOffice = ([lng, lat]: [number, number]) =>
  Math.hypot(
    (lng - PERMIT_OFFICE[0]) * 111_320 * Math.cos((lat * Math.PI) / 180),
    (lat - PERMIT_OFFICE[1]) * 110_540,
  ) < 75;

const isoDate = (millis: number | null | undefined) =>
  millis && millis > 0 ? new Date(millis).toISOString().slice(0, 10) : undefined;

/**
 * A permit's dates, or null for one never issued. The permits have no work dates, so work is
 * taken to start on the issue date and run to the close, or the expiry if it isn't closed. An
 * approval with no issue date (created, opened, in review or cancelled) may never be dug, so it
 * is left out, as DC's applications are.
 */
export const sdPermitDates = (row: {
  APPROVAL_ISSUE_DATE?: number | null;
  APPROVAL_CLOSE_DATE?: number | null;
  APPROVAL_EXPIRE_DATE?: number | null;
}): Pick<PermitRecord, 'issued' | 'workStart' | 'workEnd'> | null => {
  const issued = isoDate(row.APPROVAL_ISSUE_DATE);
  if (!issued) return null;
  return {
    issued,
    workStart: issued,
    workEnd: isoDate(row.APPROVAL_CLOSE_DATE ?? row.APPROVAL_EXPIRE_DATE),
  };
};

const yearOf = (millis: number | null | undefined) => {
  const year = millis ? new Date(millis).getUTCFullYear() : 0;
  return year > 1800 ? year : null;
};

// Zero is how these layers leave an elevation blank; near the bay a real one can be below zero.
const isElevation = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined && value !== 0;

const decodeEntities = (text: string) => text.replace(/&amp;/g, '&');

/** "6832 1/3 Newbold Ct, San Diego, CA" or "9555 1/3 DISTRIBUTION AV" to "Newbold Ct". */
export const sdPermitStreet = (address: string | null | undefined) =>
  permitStreet(
    address
      ?.split(',')[0]
      ?.replace(/^(\d+)\s+\d\/\d\s+/, '$1 ')
      .replace(/\b0+(\d)/g, '$1')
      .trim(),
  );

export const buildSd = async ({ shardDataset, readRows, shards }: DcBuildTools) => {
  const blocks: DcBlock[] = [];
  // The cells the city's own streets reach. SanGIS buildings cover the county, and the city's
  // box takes in Chula Vista, National City and others; their buildings alone don't make a cell.
  const cityCells = new Set<string>();
  const lots: z.infer<typeof sdLotSchema>[] = [];
  for await (const row of readRows('sdLots')) lots.push(row as z.infer<typeof sdLotSchema>);
  const subdivisions = subdivisionStreets(lots);
  lots.length = 0;
  let ruled = 0;
  await shardDataset(
    'sdStreets',
    (row: z.infer<typeof sdStreetSchema>) => {
      const paths = row.geometry.paths;
      if (!paths.length || !row.rd30full?.trim()) return [];
      const name = withoutLeadingZeros(row.rd30full.trim());
      blocks.push({
        key: String(row.roadsegid ?? `${paths[0]![0]}`),
        street: name,
        path: paths.flat() as [number, number][],
      });
      const subdivision = subdivisionOf(row, subdivisions);
      if (subdivision) ruled += 1;
      const placements = everyCell(
        {
          full_street_name: name,
          borough: SD_BOROUGH,
          the_geom: { type: 'MultiLineString', coordinates: paths },
          ...(subdivision ? { subdivision } : {}),
        },
        paths,
      );
      for (const [cell] of placements) cityCells.add(cell.key);
      return placements;
    },
    'centerline',
  );
  console.log(
    `sdLots: ${subdivisions.size.toLocaleString()} road segments mostly fronted by lots of subdivisions of 5 or more lots recorded since May 5, 1970; ${ruled.toLocaleString()} of them dedicated local streets added to the road base after 1980, drawn by the rule`,
  );

  await shardDataset(
    'sdBuildings',
    (row: z.infer<typeof sdPolygonSchema>) => {
      const polygons = ringsToPolygons(row.geometry.rings as [number, number][][]);
      if (!polygons.length) return [];
      return middleCell(
        { the_geom: { type: 'MultiPolygon', coordinates: polygons } },
        polygons,
      ).filter(([cell]) => cityCells.has(cell.key));
    },
    'buildings',
  );

  const point = (row: { geometry: { x: number; y: number } }) => [row.geometry.x, row.geometry.y];

  // Manhole rims give the street's height, in feet; only differences are used, so the datum
  // the city never states doesn't matter.
  const rims = new Map<string, number>();
  await shardDataset(
    'sdSewerManholes',
    (row: z.infer<typeof sdManholeSchema>) => {
      if (!isElevation(row.rim_elev_qty)) return [];
      if (row.fac_seq_num) rims.set(String(row.fac_seq_num), row.rim_elev_qty);
      return middleCell(
        {
          the_geom: { type: 'Point', coordinates: point(row) },
          elevation: row.rim_elev_qty.toFixed(2),
        },
        point(row),
      );
    },
    'elevations',
  );
  await shardDataset(
    'sdSewerManholes',
    (row: z.infer<typeof sdManholeSchema>) =>
      middleCell(
        asset(
          'manhole',
          'sewer',
          'Sewer manhole',
          [
            ['Manhole', row.fac_seq_num ? String(row.fac_seq_num) : null],
            ['Kind', row.manhl_typ_desc],
            ['Depth', row.depth_qty && row.depth_qty > 0 ? `${row.depth_qty.toFixed(1)} ft` : null],
          ],
          'sdSewerManholes',
          row.geometry,
        ),
        point(row),
      ),
    'assets',
  );

  // Each pipe at its measured depth: the rim at either end, less the invert there, less the
  // pipe's own height.
  const counts = { sewers: 0, measured: 0 };
  await shardDataset(
    'sdSewers',
    (row: z.infer<typeof sdSewerSchema>) => {
      const paths = row.geometry.paths;
      if (!paths.length) return [];
      const heightFt = (row.size_num ?? 8) / 12;
      const ends = [
        [row.upstrm_fac_seq_num, row.upstrm_invert_elev_qty],
        [row.dnstrm_fac_seq_num, row.dnstreamie],
      ].flatMap(([manhole, invert]) => {
        const rim = manhole == null ? undefined : rims.get(String(manhole));
        return rim !== undefined && isElevation(invert as number) && rim > (invert as number)
          ? [rim - (invert as number)]
          : [];
      });
      const cover = ends.length
        ? ends.reduce((sum, depth) => sum + depth, 0) / ends.length - heightFt
        : null;
      // Past 60 ft it's a mistyped elevation, not a sewer.
      const depth = cover !== null && cover > 0 && cover < 60 ? Math.round(cover * 10) / 10 : null;
      counts.sewers += 1;
      if (depth !== null) counts.measured += 1;
      const main: BuiltMainRow = {
        id: `sd-${row.objectid}`,
        utility: 'sewer',
        diameter_in: row.size_num ?? null,
        material: row.matl_desc ? sentenceCase(row.matl_desc) : null,
        installed_year: yearOf(row.inst_dt),
        depth_ft: depth,
        use: row.main_typ_desc === 'TRUNK SEWER' ? 'trunk' : 'sanitary',
        source: 'sdSewers',
        the_geom: { type: 'MultiLineString', coordinates: paths },
      };
      return everyCell(main, paths);
    },
    'mains',
  );
  rims.clear();
  console.log(
    `sdSewers: ${counts.sewers.toLocaleString()} sewers, ${counts.measured.toLocaleString()} with a measured depth`,
  );

  await shardDataset(
    'sdWaterMains',
    (row: z.infer<typeof sdWaterMainSchema>) => {
      const paths = row.geometry.paths;
      if (!paths.length) return [];
      const main: BuiltMainRow = {
        id: `sdw-${row.objectid}`,
        utility: 'water',
        diameter_in: row.insd_diam_size_num || null,
        material: row.materiald ? sentenceCase(row.materiald) : null,
        installed_year: yearOf(row.inst_dt),
        depth_ft: null,
        use: row.pipetyped?.toLowerCase() ?? null,
        source: 'sdWaterMains',
        the_geom: { type: 'MultiLineString', coordinates: paths },
      };
      return everyCell(main, paths);
    },
    'mains',
  );

  await shardDataset(
    'sdRecycledMains',
    (row: z.infer<typeof sdRecycledMainSchema>) => {
      const paths = row.geometry.paths;
      if (!paths.length) return [];
      const owner = row.ownrshipd?.trim();
      const main: BuiltMainRow = {
        id: `sdr-${row.objectid}`,
        utility: 'water',
        diameter_in: row.insd_diam_size_num || null,
        material: row.materiald && row.materiald !== 'UNKNOWN' ? sentenceCase(row.materiald) : null,
        installed_year: yearOf(row.inst_dt),
        depth_ft: null,
        use: 'recycled',
        // A few belong to neighboring water districts or private owners, named on the card.
        owner: owner && owner !== 'CITY OF SAN DIEGO' ? (RECYCLED_OWNERS[owner] ?? owner) : null,
        source: 'sdRecycledMains',
        the_geom: { type: 'MultiLineString', coordinates: paths },
      };
      return everyCell(main, paths);
    },
    'mains',
  );

  await buildSdServices(readRows, shards);

  await shardDataset(
    'sdHydrants',
    (row: z.infer<typeof sdHydrantSchema>) =>
      middleCell(
        asset(
          'hydrant',
          'water',
          'Fire hydrant',
          [
            ['Hydrant', row.fac_seq_num ? String(row.fac_seq_num) : null],
            ['Size', row.size_num ? `${row.size_num} in` : null],
            ['Make', row.make_desc ? sentenceCase(row.make_desc) : null],
            ['Implies', 'A water main nearby, with a branch line to the hydrant'],
          ],
          'sdHydrants',
          row.geometry,
        ),
        point(row),
      ),
    'assets',
  );
  // Inlet and cleanout rims, by the point the storm drains are drawn to.
  const drainRims = new Map<string, number>();
  await shardDataset(
    'sdInlets',
    (row: z.infer<typeof sdInletSchema>) => {
      if (isElevation(row.elevation)) drainRims.set(endKey(point(row)), row.elevation);
      if (row.structure_type !== 'I') return [];
      return middleCell(
        asset(
          'catch-basin',
          'sewer',
          'Storm drain inlet',
          [
            ['Inlet', row.iamfloc],
            ['Where', row.loc_desc],
            [
              'Implies',
              'A pipe from the inlet to the storm drain; San Diego keeps runoff out of its sewers',
            ],
          ],
          'sdInlets',
          row.geometry,
        ),
        point(row),
      );
    },
    'assets',
  );

  const drains = { pipes: 0, measured: 0 };
  await shardDataset(
    'sdStormDrains',
    (row: z.infer<typeof sdStormDrainSchema>) => {
      const paths = row.geometry.paths;
      const first = paths[0]?.[0];
      const last = paths.at(-1)?.at(-1);
      if (!first || !last) return [];
      const sizeIn = stormDrainSizeIn(row.diameter, row.height);
      const depth = stormDrainCover(
        [
          [drainRims.get(endKey(first)), row.from_elev],
          [drainRims.get(endKey(last)), row.to_elev],
        ],
        sizeIn,
      );
      drains.pipes += 1;
      if (depth !== null) drains.measured += 1;
      const main: BuiltMainRow = {
        id: `sdd-${row.objectid}`,
        utility: 'sewer',
        diameter_in: sizeIn,
        material: stormDrainMaterial(row.material, row.drain_conveyance_type),
        installed_year: yearOf(row.install_ye),
        depth_ft: depth,
        use: 'storm',
        source: 'sdStormDrains',
        the_geom: { type: 'MultiLineString', coordinates: paths },
      };
      return everyCell(main, paths);
    },
    'mains',
  );
  drainRims.clear();
  console.log(
    `sdStormDrains: ${drains.pipes.toLocaleString()} pipes, ${drains.measured.toLocaleString()} with a measured depth`,
  );
  await shardDataset(
    'sdLights',
    (row: z.infer<typeof sdLightSchema>) =>
      middleCell(
        asset(
          'street-lamp',
          'electric',
          'Street light',
          [
            ['Pole', row.POLE_TYPE],
            ['Height', row.POLE_HEIGHT_FT ? `${row.POLE_HEIGHT_FT} ft` : null],
            ['Where', row.LOC_DESC],
            ['Implies', 'Fed by underground cable along the curb'],
          ],
          'sdLights',
          row.geometry,
        ),
        point(row),
      ),
    'assets',
  );
  await shardDataset(
    'sdSignals',
    (row: z.infer<typeof sdSignalSchema>) =>
      middleCell(
        asset(
          'traffic-signal',
          'electric',
          row.LOC_DESC?.trim() || 'Traffic signal',
          [['Signal', row.SIGNAL_ID]],
          'sdSignals',
          row.geometry,
        ),
        point(row),
      ),
    'assets',
  );

  return groupSdPermits(
    {
      rightOfWay: [readRows('sdPermits'), readRows('sdPermitsOld')],
      gas: [readRows('sdGasPermits')],
      crews: [readRows('sdCrewPermits')],
    },
    blocks,
    shards,
  );
};

// Owners of the recycled water mains other than the city, in their own names.
const RECYCLED_OWNERS: Record<string, string> = {
  'OTAY MUNICIPAL WATER DIST': 'Otay Water District',
  'CITY OF POWAY': 'City of Poway',
  'PADRE DAM MUNC WATER DIST': 'Padre Dam Municipal Water District',
  'OLIVENHAIN WATER DISTRICT': 'Olivenhain Municipal Water District',
  'OTHER (PRIVATE)': 'Private',
  PRIVATE: 'Private',
};

const sentenceCase = (text: string) => {
  const lower = text.trim().toLowerCase();
  return lower ? `${lower[0]!.toUpperCase()}${lower.slice(1)}` : lower;
};

type PermitRow = z.infer<typeof sdPermitSchema>;
type GasPermitRow = z.infer<typeof sdGasPermitSchema>;

const DAY_MS = 86_400_000;
const dayNumber = (isoDay: string) => Date.parse(`${isoDay}T00:00:00Z`) / DAY_MS;

const anchorOf = (geometry: Geometry) =>
  geometry.type === 'Point'
    ? geometry.coordinates
    : geometry.type === 'LineString'
      ? geometry.coordinates[Math.floor(geometry.coordinates.length / 2)]!
      : null;

/**
 * Groups the right of way permits by block and utility, as the other cities' are, adding buildings'
 * gas service and listing utility crews' traffic control and noise permits as street work.
 * Returns how many permit groups.
 */
const groupSdPermits = async (
  { rightOfWay, gas, crews }: Record<'rightOfWay' | 'gas' | 'crews', AsyncIterable<unknown>[]>,
  blocks: DcBlock[],
  shards: DcBuildTools['shards'],
) => {
  const nearestBlock = createBlockIndex(blocks, SD_MIDDLE);
  const blockByKey = new Map(blocks.map((block) => [block.key, block]));
  const counts = { read: 0, utility: 0, assumed: 0, placeholder: 0, unissued: 0, onBlock: 0 };

  /** Where a permit goes: its block, or its own point; null for the permit office's placeholder. */
  const placeOf = (row: Pick<PermitRow, 'GIS_ADDRESS' | 'GIS_LATITUDE' | 'GIS_LONGITUDE'>) => {
    if (row.GIS_LONGITUDE === null || row.GIS_LATITUDE === null) return null;
    if (PLACEHOLDER.test(row.GIS_ADDRESS?.trim() ?? '')) return null;
    const at: [number, number] = [row.GIS_LONGITUDE, row.GIS_LATITUDE];
    const block = nearestBlock(at, sdPermitStreet(row.GIS_ADDRESS));
    // At the office with its own street nowhere near: the point is the placeholder.
    if (!block && atPermitOffice(at)) return null;
    const geometry: Geometry = block
      ? { type: 'LineString', coordinates: blockByKey.get(block.key)!.path }
      : { type: 'Point', coordinates: at };
    return {
      key: block ? block.key : `${at[0].toFixed(5)},${at[1].toFixed(5)}`,
      geometry,
      onBlock: !!block,
    };
  };

  const groups = new Map<string, { geometry: Geometry; records: Map<string, PermitRecord> }>();
  const addRecord = (place: { key: string; geometry: Geometry }, record: PermitRecord) => {
    const key = `${record.utility}|sd|${place.key}`;
    const group = groups.get(key) ?? { geometry: place.geometry, records: new Map() };
    group.records.set(record.permitNumber, record);
    groups.set(key, group);
  };
  // Each company's digs by block, as days, to tell a crew's lane closure for one from other work.
  const digDays = new Map<string, number[]>();

  for (const rows of rightOfWay)
    for await (const raw of rows) {
      const row = raw as PermitRow;
      counts.read += 1;
      const scope = row.PROJECT_SCOPE ? decodeEntities(row.PROJECT_SCOPE) : null;
      const works = classifySdPermit(
        row.APPROVAL_PERMIT_HOLDER ? decodeEntities(row.APPROVAL_PERMIT_HOLDER) : null,
        row.PROJECT_TITLE ? decodeEntities(row.PROJECT_TITLE) : null,
        scope,
        row.APPROVAL_TYPE,
      );
      if (!works.length || row.GIS_LONGITUDE === null || row.GIS_LATITUDE === null) continue;
      const place = placeOf(row);
      if (!place) {
        counts.placeholder += 1;
        continue;
      }
      const dates = sdPermitDates(row);
      if (!dates) {
        counts.unissued += 1;
        continue;
      }
      counts.utility += 1;
      if (place.onBlock) counts.onBlock += 1;
      for (const work of works) {
        if (work.assumed) counts.assumed += 1;
        const days = digDays.get(`${place.key}|${work.owner}`) ?? [];
        days.push(dayNumber(dates.issued!));
        digDays.set(`${place.key}|${work.owner}`, days);
        addRecord(place, {
          permitNumber: row.APPROVAL_ID,
          utility: work.utility,
          type: work.assumed
            ? 'Right of way permit, gas or electric not stated'
            : 'Right of way permit',
          permittee: work.owner,
          ...dates,
          status: row.APPROVAL_STATUS?.trim() || undefined,
          street: withoutLeadingZeros(row.GIS_ADDRESS?.split(',')[0]?.trim() ?? ''),
          // The scope can open with the planning area and zoning; it's kept as written, less
          // any phone number or email.
          purpose: scope
            ? scrubPurpose(scope.replace(/\s+/g, ' ').trim()).slice(0, PURPOSE_CHARS) || undefined
            : undefined,
          locationNote: undefined,
          mentionsMain: /\bmain\b/i.test(scope ?? ''),
          dataset: 'sdPermits',
        });
      }
    }

  // A building with gas service fronts SDG&E's main. The permit opens no street, so it counts as
  // no dig and stands in only where the block has no gas digs of its own (permitGroupFeature).
  const gasCounts = { read: 0, kept: 0, notGas: 0, noPlace: 0 };
  for (const rows of gas)
    for await (const raw of rows) {
      const row = raw as GasPermitRow;
      gasCounts.read += 1;
      const text = [row.PROJECT_TITLE, row.PROJECT_SCOPE, row.APPROVAL_SCOPE]
        .map((part) => (part ? decodeEntities(part) : ''))
        .join(' ');
      if (!namesGasService(text)) {
        gasCounts.notGas += 1;
        continue;
      }
      const dates = sdPermitDates(row);
      const place = dates && placeOf(row);
      if (!place) {
        gasCounts.noPlace += 1;
        continue;
      }
      gasCounts.kept += 1;
      addRecord(place, {
        permitNumber: row.APPROVAL_ID,
        utility: 'gas',
        type: SD_GAS_SERVICE_TYPE,
        permittee: BUILDING_PERMIT_HOLDER,
        ...dates,
        status: row.APPROVAL_STATUS?.trim() || undefined,
        street: sdHundredBlock(row.GIS_ADDRESS),
        locationNote: undefined,
        mentionsMain: false,
        dataset: 'sdPermits',
        noOpening: true,
      });
    }

  for (const [key, { geometry, records }] of groups) {
    const anchor = anchorOf(geometry);
    if (!anchor) continue;
    await shards.add(
      gridCellOf(anchor).key,
      'permitGroups',
      permitGroupFeature(key, geometry, [...records.values()]),
    );
  }

  // Utility crews' lane closures and night work: who worked on the block and when, but not which
  // utility, where in the street, or whether anything was dug, so they're street work, never a
  // line. One near a dig the same company has on the block is that dig's, and is left out.
  const crewCounts = { read: 0, kept: 0, notUtility: 0, sameDig: 0, noPlace: 0 };
  const crewGroups = new Map<string, { geometry: Geometry; records: WorkRecord[] }>();
  for (const rows of crews)
    for await (const raw of rows) {
      const row = raw as PermitRow;
      crewCounts.read += 1;
      const owner = sdCrewOwner(
        row.APPROVAL_PERMIT_HOLDER ? decodeEntities(row.APPROVAL_PERMIT_HOLDER) : null,
      );
      if (!owner) {
        crewCounts.notUtility += 1;
        continue;
      }
      const dates = sdPermitDates(row);
      const place = dates && placeOf(row);
      if (!place) {
        crewCounts.noPlace += 1;
        continue;
      }
      const day = dayNumber(dates.issued!);
      if (
        digDays.get(`${place.key}|${owner}`)?.some((dig) => Math.abs(dig - day) <= SAME_DIG_DAYS)
      ) {
        crewCounts.sameDig += 1;
        continue;
      }
      crewCounts.kept += 1;
      const group = crewGroups.get(place.key) ?? { geometry: place.geometry, records: [] };
      group.records.push({
        permitNumber: row.APPROVAL_ID,
        type: row.APPROVAL_TYPE?.trim() || 'Traffic Control Permit',
        permittee: owner,
        ...dates,
        status: row.APPROVAL_STATUS?.trim() || undefined,
        street: withoutLeadingZeros(row.GIS_ADDRESS?.split(',')[0]?.trim() ?? ''),
        purpose: undefined,
        locationNote: undefined,
        dataset: 'sdPermits',
        work: 'other',
      });
      crewGroups.set(place.key, group);
    }
  for (const [key, { geometry, records }] of crewGroups) {
    records.sort(byPermitDayDesc);
    const years = records.map((record) => Number(record.issued!.slice(0, 4)));
    const anchor = anchorOf(geometry);
    if (!anchor) continue;
    const feature: Feature<Geometry, WorkGroupProperties> = {
      type: 'Feature',
      geometry,
      properties: {
        key: `work|sd|${key}`,
        count: records.length,
        firstYear: Math.min(...years),
        lastYear: Math.max(...years),
        permits: records,
        geometryKind: geometry.type.includes('Line') ? 'segment' : 'point',
      },
    };
    await shards.add(gridCellOf(anchor).key, 'workGroups', feature);
  }

  console.log(
    `sdPermits: ${counts.utility.toLocaleString()} utility dig records of ${counts.read.toLocaleString()}, ${counts.assumed.toLocaleString()} SDG&E filed as electric without saying, ${counts.placeholder.toLocaleString()} on the permit office's placeholder address, ${counts.unissued.toLocaleString()} never issued, ${counts.onBlock.toLocaleString()} on a block, ${groups.size.toLocaleString()} groups`,
  );
  console.log(
    `sdGasPermits: ${gasCounts.kept.toLocaleString()} building permits naming gas service of ${gasCounts.read.toLocaleString()} (${gasCounts.notGas.toLocaleString()} gas that isn't SDG&E's, ${gasCounts.noPlace.toLocaleString()} unissued or unplaced)`,
  );
  console.log(
    `sdCrewPermits: ${crewCounts.kept.toLocaleString()} utility crews' traffic control and noise permits of ${crewCounts.read.toLocaleString()} (${crewCounts.notUtility.toLocaleString()} not a utility's, ${crewCounts.sameDig.toLocaleString()} beside the same company's dig, ${crewCounts.noPlace.toLocaleString()} unissued or unplaced), in ${crewGroups.size.toLocaleString()} street work groups`,
  );
  return groups.size;
};
