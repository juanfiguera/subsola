import { z } from 'zod';
import { REGIONS, type RegionId } from '../src/regions';
import {
  buildCityShards,
  buildNycPermitShards,
  finishNycShards,
  type CityShards,
  type NycPermitShards,
} from './cityShards';
import { writeCells } from './writeCells';

const regionIds = REGIONS.map((region) => region.id) as [RegionId, ...RegionId[]];

/**
 * build-cells in pieces a worker process can take: one city's shards (New York's layers only),
 * New York's permits, putting New York's two together, or the cell files for some of the shards.
 * `startedAt` is the build's start, so every process logs time since the same moment.
 */
export const buildTaskSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('city'), city: z.enum(regionIds), startedAt: z.number() }),
  z.object({ kind: z.literal('nycPermits'), startedAt: z.number() }),
  z.object({
    kind: z.literal('nycFinish'),
    layerKeys: z.array(z.string()),
    permitKeys: z.array(z.string()),
  }),
  z.object({ kind: z.literal('cells'), keys: z.array(z.string()) }),
]);

export type BuildTask = z.infer<typeof buildTaskSchema>;

const countsSchema = z.object({
  read: z.number(),
  rejected: z.number(),
  cells: z.number(),
  placed: z.number(),
});

const permitTalliesSchema = z.record(
  z.string(),
  z.object({ utilityRows: z.number(), withGeometry: z.number(), placed: z.number() }),
);
const workTalliesSchema = z.record(z.string(), z.object({ rows: z.number(), placed: z.number() }));

const cityShardsSchema = z.object({
  datasets: z.record(z.string(), countsSchema),
  permits: permitTalliesSchema,
  work: workTalliesSchema,
  groupCount: z.number(),
  osmPlaced: z.number(),
  keys: z.array(z.string()),
}) satisfies z.ZodType<CityShards>;

const nycPermitShardsSchema = z.object({
  permits: permitTalliesSchema,
  work: workTalliesSchema,
  groupCount: z.number(),
  keys: z.array(z.string()),
}) satisfies z.ZodType<NycPermitShards>;

const cellSizeSchema = z.tuple([z.string(), z.number(), z.number().nullable()]);

export const buildResultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('city'), shards: cityShardsSchema }),
  z.object({ kind: z.literal('nycPermits'), shards: nycPermitShardsSchema }),
  z.object({ kind: z.literal('nycFinish'), osmPlaced: z.number(), keys: z.array(z.string()) }),
  z.object({ kind: z.literal('cells'), sizes: z.array(cellSizeSchema) }),
]);

export type BuildResult = z.infer<typeof buildResultSchema>;

export const runBuildTask = async (task: BuildTask): Promise<BuildResult> => {
  switch (task.kind) {
    case 'city':
      return { kind: 'city', shards: await buildCityShards(task.city, task.startedAt) };
    case 'nycPermits':
      return { kind: 'nycPermits', shards: await buildNycPermitShards(task.startedAt) };
    case 'nycFinish':
      return { kind: 'nycFinish', ...(await finishNycShards(task.layerKeys, task.permitKeys)) };
    case 'cells':
      return { kind: 'cells', sizes: await writeCells(task.keys) };
  }
};
