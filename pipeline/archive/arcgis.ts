import { z } from 'zod';
import { retrying } from './store';

/**
 * Pages through every row of an ArcGIS layer for the nightly snapshots (Boston, San Antonio,
 * Philadelphia). Only the allowlisted fields are requested, so the rest never leave the city's
 * server, and a run throws rather than write a partial night.
 */

// Every layer archived so far allows 2,000 a page.
const PAGE_ROWS = 2_000;
const REQUEST_TIMEOUT_MS = 120_000;

const errorSchema = z.object({ error: z.object({ code: z.number(), message: z.string() }) });
const countSchema = z.object({ count: z.number() });
const featuresSchema = z.object({
  features: z.array(
    z.object({
      attributes: z.record(z.string(), z.unknown()),
      geometry: z
        .object({
          x: z.number().optional(),
          y: z.number().optional(),
          paths: z.array(z.array(z.array(z.number()))).optional(),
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
  const url = `${layer}/query?${new URLSearchParams({ where: '1=1', f: 'json', ...params })}`;
  const res = await retrying('ArcGIS query', () =>
    fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
  );
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const body: unknown = await res.json();
  const failed = errorSchema.safeParse(body);
  if (failed.success)
    throw new Error(`${url}: ArcGIS error ${failed.data.error.code} ${failed.data.error.message}`);
  return schema.parse(body);
};

export const roundDegrees = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

/**
 * Every feature of a layer with only `fields` asked for, in WGS84, ordered by `orderBy` (its
 * object id). Throws unless it got exactly the rows the layer promised before and after.
 */
export const fetchLayer = async (
  label: string,
  url: string,
  fields: readonly string[],
  orderBy: string,
): Promise<ArcgisFeature[]> => {
  const { count } = await query(url, { returnCountOnly: 'true' }, countSchema);
  const features: ArcgisFeature[] = [];
  for (let offset = 0; offset < count; offset += PAGE_ROWS) {
    const page = await query(
      url,
      {
        outFields: fields.join(','),
        orderByFields: orderBy,
        resultOffset: String(offset),
        resultRecordCount: String(PAGE_ROWS),
        outSR: '4326',
      },
      featuresSchema,
    );
    features.push(...page.features);
    if (page.features.length === 0) break;
  }
  // A refresh landing mid-run shifts the offsets, which shows up as a count that doesn't match.
  const { count: after } = await query(url, { returnCountOnly: 'true' }, countSchema);
  if (features.length !== count || after !== count)
    throw new Error(`${label}: promised ${count} rows, sent ${features.length}, now ${after}`);
  return features;
};
