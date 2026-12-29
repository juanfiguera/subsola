import type { DatasetSpec } from './datasets';

export type ArcgisSpec = NonNullable<DatasetSpec['arcgis']>;

/** Sends one ArcGIS query and answers with its parsed body, error or not. */
export type ArcgisFetch = (url: string) => Promise<Record<string, unknown>>;

/** A query URL on the layer, inside its where and box, with the params given. */
export const arcgisUrl = (
  { layer, where, within }: Pick<ArcgisSpec, 'layer' | 'where' | 'within'>,
  params: Record<string, string>,
) =>
  `${layer}/query?${new URLSearchParams({
    where: where ?? '1=1',
    f: 'json',
    ...(within && {
      geometry: within.join(','),
      geometryType: 'esriGeometryEnvelope',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
    }),
    ...params,
  })}`;

/**
 * One page by offset, as two queries: the page's ids inside the where and box, then those ids'
 * shapes. On FEMA's structures layer, asking for shapes in the paged query itself ran past
 * ArcGIS Online's time limit on some pages every night: on 2026-12-29 page 11 of Dallas's
 * buildings failed after 55 s, while its ids alone took 2 s and their shapes by id 0.7 s. The
 * timeout comes back as a 400 "Invalid query parameters", so retries never got it through.
 */
export const offsetPageByIds = async (
  spec: Pick<DatasetSpec, 'select' | 'pageRows'> & { arcgis: ArcgisSpec },
  page: number,
  query: ArcgisFetch,
): Promise<Record<string, unknown>> => {
  const { arcgis } = spec;
  const idsBody = await query(
    arcgisUrl(arcgis, {
      outFields: arcgis.orderBy,
      returnGeometry: 'false',
      orderByFields: arcgis.orderBy,
      resultOffset: String(page * spec.pageRows),
      resultRecordCount: String(spec.pageRows),
    }),
  );
  const features = idsBody.features as { attributes: Record<string, unknown> }[] | undefined;
  if (!features) return idsBody;
  const ids = features.map(({ attributes }) => attributes[arcgis.orderBy]);
  if (!ids.length) return { features: [] };
  return query(
    arcgisUrl(
      { layer: arcgis.layer },
      {
        objectIds: ids.join(','),
        outFields: spec.select,
        returnGeometry: 'true',
        outSR: '4326',
        orderByFields: arcgis.orderBy,
      },
    ),
  );
};
