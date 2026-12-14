import { describe, expect, it } from 'vitest';
import { mergeMiaPermits, miaMaterial, miaPipeSize, miaStreetName, tidyMiaStreet } from './build';
import { MIA_DATASETS, type MiaPermitRow } from './datasets';
import { miaServiceLine, miaServiceSide } from './services';

const row = (fields: Partial<MiaPermitRow>): MiaPermitRow => ({
  PermitApplicationNumber: 'PW24000001UP',
  WorkType: 'New',
  PermitStatus: 'Closed',
  ProjectAddress: '1 SE 3RD AVE',
  issued: null,
  created: null,
  effective: null,
  expires: null,
  x: -80.19,
  y: 25.77,
  holder: 0,
  ...fields,
});

describe('mergeMiaPermits', () => {
  it('joins the rows a permit splits into, by kind of work and by page', () => {
    const permits = mergeMiaPermits([
      row({ WorkType: 'New', issued: 2000, expires: 5000, holder: 0 }),
      row({ WorkType: 'Water Main', issued: 1000, expires: 9000, holder: 10 }),
      row({ WorkType: 'New', holder: 0 }),
      row({ PermitApplicationNumber: 'pw24000002up', WorkType: 'Gas Main' }),
    ]);
    expect(permits.size).toBe(2);
    expect(permits.get('PW24000001UP')).toMatchObject({
      workTypes: ['New', 'Water Main'],
      issued: 1000,
      expires: 9000,
      holder: 10,
      address: '1 SE 3RD AVE',
    });
    expect(permits.has('PW24000002UP')).toBe(true);
  });
});

describe('Miami storm lines and streets', () => {
  it('reads sizes, boxes and the county materials, typos and all', () => {
    expect(miaPipeSize('15')).toBe(15);
    expect(miaPipeSize('72X60')).toBe(72);
    expect(miaPipeSize(' ')).toBeNull();
    expect(miaPipeSize('9999')).toBeNull();
    expect(miaMaterial('REFORCED CONCRETE PIPE')).toBe('Reinforced concrete');
    expect(miaMaterial('CONCRETE PCPE')).toBe('Concrete');
    expect(miaMaterial('STEEL WELL CASING')).toBeNull();
    expect(miaMaterial('')).toBeNull();
  });

  it('writes streets the way people do, quadrant in capitals', () => {
    const street = miaStreetName({
      PRE_DIR: 'SE',
      ST_NAME: '3RD',
      ST_TYPE: 'AVE',
      SUF_DIR: null,
      SNAME: 'SE 3RD AVE',
    });
    expect(street).toBe('SE 3RD AVE');
    expect(tidyMiaStreet(street)).toBe('SE 3rd Ave');
    expect(tidyMiaStreet('BRICKELL AVE')).toBe('Brickell Ave');
  });
});

describe('WASD service lines', () => {
  it('reads each side on the EPA template, assumed sides not verified', () => {
    expect(miaServiceSide('Non-Lead - Copper')).toEqual({
      material: 'non-lead',
      verified: true,
      pipe: 'Copper',
    });
    expect(miaServiceSide('Non-Lead - Assumed')).toMatchObject({
      material: 'non-lead',
      verified: false,
    });
    expect(miaServiceSide('Unknown - Material Unknown').material).toBe('unknown');
    // Galvanized needs replacing only downstream of lead, and WASD lists no lead here.
    expect(miaServiceSide('Galvanized').material).toBe('non-lead');
  });

  it('takes the worse side for the whole line', () => {
    expect(
      miaServiceLine({
        LCRR_Publ_Mat: 'Non-Lead - Other',
        LCRR_Prvt_Mat: 'Unknown - Material Unknown',
      }),
    ).toMatchObject({ material: 'unknown', basis: 'No information' });
    expect(
      miaServiceLine({ LCRR_Publ_Mat: 'Non-Lead - Copper', LCRR_Prvt_Mat: 'Non-Lead - Plastic' }),
    ).toMatchObject({ material: 'non-lead', basis: 'Verified' });
  });
});

describe('Miami downloads', () => {
  const byName = new Map(MIA_DATASETS.map((spec) => [spec.name, spec]));

  it("never asks for the permit table's contacts, only grouped figures", () => {
    const permits = byName.get('miaPermits')!;
    const statistics = permits.arcgis!.statistics!;
    expect(permits.arcgis!.byId).toBe(true);
    expect(statistics.groupBy).toEqual([
      'PermitApplicationNumber',
      'WorkType',
      'PermitStatus',
      'ProjectAddress',
    ]);
    const asked = JSON.stringify(statistics);
    for (const field of [
      'ContactName',
      'ContactTitle',
      'Phone',
      'Email',
      'Address1',
      'Address2',
      'AdditionalContactName',
      'AdditionalContactEmail',
      'LastUpdatedBy',
    ])
      expect(asked).not.toContain(field);
    // The company is only ever matched on the server, never sent back.
    expect(statistics.out.find((each) => each.as === 'holder')!.field).toMatch(/^CASE /);
    expect(statistics.groupBy).not.toContain('CompanyName');
  });

  it('never asks for editors, accounts, meters, premises or folios', () => {
    const fields = MIA_DATASETS.flatMap((spec) =>
      spec.arcgis?.statistics ? [] : spec.select.split(','),
    );
    for (const field of [
      'created_user',
      'last_edited_user',
      'ACCTNO',
      'BADGENBR',
      'PREMID',
      'SPID',
      'FOLIO',
      'FPLACCTNUM',
      'METERNUM',
      'LASTEDITOR',
      'EnteredBy',
    ])
      expect(fields).not.toContain(field);
    expect(byName.get('miaServiceLines')!.select.split(',')).toEqual([
      'OBJECTID',
      'ADDRESS',
      'LCRR_Publ_Mat',
      'LCRR_Prvt_Mat',
    ]);
  });

  it('keeps the permits, their shapes, the boundary and streets required', () => {
    for (const name of ['miaPermits', 'miaPermitLines', 'miaBoundary', 'miaStreets'] as const)
      expect(byName.get(name)!.optional).toBe(false);
    expect(byName.get('miaStormDrains')!.optional).toBe(true);
    expect(byName.get('miaBuildings')!.arcgis!.within).toBeDefined();
  });
});
