import { z } from 'zod';
import { SOURCES, type SourceKey } from '../../src/sources/catalog';
import type { DatasetSpec } from '../datasets';
import { esriLine, esriPoint, esriPolygon } from '../dc/datasets';
import { holderCase } from './permits';

/**
 * The City of Miami's Public Works permits and storm structures, and Miami-Dade County's layers
 * for the rest: the city's boundary, streets, buildings, stormwater lines, street lights, signals
 * and WASD's service line inventory. Attributes plus an Esri JSON shape in degrees. See
 * docs/regions/mia.md.
 */

const text = z.string().nullish();
const number = z.number().nullish();

/** The city with a little margin, Little River down to Coconut Grove and out to Virginia Key. */
export const MIA_BOUNDS: [number, number, number, number] = [-80.33, 25.7, -80.13, 25.86];

/**
 * One row per permit and kind of work, as the city's server groups them. The holder is the code of
 * the known utility the permit's contacts name (MIA_HOLDERS), never the company itself; the
 * contacts' names, titles, phones, emails and addresses are never asked for.
 */
export const miaPermitSchema = z.object({
  PermitApplicationNumber: text,
  WorkType: text,
  PermitStatus: text,
  ProjectAddress: text,
  issued: number,
  created: number,
  effective: number,
  expires: number,
  x: number,
  y: number,
  holder: number,
});

export type MiaPermitRow = z.infer<typeof miaPermitSchema>;

const permitStatistics: NonNullable<NonNullable<DatasetSpec['arcgis']>['statistics']> = {
  groupBy: ['PermitApplicationNumber', 'WorkType', 'PermitStatus', 'ProjectAddress'],
  out: [
    { type: 'min', field: 'IssuedDate', as: 'issued' },
    { type: 'min', field: 'CreatedDate', as: 'created' },
    { type: 'min', field: 'EffectiveDate', as: 'effective' },
    { type: 'max', field: 'ExpirationDate', as: 'expires' },
    { type: 'avg', field: 'POINT_X', as: 'x' },
    { type: 'avg', field: 'POINT_Y', as: 'y' },
    { type: 'max', field: holderCase(), as: 'holder' },
  ],
};

// The shapes the city draws for each permit, by application number. The editors' names are never
// asked for.
const shapeFields = {
  OBJECTID: z.number(),
  APPID: text,
  PermitType: number,
  created_date: number,
};
export const miaPermitLineSchema = z.object({ ...shapeFields, geometry: esriLine });
export const miaPermitAreaSchema = z.object({ ...shapeFields, geometry: esriPolygon });

export const miaBoundarySchema = z.object({ NAME: text, geometry: esriPolygon });

export const miaStreetSchema = z.object({
  OBJECTID: z.number(),
  PRE_DIR: text,
  ST_NAME: text,
  ST_TYPE: text,
  SUF_DIR: text,
  SNAME: text,
  L_ADD_FROM: number,
  L_ADD_TO: number,
  R_ADD_FROM: number,
  R_ADD_TO: number,
  CLASS: text,
  geometry: esriLine,
});

export const miaPolygonSchema = z.object({ geometry: esriPolygon });

// The county files these as text, often a single space.
export const miaStormLineSchema = z.object({
  OBJECTID: z.number(),
  DIAMETER: text,
  MATERIAL: text,
  geometry: esriLine,
});

// The city's storm structures, with the depth its crews and plans record. Never the editors,
// inspection notes or the address the structure is filed nearest.
export const miaStructureSchema = z.object({
  OBJECTID: z.number(),
  FACILITYID: text,
  DEPTH: number,
  OWNEDBY: text,
  LIFECYCLESTATUS: text,
  geometry: esriPoint,
});

// Never the FPL account or meter numbers the layer also carries.
export const miaLightSchema = z.object({
  OBJECTID: z.number(),
  POLETYPE: text,
  POLHEIGHT: number,
  OWNED: text,
  geometry: esriPoint,
});

export const miaSignalSchema = z.object({
  OBJECTID: z.number(),
  INTRSECTN: text,
  ASSETTYPE: number,
  geometry: esriPoint,
});

// The address and each side's material; never the account, premise, service point, meter or folio
// numbers, which tie a line to a customer.
export const miaServiceSchema = z.object({
  OBJECTID: z.number(),
  ADDRESS: text,
  LCRR_Publ_Mat: text,
  LCRR_Prvt_Mat: text,
  geometry: esriPoint,
});

const layer = (
  name: SourceKey,
  schema: z.ZodObject,
  {
    where,
    within,
    pageRows = 2000,
    optional = true,
    byId = true,
  }: {
    where?: string;
    within?: [number, number, number, number];
    pageRows?: number;
    optional?: boolean;
    byId?: boolean;
  } = {},
): DatasetSpec => ({
  name,
  id: SOURCES[name].id,
  schema,
  select: Object.keys(schema.shape)
    .filter((field) => field !== 'geometry')
    .join(','),
  pageRows,
  arcgis: {
    layer: SOURCES[name].id,
    orderBy: 'OBJECTID',
    where,
    within,
    geometry: 'geometry' in schema.shape,
    byId,
  },
  optional,
});

// The permits that can be a utility's: the city files UP and DR permits as "Utility (UP)".
const PERMITS = "PermitType = 'Utility (UP)'";
// Utility (1) and drainage (2) permits; the rest are right of way closures, sidewalk cafes,
// newsracks, banners and pay phones. The points layer holds only those, so it isn't read.
const SHAPES = 'PermitType IN (1, 2)';
// Public streets in the city: not the expressways (class 1) or their ramps (class 0).
const STREETS =
  "(LMUNIC_NAME = 'MIAMI' OR RMUNIC_NAME = 'MIAMI') AND CLASS NOT IN ('0','1') AND SNAME <> ''";
// Lights and signals standing, not planned or taken out.
const SIGNALS = 'ASSETTYPE IN (1, 3, 4) AND CNSTRSTAT IN (3, 4)';

export const MIA_DATASETS: DatasetSpec[] = [
  // About 190,000 rows from October 2018 until the city stopped updating the table on 2026-09-01,
  // grouped on the server to a row per permit and kind of work.
  {
    ...layer('miaPermits', miaPermitSchema, { where: PERMITS, optional: false }),
    // Not an outFields list: the groups and statistics asked for, so a change starts over.
    select: JSON.stringify(permitStatistics),
    arcgis: {
      layer: SOURCES.miaPermits.id,
      orderBy: 'OBJECTID',
      where: PERMITS,
      byId: true,
      statistics: permitStatistics,
    },
  },
  // The layers below are paged by offset: their ids run far past their rows (the permit lines'
  // 18,780 rows span about a million ids, the county's footprints the whole county), so paging by
  // id asked for hundreds of near-empty pages.
  layer('miaPermitLines', miaPermitLineSchema, { where: SHAPES, optional: false, byId: false }),
  layer('miaPermitAreas', miaPermitAreaSchema, { where: SHAPES, byId: false }),
  layer('miaBoundary', miaBoundarySchema, { where: "NAME = 'MIAMI'", optional: false }),
  layer('miaStreets', miaStreetSchema, { where: STREETS, optional: false }),
  // The county's footprints, read within the city's box; the build keeps those in the city.
  layer('miaBuildings', miaPolygonSchema, { within: MIA_BOUNDS, byId: false }),
  layer('miaStormDrains', miaStormLineSchema, {
    where: "MUNIC_NAME = 'MIAMI' AND TYPE IN ('PIPE','SLAB COVERED TRENCH','GRATE CHANNEL')",
    byId: false,
  }),
  layer('miaInlets', miaStructureSchema, { within: MIA_BOUNDS, byId: false }),
  layer('miaStormManholes', miaStructureSchema, { within: MIA_BOUNDS, byId: false }),
  layer('miaLights', miaLightSchema, { within: MIA_BOUNDS, byId: false }),
  layer('miaSignals', miaSignalSchema, { where: SIGNALS, within: MIA_BOUNDS, byId: false }),
  layer('miaServiceLines', miaServiceSchema, { within: MIA_BOUNDS, byId: false }),
];
