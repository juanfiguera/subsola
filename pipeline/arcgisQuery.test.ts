import { describe, expect, it } from 'vitest';
import { offsetPageByIds, type ArcgisFetch } from './arcgisQuery';
import { DAL_DATASETS } from './dal/datasets';

const LAYER = 'https://example.test/arcgis/rest/services/Structures/FeatureServer/0';

const spec = {
  select: 'OBJECTID',
  pageRows: 2000,
  arcgis: {
    layer: LAYER,
    orderBy: 'OBJECTID',
    where: "PROP_CITY = 'DALLAS'",
    within: [-97.01, 32.61, -96.46, 33.03] as [number, number, number, number],
    geometry: true,
    byId: false,
    shapesByIds: true,
  },
};

/** A fake server: answers each query in turn and keeps what was asked. */
const fakeServer = (answers: Record<string, unknown>[]) => {
  const asked: URLSearchParams[] = [];
  const query: ArcgisFetch = (url) => {
    const [path, search] = url.split('?') as [string, string];
    expect(path).toBe(`${LAYER}/query`);
    asked.push(new URLSearchParams(search));
    const answer = answers.shift();
    if (!answer) throw new Error('asked once too often');
    return Promise.resolve(answer);
  };
  return { asked, query };
};

const ring = [
  [-96.76, 32.93],
  [-96.75, 32.93],
  [-96.75, 32.94],
  [-96.76, 32.93],
];

describe('offsetPageByIds', () => {
  it('asks for the page of ids without shapes, then for those ids with shapes', async () => {
    const shapes = {
      features: [
        { attributes: { OBJECTID: 121179715 }, geometry: { rings: [ring] } },
        { attributes: { OBJECTID: 121179716 }, geometry: { rings: [ring] } },
      ],
    };
    const { asked, query } = fakeServer([
      {
        features: [
          { attributes: { OBJECTID: 121179715 } },
          { attributes: { OBJECTID: 121179716 } },
        ],
      },
      shapes,
    ]);

    expect(await offsetPageByIds(spec, 11, query)).toEqual(shapes);

    const [ids, byIds] = asked as [URLSearchParams, URLSearchParams];
    // The paged query inside the where and box never asks for shapes: that's what timed out.
    expect(Object.fromEntries(ids)).toMatchObject({
      where: "PROP_CITY = 'DALLAS'",
      geometry: '-97.01,32.61,-96.46,33.03',
      outFields: 'OBJECTID',
      returnGeometry: 'false',
      orderByFields: 'OBJECTID',
      resultOffset: '22000',
      resultRecordCount: '2000',
    });
    expect(ids.has('outSR')).toBe(false);
    expect(Object.fromEntries(byIds)).toMatchObject({
      where: '1=1',
      objectIds: '121179715,121179716',
      outFields: 'OBJECTID',
      returnGeometry: 'true',
      outSR: '4326',
    });
    expect(byIds.has('geometry')).toBe(false);
    expect(byIds.has('resultOffset')).toBe(false);
  });

  it("passes on the server's error from the ids query without asking for shapes", async () => {
    const error = {
      error: { code: 400, message: 'Cannot perform query. Invalid query parameters.' },
    };
    const { asked, query } = fakeServer([error]);
    expect(await offsetPageByIds(spec, 11, query)).toEqual(error);
    expect(asked).toHaveLength(1);
  });

  it('answers an empty page without a second query', async () => {
    const { asked, query } = fakeServer([{ features: [] }]);
    expect(await offsetPageByIds(spec, 199, query)).toEqual({ features: [] });
    expect(asked).toHaveLength(1);
  });

  it("is how Dallas's buildings are paged", () => {
    const buildings = DAL_DATASETS.find((dataset) => dataset.name === 'dalBuildings')!;
    expect(buildings.arcgis).toMatchObject({ byId: false, shapesByIds: true, orderBy: 'OBJECTID' });
  });
});
