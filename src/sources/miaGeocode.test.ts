import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  geocodeMia,
  miaAddressParts,
  miaAddressWhere,
  parseMiaSuggestions,
  reverseGeocodeMia,
  suggestMia,
} from './miaGeocode';

const respond = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const point = (
  number: number,
  direction: string | null,
  name: string,
  type: string | null,
  { x = -80.1904, y = 25.7657 } = {},
) => ({
  attributes: { HSE_NUM: number, PRE_DIR: direction, ST_NAME: name, ST_TYPE: type, SUF_DIR: null },
  geometry: { x, y },
});

describe('miaAddressParts', () => {
  it('splits a typed address the way the county files it', () => {
    expect(miaAddressParts('801 Brickell Ave, Miami, FL 33131')).toEqual({
      number: 801,
      direction: null,
      name: 'BRICKELL',
      type: 'AVE',
    });
    expect(miaAddressParts('1 SE 3rd Ave')).toEqual({
      number: 1,
      direction: 'SE',
      name: '3RD',
      type: 'AVE',
    });
    expect(miaAddressParts('100 North East 2 Avenue')).toMatchObject({
      direction: 'NE',
      name: '2ND',
    });
    expect(miaAddressParts('3500 Pan American Dr')?.name).toBe('PAN AMERICAN');
    expect(miaAddressParts('Brickell Ave')).toBeNull();
  });

  it('asks for the City of Miami only, and keeps quotes out', () => {
    const where = miaAddressWhere(miaAddressParts("12 O'Neill Ct")!);
    expect(where).toContain("MUNIC_NAME = 'MIAMI'");
    expect(where).toContain("UPPER(ST_NAME) = 'O NEILL'");
  });
});

describe('geocodeMia', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('finds the point and never asks for the folio or ids', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(respond({ features: [point(1, 'SE', '3RD', 'AVE')] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await geocodeMia('1 SE 3rd Ave, Miami')).toMatchObject({
      label: '1 SE 3rd Ave, Miami, FL',
      street: 'SE 3RD AVE',
      borough: 'MIAMI',
    });
    const url = new URL(fetchMock.mock.calls[0]![0] as string);
    expect(url.host).toBe('services.arcgis.com');
    const fields = url.searchParams.get('outFields')!.split(',');
    for (const field of ['FOLIO', 'LPROP_ID', 'ADDRESSID']) expect(fields).not.toContain(field);
  });

  it('prefers a street with no quadrant when none was typed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        respond({
          features: [
            point(801, 'S', 'BRICKELL', 'AVE', { x: -80.3 }),
            point(801, null, 'BRICKELL', 'AVE'),
          ],
        }),
      ),
    );
    expect((await geocodeMia('801 Brickell Ave')).lngLat[0]).toBe(-80.1904);
  });

  it('says so when nothing matches', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond({ features: [] })));
    await expect(geocodeMia('1 Nowhere St')).rejects.toThrow('No Miami address');
  });
});

describe('reverseGeocodeMia', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('takes the nearest address', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        respond({
          features: [
            point(900, null, 'BRICKELL', 'AVE', { x: -80.19, y: 25.764 }),
            point(801, null, 'BRICKELL', 'AVE'),
          ],
        }),
      ),
    );
    expect((await reverseGeocodeMia([-80.1904, 25.7657])).label).toBe(
      '801 Brickell Ave, Miami, FL',
    );
  });
});

describe('Miami suggestions', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads each address back as one line', () => {
    expect(parseMiaSuggestions({ features: [point(1, 'SE', '3RD', 'AVE')] })).toEqual([
      { line: '1 SE 3RD AVE', place: 'Miami', query: '1 SE 3RD AVE' },
    ]);
  });

  it("finds a quadrant street by the county's full name", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond({ features: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await suggestMia('1 SE 3', 5);
    const where = new URL(fetchMock.mock.calls[0]![0] as string).searchParams.get('where')!;
    expect(where).toContain("MUNIC_NAME = 'MIAMI'");
    expect(where).toContain("UPPER(SNAME) LIKE 'SE 3");
  });
});
