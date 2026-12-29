import { z } from 'zod';
import { readGzipJson } from './gzipJson';
import type { Feature, Geometry } from 'geojson';
import type { GridCell } from '../grid';
import type { PermitGroupProperties } from './permits';
import type { WorkGroupProperties } from './work';
import { builtStreetRowSchema, streetsFromRows, type StreetSegment } from './streets';
import { builtMainRowSchema, mainsFromRows, type SurveyedMain } from './mains';
import { builtServiceLotRowSchema, serviceLotsFromRows, type ServiceLot } from './services';
import {
  connectionPermitsFromRows,
  currentConnectionSchema,
  historicConnectionSchema,
  type ConnectionPermit,
} from './connections';
import {
  buildingSchema,
  builtAssetSchema,
  builtAssetsFromRows,
  builtCatchBasinSchema,
  catchBasinsFromRows,
  curbSchema,
  groundFromRows,
  hydrantSchema,
  hydrantsFromRows,
  linkNycFromRows,
  linkSchema,
  osmAssetsFromElements,
  osmElementSchema,
  polygonSchema,
  type AssetFeature,
} from './assets';
import { elevationSchema, spotsFromRows, type Spot } from './elevations';
import { outfallSchema, outfallsFromRows } from './outfalls';
import { conEdStructureSchema, conEdStructuresFromRows } from './conEd';
import { isPaused } from './catalog';
import {
  accessibleSignalSchema,
  exclusiveSignalSchema,
  lpiSignalSchema,
  signalsFromRows,
} from './signals';
import { withholdSensitive } from './sensitive';
import {
  readThinPermitLayers,
  textTablesSchema,
  thinPermitGroupsSchema,
  thinWorkGroupsSchema,
} from './cellPermits';

/**
 * One cell of the citywide build: the rows the app would have fetched live for that ground, with
 * permits already grouped by block. Written by pipeline/build.ts.
 */
const layers = {
  key: z.string(),
  centerline: z.array(builtStreetRowSchema).default([]),
  curbs: z.array(curbSchema).default([]),
  roadbed: z.array(polygonSchema).default([]),
  sidewalks: z.array(polygonSchema).default([]),
  buildings: z.array(buildingSchema).default([]),
  serviceLines: z.array(builtServiceLotRowSchema).default([]),
  mains: z.array(builtMainRowSchema).default([]),
  connectionPermits: z.array(currentConnectionSchema).default([]),
  connectionPermitsHistoric: z.array(historicConnectionSchema).default([]),
  hydrants: z.array(hydrantSchema).default([]),
  catchBasins: z.array(builtCatchBasinSchema).default([]),
  linkNyc: z.array(linkSchema).default([]),
  signalsLpi: z.array(lpiSignalSchema).default([]),
  signalsAccessible: z.array(accessibleSignalSchema).default([]),
  signalsExclusive: z.array(exclusiveSignalSchema).default([]),
  osm: z.array(osmElementSchema).default([]),
  elevations: z.array(elevationSchema).default([]),
  outfalls: z.array(outfallSchema).default([]),
  conEdStructures: z.array(conEdStructureSchema).default([]),
  assets: z.array(builtAssetSchema).default([]),
};

const groupOutline = z.object({
  type: z.literal('Feature'),
  geometry: z.object({ type: z.string() }).loose(),
  properties: z.object({ key: z.string(), permits: z.array(z.unknown()) }).loose(),
});

/** Format 1: every permit whole, as written until the detail split. Still read while cached. */
const fullBundleSchema = z.object({
  v: z.literal(1),
  ...layers,
  // Built by the same groupPermits the live path uses; only the outline is checked here.
  permitGroups: z.array(groupOutline).default([]),
  // NYC's non-utility street openings, by block (workGroups.ts). Absent from older cells.
  workGroups: z.array(groupOutline).default([]),
});

/** Format 2: permits as rows (cellPermits.ts), their free text in a detail file (cellDetail.ts). */
const thinBundleSchema = z.object({
  v: z.literal(2),
  ...layers,
  text: textTablesSchema.prefault({}),
  permitGroups: thinPermitGroupsSchema,
  workGroups: thinWorkGroupsSchema,
  /** The hash of the cell's detail file; absent when no permit here has a purpose or status. */
  detail: z.string().optional(),
});

const bundleSchema = z.discriminatedUnion('v', [fullBundleSchema, thinBundleSchema]);

type Bundle = z.infer<typeof bundleSchema>;

const permitLayersOf = (bundle: Bundle, cell: GridCell) => {
  if (bundle.v === 1)
    return {
      permitGroups: bundle.permitGroups as unknown as Feature<Geometry, PermitGroupProperties>[],
      workGroups: bundle.workGroups as unknown as Feature<Geometry, WorkGroupProperties>[],
    };
  return readThinPermitLayers(
    cell.key,
    bundle.text,
    bundle.permitGroups,
    bundle.workGroups,
    bundle.detail === undefined ? undefined : { cell: cell.key, hash: bundle.detail },
  );
};

export interface CellData {
  streets: StreetSegment[];
  ground: ReturnType<typeof groundFromRows>;
  permitGroups: Feature<Geometry, PermitGroupProperties>[];
  workGroups: Feature<Geometry, WorkGroupProperties>[];
  serviceLots: ServiceLot[];
  mains: SurveyedMain[];
  connectionPermits: Map<string, ConnectionPermit[]>;
  assets: AssetFeature[];
  spots: Spot[];
}

const indexSchema = z.object({
  v: z.literal(1),
  builtAt: z.string(),
  /** Whether the cells carry OpenStreetMap's manholes, lamps and signals from Geofabrik's extract. */
  osm: z.boolean().default(false),
  cells: z.record(z.string(), z.number()),
});

export type CellIndex = z.infer<typeof indexSchema>;

export const fetchOk = async (url: string, signal?: AbortSignal, fetcher: typeof fetch = fetch) => {
  const res = await fetcher(url, { signal });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res;
};

export const fetchCellIndex = async (
  baseUrl: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<CellIndex> =>
  indexSchema.parse(await (await fetchOk(`${baseUrl}/index.json`, signal, fetcher)).json());

export const cellUrl = (baseUrl: string, cell: GridCell) => `${baseUrl}/${cell.key}.json.gz`;

/** A cell from its file, once fetched; a caller can download several and read them in turn. */
export const readCell = async (res: Response, cell: GridCell): Promise<CellData> => {
  const bundle = bundleSchema.parse(await readGzipJson(res));
  const { permitGroups, workGroups } = permitLayersOf(bundle, cell);
  // Cells built before a source was paused still carry it until the next build replaces them.
  return {
    streets: streetsFromRows(bundle.centerline),
    ground: groundFromRows(bundle),
    permitGroups: withholdSensitive(permitGroups),
    workGroups: withholdSensitive(workGroups),
    serviceLots: serviceLotsFromRows(bundle.serviceLines).filter((lot) => !isPaused(lot.source)),
    mains: mainsFromRows(bundle.mains).filter((main) => !isPaused(main.source)),
    connectionPermits: connectionPermitsFromRows(
      bundle.connectionPermits,
      bundle.connectionPermitsHistoric,
    ),
    assets: [
      ...hydrantsFromRows(bundle.hydrants),
      ...catchBasinsFromRows(bundle.catchBasins),
      ...linkNycFromRows(bundle.linkNyc),
      ...signalsFromRows(bundle),
      ...osmAssetsFromElements(bundle.osm),
      ...outfallsFromRows(bundle.outfalls),
      ...conEdStructuresFromRows(bundle.conEdStructures),
      ...builtAssetsFromRows(bundle.assets),
    ].filter((asset) => !isPaused(asset.properties.sourceKey)),
    spots: spotsFromRows(bundle.elevations),
  };
};

export const fetchCell = async (
  baseUrl: string,
  cell: GridCell,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<CellData> => readCell(await fetchOk(cellUrl(baseUrl, cell), signal, fetcher), cell);

/**
 * A cell read without the index: null when the build has no file for it. The bucket holds the
 * cells the index lists and no others (pipeline/upload.ts removes the rest), so a 404 means the
 * same as a key missing from the index, and the address can load before the index arrives.
 */
export const fetchCellIfBuilt = async (
  baseUrl: string,
  cell: GridCell,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<CellData | null> => {
  const url = cellUrl(baseUrl, cell);
  const res = await fetcher(url, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return readCell(res, cell);
};
