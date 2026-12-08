import { describe, expect, it } from 'vitest';
import type { PermitRow } from './permits';
import { classifyWork, STREET_OPENING_SERIES } from './work';
import { groupWork } from './workGroups';

describe('classifyWork', () => {
  it.each([
    ['CORES OR BORINGS', 'borings'],
    ['TEST PITS, CORES OR BORING - PROTECTED', 'borings'],
    ['INSTALLATION OF MONITORING WELLS', 'borings'],
    ['TREE PITS - PROTECTED', 'trees'],
    ['REPAIR TRAFFIC STREET LIGHT', 'signals'],
    ['REPLACEMENT OF POLES-PROTECTED', 'signals'],
    ['SIDEWALK RECONSTRUCTION CONTRACTS', 'sidewalk'],
    ['RESET, REPAIR OR REPLACE CURB', 'sidewalk'],
    ['OPEN SIDEWALK TO INSTALL FOUNDATION', 'sidewalk'],
    ['FINAL RESTORATION ONLY', 'paving'],
    ['CONTRACT ROADWAY MILLING', 'paving'],
    ['RAPID TRANSIT CONSTRUCT/ ALTERATION', 'contract'],
    ['NYC PARKS - RECONSTRUCTION CONTRACT', 'contract'],
    ['MICRO TRENCHING', 'other'],
    ['OUTSTANDING EMERGENCY', 'other'],
    ['REQUEST TO WORK DURING AN EMBARGO', null],
    ['ERECT CANOPY', null],
    ['INSTALL OF POLES-STORAGE OF MATERIAL', null],
    ['**Description not found in MOSAICS**', null],
  ])('%s -> %s', (type, expected) => {
    expect(classifyWork(type, STREET_OPENING_SERIES)).toBe(expected);
  });

  it('takes only street openings', () => {
    expect(classifyWork('MISCELLANEOUS - MINOR SALES', 'MISCELLANEOUS CASH RECEIPTS')).toBeNull();
    expect(classifyWork('TREE PITS', undefined)).toBeNull();
  });
});

describe('groupWork', () => {
  const block = {
    type: 'LineString' as const,
    coordinates: [
      [-73.9186, 40.7695],
      [-73.9186, 40.7712],
    ],
  };
  const row = (overrides: Partial<PermitRow>): PermitRow => ({
    permitnumber: 'Q1',
    boroughname: 'QUEENS',
    permittypedesc: 'CORES OR BORINGS',
    permitteename: 'AARCO ENVIRONMENTAL SERVICES CORP.',
    permitseriesshortdesc: STREET_OPENING_SERIES,
    permitissuedate: '2026-12-01T08:17:22.000',
    issuedworkstartdate: '2026-12-01T08:17:22.000',
    issuedworkenddate: '2026-12-31T23:59:59.000',
    onstreetname: '  37 STREET',
    fromstreetname: '  34 AVENUE',
    tostreetname: 'BROADWAY',
    ...overrides,
  });

  it('groups every kind on a block together, newest first, and leaves utility permits out', () => {
    const groups = groupWork(
      [
        { row: row({}), dataset: 'permitsCurrent' },
        {
          row: row({
            permitnumber: 'Q2',
            permittypedesc: 'TREE PITS',
            permitissuedate: '2019-05-02T00:00:00.000',
            fromstreetname: 'BROADWAY',
            tostreetname: '  34 AVENUE',
          }),
          dataset: 'permitsHistoric',
        },
        {
          row: row({
            permitnumber: 'Q3',
            permittypedesc: 'MAJOR INSTALLATION - GAS',
            permitteename: 'CONSOLIDATED EDISON',
          }),
          dataset: 'permitsCurrent',
        },
      ],
      () => block,
    );
    expect(groups).toHaveLength(1);
    const { properties } = groups[0]!;
    expect(properties.key).toMatch(/^work\|QUEENS\|/);
    expect(properties.count).toBe(2);
    expect([properties.firstYear, properties.lastYear]).toEqual([2019, 2026]);
    expect(properties.permits.map((permit) => [permit.permitNumber, permit.work])).toEqual([
      ['Q1', 'borings'],
      ['Q2', 'trees'],
    ]);
    expect(properties.permits[0]).toMatchObject({
      workStart: '2026-12-01',
      workEnd: '2026-12-31',
      street: '  37 STREET between   34 AVENUE and BROADWAY',
    });
  });

  it('skips a permit it cannot place', () => {
    expect(groupWork([{ row: row({}), dataset: 'permitsCurrent' }], () => null)).toEqual([]);
  });
});
