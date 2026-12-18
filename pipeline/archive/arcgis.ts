import { z } from 'zod';
import { retrying } from './store';

/**
 * Pages through every row of an ArcGIS layer for the nightly snapshots. Only the allowlisted fields are requested, so the rest never leave the city's
 * server, and a run throws rather than write a partial night.
 */

// Rows asked for by id in one request: short enough for a URL, well under every layer's cap.
const IDS_PER_REQUEST = 500;
const REQUEST_TIMEOUT_MS = 120_000;

const errorSchema = z.object({ error: z.object({ code: z.number(), message: z.string() }) });
const idsSchema = z.object({
  objectIdFieldName: z.string(),
  objectIds: z.array(z.number()).nullable(),
});
// Salt Lake City writes "NaN" for a permit it couldn't geocode: no point, not a bad answer.
const coordinate = z.union([z.number(), z.literal('NaN').transform(() => undefined)]).optional();
const featuresSchema = z.object({
  features: z.array(
    z.object({
      attributes: z.record(z.string(), z.unknown()),
      geometry: z
        .object({
          x: coordinate,
          y: coordinate,
          paths: z.array(z.array(z.array(z.number()))).optional(),
          rings: z.array(z.array(z.array(z.number()))).optional(),
        })
        .nullish(),
    }),
  ),
});
export type ArcgisFeature = z.infer<typeof featuresSchema>['features'][number];

/** An ArcGIS query. A busy server answers 200 with the error in the body, so that is checked. */
const query = async <T extends z.ZodType>(
  layer: string,
  params: Record<string, string>,
  schema: T,
): Promise<z.infer<T>> => {
  const url = `${layer}/query`;
  // Posted: 500 ids make a URL longer than ArcGIS Online serves (it answers 404).
  const body = new URLSearchParams({ where: '1=1', f: 'json', ...params });
  const res = await retrying('ArcGIS query', () =>
    fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
  );
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const answer: unknown = await res.json();
  const failed = errorSchema.safeParse(answer);
  if (failed.success)
    throw new Error(`${url}: ArcGIS error ${failed.data.error.code} ${failed.data.error.message}`);
  return schema.parse(answer);
};

export const roundDegrees = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

const idsOf = async (url: string) => {
  const { objectIdFieldName, objectIds } = await query(url, { returnIdsOnly: 'true' }, idsSchema);
  return { idField: objectIdFieldName, ids: [...(objectIds ?? [])].sort((a, b) => a - b) };
};

const sameIds = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/**
 * Every feature of a layer with only `fields` asked for, in WGS84. It lists the layer's ids, reads
 * the rows by id, and lists the ids again: a night is written only when the rows are exactly the
 * ids listed and the list didn't change meanwhile. Paging by offset can't promise that: a row
 * removed and another added mid-run leave the count the same while the offsets shift past a row
 * that never left. Throws otherwise, so the night is skipped rather than written short.
 */
export const fetchLayer = async (
  label: string,
  url: string,
  fields: readonly string[],
): Promise<ArcgisFeature[]> => {
  const { idField, ids } = await idsOf(url);
  const features: ArcgisFeature[] = [];
  const seen = new Set<number>();
  for (let start = 0; start < ids.length; start += IDS_PER_REQUEST) {
    const batch = ids.slice(start, start + IDS_PER_REQUEST);
    const page = await query(
      url,
      {
        objectIds: batch.join(','),
        outFields: [...new Set([idField, ...fields])].join(','),
        outSR: '4326',
      },
      featuresSchema,
    );
    for (const feature of page.features) {
      const id = feature.attributes[idField];
      if (typeof id === 'number') seen.add(id);
      features.push(feature);
    }
  }
  const after = await idsOf(url);
  const missing = ids.filter((id) => !seen.has(id)).length;
  if (missing > 0 || features.length !== ids.length || !sameIds(ids, after.ids))
    throw new Error(
      `${label}: listed ${ids.length} ids, read ${features.length} rows (${missing} missing), ${after.ids.length} ids after`,
    );
  return features;
};
