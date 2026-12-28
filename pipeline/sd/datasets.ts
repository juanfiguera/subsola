import { z } from 'zod';
import { SOURCES, type SourceKey } from '../../src/sources/catalog';
import type { DatasetSpec } from '../datasets';
import { esriLine, esriPoint, esriPolygon } from '../dc/datasets';
import { SD_BUILDING_TYPES } from './permits';

/**
 * The City of San Diego's permits from its open data portal, its street layers on
 * webmaps.sandiego.gov, and its utilities' layers as SanGIS publishes them on geo.sandag.org:
 * attributes plus an Esri JSON shape in degrees. See docs/regions/sd.md.
 */

const text = z.string().nullish();
const number = z.number().nullish();
// Ids come as numbers in some layers and text in others.
const code = z.union([z.string(), z.number()]).nullish();

/** The city's outer box, for SanGIS layers that cover the whole county. */
export const SD_BOUNDS: [number, number, number, number] = [-117.29, 32.53, -116.9, 33.12];

// The portal's CSV gives every value as text: dates as 2025-06-03, read as midnight UTC as the
// map server gave them, and the point in degrees, where 0 stands for none.
const csvDate = text.transform((value) => {
  const millis = value ? Date.parse(value) : NaN;
  return Number.isFinite(millis) ? millis : null;
});
const csvDegrees = text.transform((value) => {
  const degrees = value ? Number(value) : NaN;
  return Number.isFinite(degrees) && degrees !== 0 ? degrees : null;
});

// The holder is read only for a company's name; a person's name is never kept.
export const sdPermitSchema = z.object({
  APPROVAL_ID: z.string(),
  APPROVAL_TYPE: text,
  APPROVAL_STATUS: text,
  APPROVAL_PERMIT_HOLDER: text,
  PROJECT_TITLE: text,
  PROJECT_SCOPE: text,
  APPROVAL_ISSUE_DATE: csvDate,
  APPROVAL_EXPIRE_DATE: csvDate,
  APPROVAL_CLOSE_DATE: csvDate,
  GIS_ADDRESS: text,
  GIS_LATITUDE: csvDegrees,
  GIS_LONGITUDE: csvDegrees,
});

// The right of way's width in feet (0 or blank when not recorded), whether the city holds it as a
// dedicated public street (D) or it is private (P) and others, its class (5 is a local street),
// and when the segment was added to SanGIS's road base (its first load is dated 1980-04-01).
export const sdStreetSchema = z.object({
  roadsegid: number,
  rd30full: text,
  rightway: number,
  dedstat: text,
  segclass: text,
  addsegdt: number,
  geometry: esriLine,
});

/**
 * Lots grouped on the server by the road segment they front and the map that created them: how
 * many lots, and the map's recording date (blank for many maps, old and new). Only the map type,
 * number and date are asked for; never the editors' ids or the parcels' owners.
 */
export const sdLotSchema = z.object({
  roadsegid: number,
  mapnum: text,
  maptype: text,
  recorded: number,
  lots: z.number(),
});

const lotStatistics: NonNullable<NonNullable<DatasetSpec['arcgis']>['statistics']> = {
  groupBy: ['roadsegid', 'mapnum', 'maptype'],
  out: [
    { type: 'max', field: 'recdate', as: 'recorded' },
    { type: 'count', field: 'objectid', as: 'lots' },
  ],
};
const LOTS_ON_STREETS = 'roadsegid IS NOT NULL';

export const sdPolygonSchema = z.object({ geometry: esriPolygon });

export const sdManholeSchema = z.object({
  fac_seq_num: number,
  rim_elev_qty: number,
  invert_elev_qty: number,
  depth_qty: number,
  manhl_typ_desc: text,
  geometry: esriPoint,
});

export const sdSewerSchema = z.object({
  objectid: z.number(),
  size_num: number,
  matl_desc: text,
  main_typ_desc: text,
  upstrm_invert_elev_qty: number,
  dnstreamie: number,
  upstrm_fac_seq_num: code,
  dnstrm_fac_seq_num: code,
  inst_dt: number,
  geometry: esriLine,
});

export const sdWaterMainSchema = z.object({
  objectid: z.number(),
  insd_diam_size_num: number,
  materiald: text,
  pipetyped: text,
  inst_dt: number,
  geometry: esriLine,
});

export const sdHydrantSchema = z.object({
  fac_seq_num: number,
  size_num: number,
  make_desc: text,
  geometry: esriPoint,
});

// Inlets and cleanouts; their elevation is the rim, which gives the storm drains their depth.
export const sdInletSchema = z.object({
  iamfloc: text,
  structure_type: text,
  elevation: number,
  loc_desc: text,
  geometry: esriPoint,
});

// Inverts at each end, in feet; sizes in inches. A box culvert has a width and height instead
// of a diameter.
export const sdStormDrainSchema = z.object({
  objectid: z.number(),
  drain_conveyance_type: text,
  material: text,
  diameter: number,
  height: number,
  from_elev: number,
  to_elev: number,
  install_ye: number,
  geometry: esriLine,
});

export const sdRecycledMainSchema = z.object({
  objectid: z.number(),
  insd_diam_size_num: number,
  materiald: text,
  pipetyped: text,
  ownrshipd: text,
  inst_dt: number,
  geometry: esriLine,
});

// Location, material and how each side is known; never the account, meter or notes fields,
// which can name the people who live there.
export const sdServiceSchema = z.object({
  OBJECTID: z.number(),
  address: text,
  APN: text,
  utilmaterial: text,
  utilstatus: number,
  utilsource: text,
  utilverifmethod: text,
  custmaterial: text,
  custstatus: number,
  custsource: text,
  custverifmethod: text,
  bothsidesstatus: text,
  geometry: esriPoint,
});

export const sdLightSchema = z.object({
  POLE_TYPE: text,
  POLE_HEIGHT_FT: z.union([z.string(), z.number()]).nullish(),
  LOC_DESC: text,
  geometry: esriPoint,
});
export const sdSignalSchema = z.object({ SIGNAL_ID: text, LOC_DESC: text, geometry: esriPoint });

const layer = (
  name: SourceKey,
  schema: z.ZodObject,
  orderBy: string,
  {
    where,
    within,
    pageRows = 2000,
    optional = true,
  }: {
    where?: string;
    within?: [number, number, number, number];
    pageRows?: number;
    optional?: boolean;
  } = {},
): DatasetSpec => ({
  name,
  id: SOURCES[name].id,
  schema,
  select: Object.keys(schema.shape)
    .filter((field) => field !== 'geometry')
    .join(','),
  pageRows,
  arcgis: { layer: SOURCES[name].id, orderBy, where, within, geometry: true, byId: true },
  optional,
});

// Building permits are read only for whether they name gas service, and where: never the holder,
// who is usually the owner of the house.
export const sdGasPermitSchema = sdPermitSchema
  .omit({ APPROVAL_PERMIT_HOLDER: true })
  .extend({ APPROVAL_SCOPE: text });

/** Permits cut from the portal's one CSV of every issued approval; every set comes from it. */
const approvals = (
  name: SourceKey,
  match: Record<string, RegExp>,
  { schema = sdPermitSchema, optional = false }: { schema?: z.ZodObject; optional?: boolean } = {},
): DatasetSpec => ({
  name,
  id: SOURCES[name].id,
  schema,
  select: Object.keys(schema.shape).join(','),
  pageRows: 5000,
  csv: { url: SOURCES[name].id, match },
  optional,
});

// Construction permits in the street. Traffic control permits are read on their own, as street
// work: they're often the lane closures for the same digs, and would count each one twice. Accela (2021 on) files them by
// project type; PTS, before it, by approval type alone. A right of way permit that comes with a
// development's grading or mapping is filed under that project's type, "Grading, ROW, Mapping -
// Standalone", though its approval is the same right of way construction permit: 726 of them
// were issued in 2026, many for gas, electric, water and sewer service trenches. The utility is
// read from the permit's text either way, so street work that isn't a utility's is still dropped.
const PERMITS_NOW = {
  PROJECT_TYPE:
    /^(Right of Way - Dry Utilities|Right of Way - Minor - Rapid Review|Grading, ROW, Mapping - Standalone)$/,
  APPROVAL_TYPE: /^Approval - Construction - Right Of Way/,
};
const PERMITS_BEFORE = {
  APPROVAL_TYPE:
    /^(Right Of Way Permit-Const Plan|Right Of Way Permit|Elec\. Utility Undergrnd\. Prgm)$/,
};

export const SD_DATASETS: DatasetSpec[] = [
  approvals('sdPermits', PERMITS_NOW),
  approvals('sdPermitsOld', PERMITS_BEFORE),
  // Lane closures and night work. They have no scope: the holder says whose crew it was.
  approvals(
    'sdCrewPermits',
    { APPROVAL_TYPE: /^(Traffic Control Permit|Construction Noise Permit)$/ },
    { optional: true },
  ),
  approvals(
    'sdGasPermits',
    { APPROVAL_TYPE: SD_BUILDING_TYPES, 'PROJECT_TITLE|PROJECT_SCOPE|APPROVAL_SCOPE': /\bgas\b/i },
    { schema: sdGasPermitSchema, optional: true },
  ),
  layer('sdStreets', sdStreetSchema, 'objectid', {
    where: "ljurisdic = 'SD' OR rjurisdic = 'SD'",
    optional: false,
  }),
  layer('sdBuildings', sdPolygonSchema, 'objectid', { within: SD_BOUNDS }),
  // About 40,000 groups from the county's 525,000 lots, in 11 pages of ids; the lots themselves,
  // with their shapes, would be hundreds of megabytes.
  {
    ...layer('sdLots', sdLotSchema, 'objectid', { pageRows: 50_000 }),
    // Not an outFields list: the groups and statistics asked for, so a change starts over.
    select: JSON.stringify(lotStatistics),
    arcgis: {
      layer: SOURCES.sdLots.id,
      orderBy: 'objectid',
      where: LOTS_ON_STREETS,
      within: SD_BOUNDS,
      byId: true,
      statistics: lotStatistics,
    },
  },
  layer('sdSewerManholes', sdManholeSchema, 'objectid'),
  layer('sdSewers', sdSewerSchema, 'objectid'),
  layer('sdWaterMains', sdWaterMainSchema, 'objectid'),
  layer('sdHydrants', sdHydrantSchema, 'objectid'),
  // I is a storm drain inlet and M a cleanout (manhole); only inlets are drawn, and both give
  // the street's height at the pipe ends. Outlets and headwalls record the invert, not a rim.
  layer('sdInlets', sdInletSchema, 'objectid', { where: "structure_type IN ('I','M')" }),
  // Brow ditches (B) and open channels (C) run on the surface, so they're left out; pipes,
  // boxes, encased and force mains and underdrains stay. Only active ones.
  layer('sdStormDrains', sdStormDrainSchema, 'objectid', {
    where: "drain_conveyance_type NOT IN ('B','C') AND status = 'A'",
  }),
  layer('sdRecycledMains', sdRecycledMainSchema, 'objectid'),
  layer('sdServiceLines', sdServiceSchema, 'OBJECTID'),
  // A is active; I, inactive, isn't drawn.
  layer('sdLights', sdLightSchema, 'OBJECTID', { where: "STATUS = 'A'" }),
  layer('sdSignals', sdSignalSchema, 'OBJECTID', { where: "STATUS = 'A'" }),
];
