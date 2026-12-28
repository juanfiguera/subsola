import { describe, expect, it } from 'vitest';
import { classifySdPermit, namesGasService, sdCrewOwner, sdHundredBlock } from './permits';
import { atPermitOffice, sdPermitDates, sdPermitStreet } from './build';
import { csvRowMatches } from '../csv';
import { SD_DATASETS, sdPermitSchema } from './datasets';

describe('classifySdPermit', () => {
  it('reads the company from the holder or the scope, never keeping a person', () => {
    expect(
      classifySdPermit('SDGE, Betty Blanford', null, 'Trench 30 LF to repair gas main', null),
    ).toEqual([{ utility: 'gas', owner: 'SDG&E', assumed: false }]);
    expect(
      classifySdPermit('Kaitlyn Peterson', null, 'Verizon 1Fiber: trench to install conduit', null),
    ).toMatchObject([{ utility: 'telecom', owner: 'Verizon' }]);
    expect(
      classifySdPermit('Pacific Bell -AT&T, Joe Strafaci', 'ATT Trenching', null, null)[0]?.owner,
    ).toBe('AT&T');
    expect(
      classifySdPermit('Daniel Velasco', null, 'COX - PUBLIC RIGHT OF WAY PERMIT', null)[0]?.owner,
    ).toBe('Cox');
  });

  it('reads the grading and mapping projects’ right of way permits the same way', () => {
    // Scopes as the city filed them in 2026, under "Grading, ROW, Mapping - Standalone".
    expect(
      classifySdPermit(
        null,
        null,
        'CLAIREMONT MESA; Right-of-Way permit for proposed public improvements associated with an existing SDU. Work to include (E) Gas Line Kill service, trenching, paving',
        'Approval - Construction - Right Of Way Pmt-Const Plan',
      ),
    ).toEqual([{ utility: 'gas', owner: 'Other permit holder', assumed: false }]);
    expect(
      classifySdPermit(
        null,
        null,
        'CLAIREMONT MESA; Minor Right of Way permit for proposed water service and meter box for existing duplex.',
        'Approval - Construction - Right Of Way Pmt-Const Plan',
      ),
    ).toEqual([{ utility: 'water', owner: 'Other permit holder', assumed: false }]);
    expect(
      classifySdPermit(
        null,
        null,
        'GREATER GOLDEN HILL; Right-of-Way permit for proposed public improvements associated with an existing SDU. Work to include replacement of the existing driveway',
        'Approval - Construction - Right Of Way Pmt-Const Plan',
      ),
    ).toEqual([]);
  });

  it("files SDG&E as electric when it doesn't say, and marks it assumed", () => {
    expect(
      classifySdPermit('SDG&E', null, "SDGE - 300000796946 to remove 35' wood pole", null),
    ).toEqual([{ utility: 'electric', owner: 'SDG&E', assumed: false }]);
    expect(
      classifySdPermit('SDG&E', null, 'SDGE - 300000612569 work in the right of way', null),
    ).toEqual([{ utility: 'electric', owner: 'SDG&E', assumed: true }]);
  });

  it('files both when SDG&E or its contractor names gas and electric work', () => {
    expect(
      classifySdPermit('SDG&E', null, 'SDGE - trench for new gas and electric services', null).map(
        (work) => work.utility,
      ),
    ).toEqual(['gas', 'electric']);
    expect(classifySdPermit('Hot Line Electric', null, 'Install conduit for SDG&E', null)).toEqual([
      { utility: 'electric', owner: 'SDG&E', assumed: false },
    ]);
  });

  it('counts the undergrounding program as electric, whoever filed it', () => {
    expect(
      classifySdPermit(
        'SOUTHERN CONTRACTING CO.',
        'electrical permit',
        'oh to ug conv. prog.',
        'Elec. Utility Undergrnd. Prgm',
      ),
    ).toMatchObject([{ utility: 'electric', owner: 'SDG&E' }]);
  });

  it('finds private water and sewer connections, and skips street work', () => {
    expect(
      classifySdPermit(null, "Faulds' Trench", 'Trench for combination Fire/Water service', null)[0]
        ?.utility,
    ).toBe('water');
    expect(
      classifySdPermit('Someone', null, 'Re route existing sewer line to the alley', null)[0]
        ?.utility,
    ).toBe('sewer');
    expect(classifySdPermit('Someone', null, 'Remove and replace existing driveway', null)).toEqual(
      [],
    );
    expect(
      classifySdPermit('Someone', null, 'Minor right of way permit for 9 potholes', null),
    ).toEqual([]);
  });
});

describe('sdPermitStreet', () => {
  it('drops the house number, the in-street fraction and the city', () => {
    expect(sdPermitStreet('6832 1/3 Newbold Ct, San Diego, CA')).toBe('Newbold Ct');
    expect(sdPermitStreet('9555 1/3 DISTRIBUTION AV ')).toBe('DISTRIBUTION AV');
    expect(sdPermitStreet('2320 05th Av, San Diego, CA')).toBe('5th Av');
  });
});

describe('sdPermitDates', () => {
  it('takes the issue date, and work from it to the close or the expiry', () => {
    expect(
      sdPermitDates({
        APPROVAL_ISSUE_DATE: Date.UTC(2025, 5, 3),
        APPROVAL_CLOSE_DATE: Date.UTC(2025, 8, 1),
        APPROVAL_EXPIRE_DATE: Date.UTC(2026, 5, 3),
      }),
    ).toEqual({ issued: '2025-06-03', workStart: '2025-06-03', workEnd: '2025-09-01' });
    expect(
      sdPermitDates({
        APPROVAL_ISSUE_DATE: Date.UTC(2025, 5, 3),
        APPROVAL_EXPIRE_DATE: Date.UTC(2026, 5, 3),
      }),
    ).toEqual({ issued: '2025-06-03', workStart: '2025-06-03', workEnd: '2026-06-03' });
  });

  it('leaves out an approval that was never issued', () => {
    expect(sdPermitDates({ APPROVAL_ISSUE_DATE: null, APPROVAL_EXPIRE_DATE: null })).toBeNull();
  });
});

describe('the portal CSV', () => {
  const matchOf = (name: string) => SD_DATASETS.find((spec) => spec.name === name)!.csv!.match;

  it('reads dates as midnight UTC and the point in degrees, as the map server gave them', () => {
    const row = sdPermitSchema.parse({
      APPROVAL_ID: 'PMT-3313094',
      APPROVAL_ISSUE_DATE: '2024-10-25',
      APPROVAL_EXPIRE_DATE: '2025-10-25',
      GIS_LATITUDE: '32.720663',
      GIS_LONGITUDE: '-117.124564',
    });
    expect(row).toMatchObject({
      APPROVAL_ISSUE_DATE: Date.UTC(2024, 9, 25),
      APPROVAL_EXPIRE_DATE: Date.UTC(2025, 9, 25),
      APPROVAL_CLOSE_DATE: null,
      GIS_LATITUDE: 32.720663,
      GIS_LONGITUDE: -117.124564,
    });
    expect(sdPermitDates(row)).toEqual({
      issued: '2024-10-25',
      workStart: '2024-10-25',
      workEnd: '2025-10-25',
    });
  });

  it('takes a zero or unreadable point as none', () => {
    expect(
      sdPermitSchema.parse({ APPROVAL_ID: '1', GIS_LATITUDE: '0', GIS_LONGITUDE: 'n/a' }),
    ).toMatchObject({ GIS_LATITUDE: null, GIS_LONGITUDE: null });
  });

  it('keeps construction permits in the street and leaves out traffic control', () => {
    const now = matchOf('sdPermits');
    expect(
      csvRowMatches(
        {
          PROJECT_TYPE: 'Right of Way - Dry Utilities',
          APPROVAL_TYPE: 'Approval - Construction - Right Of Way Pmt-Const Plan',
        },
        now,
      ),
    ).toBe(true);
    expect(
      csvRowMatches(
        {
          PROJECT_TYPE: 'Right of Way - Dry Utilities',
          APPROVAL_TYPE: 'Approval - Construction - Traffic Control Permit',
        },
        now,
      ),
    ).toBe(false);
    expect(
      csvRowMatches(
        {
          PROJECT_TYPE: 'Building Construction',
          APPROVAL_TYPE: 'Approval - Construction - Right Of Way Pmt',
        },
        now,
      ),
    ).toBe(false);
    // Filed under the project's grading and mapping type, the same right of way approval.
    for (const approval of ['Right Of Way Pmt-Const Plan', 'Right Of Way Pmt'])
      expect(
        csvRowMatches(
          {
            PROJECT_TYPE: 'Grading, ROW, Mapping - Standalone',
            APPROVAL_TYPE: `Approval - Construction - ${approval}`,
          },
          now,
        ),
      ).toBe(true);
    // Its agreements, maps and grading permits aren't digs in the street.
    for (const approval of [
      'Approval - Process - Agreement',
      'Map - Easement Dedication',
      'Approval - Construction - Grading Pmt',
    ])
      expect(
        csvRowMatches(
          { PROJECT_TYPE: 'Grading, ROW, Mapping - Standalone', APPROVAL_TYPE: approval },
          now,
        ),
      ).toBe(false);
    const before = matchOf('sdPermitsOld');
    expect(csvRowMatches({ APPROVAL_TYPE: 'Elec. Utility Undergrnd. Prgm' }, before)).toBe(true);
    expect(csvRowMatches({ APPROVAL_TYPE: 'Right Of Way Permit' }, before)).toBe(true);
    expect(csvRowMatches({ APPROVAL_TYPE: 'Right Of Way Permit-Traffic Control' }, before)).toBe(
      false,
    );
  });
});

describe('atPermitOffice', () => {
  it('knows the point placeholder permits carry, and not a block away', () => {
    expect(atPermitOffice([-117.163345, 32.718317])).toBe(true);
    expect(atPermitOffice([-117.163257387, 32.717787035])).toBe(true);
    expect(atPermitOffice([-117.1612, 32.7193])).toBe(false);
  });
});

describe('utility crews in the street', () => {
  const matchOf = (name: string) => SD_DATASETS.find((spec) => spec.name === name)!.csv!.match;

  it('downloads only traffic control and construction noise permits', () => {
    const crews = matchOf('sdCrewPermits');
    expect(csvRowMatches({ APPROVAL_TYPE: 'Traffic Control Permit' }, crews)).toBe(true);
    expect(csvRowMatches({ APPROVAL_TYPE: 'Construction Noise Permit' }, crews)).toBe(true);
    expect(csvRowMatches({ APPROVAL_TYPE: 'Transportation Permit' }, crews)).toBe(false);
  });

  it('names a utility company from the holder, and never a contractor or a person', () => {
    // Holders as the city filed them in 2026.
    expect(sdCrewOwner('SDG&E')).toBe('SDG&E');
    expect(sdCrewOwner('AT&T CALIFORNIA')).toBe('AT&T');
    expect(sdCrewOwner('Charter Communications')).toBe('Spectrum');
    expect(sdCrewOwner('COX COMMUNICATIONS INC')).toBe('Cox');
    expect(sdCrewOwner('MCImetro Access Transmission Services LLC')).toBe('Verizon');
    expect(sdCrewOwner('ARIUM NETWORKS')).toBe('Telecom provider');
    expect(sdCrewOwner('Traffic Management Inc')).toBeNull();
    expect(sdCrewOwner('Albert Dechico')).toBeNull();
    expect(sdCrewOwner(null)).toBeNull();
  });
});

describe('building permits naming gas service', () => {
  const matchOf = (name: string) => SD_DATASETS.find((spec) => spec.name === name)!.csv!.match;

  it('downloads plumbing, mechanical and building permits that say gas, anywhere in their text', () => {
    const gas = matchOf('sdGasPermits');
    const row = (type: string, scope: string) => ({ APPROVAL_TYPE: type, APPROVAL_SCOPE: scope });
    expect(
      csvRowMatches(
        row(
          'No-Plan - Residential - Combination Mech/Elec/Plum',
          '40 gallon natural gas water heater',
        ),
        gas,
      ),
    ).toBe(true);
    expect(
      csvRowMatches({ APPROVAL_TYPE: 'Plumbing Pmt', PROJECT_SCOPE: 'Relocate gas meter' }, gas),
    ).toBe(true);
    expect(csvRowMatches(row('Plumbing Pmt', 'Water heater replacement'), gas)).toBe(false);
    // Street permits are read as digs, not here.
    expect(
      csvRowMatches(
        row('Approval - Construction - Right Of Way Pmt-Const Plan', 'gas service'),
        gas,
      ),
    ).toBe(false);
    expect(csvRowMatches(row('Approval - Construction - Fire Pmt - Suppression', 'gas'), gas)).toBe(
      false,
    );
  });

  it("reads SDG&E's gas, not gasoline, medical gas or propane", () => {
    // Scopes as the city filed them in 2025 and 2026.
    for (const scope of [
      '40 Gallon natural gas water heater replacement like for like',
      'Replace existing gas meter',
      'The gas line from the meter to the house had a leak,',
      'Replace gas FAU and AC, with new heat pump and Air Handler',
      'new gas fireplace',
    ])
      expect(namesGasService(scope)).toBe(true);
    for (const scope of [
      'tenant improvement of an existing gas station. Work to include a fuel island upgrade',
      'electrical, mechanical, plumbing & medical gas work at (E) dental office',
      'gas/propane line runs to pool equipment',
      'new equipment pads for future bulk gas storage tanks',
      'a new methane gas detection system in the garage',
      'Water heater replacement',
    ])
      expect(namesGasService(scope)).toBe(false);
  });

  it('shows the hundred block, never the building’s address', () => {
    expect(sdHundredBlock('4020 San Ardo Cv, San Diego, CA')).toBe('4000 block of San Ardo Cv');
    expect(sdHundredBlock('4065 1/3 Carmel Brooks Wy, San Diego, CA')).toBe(
      '4000 block of Carmel Brooks Wy',
    );
    expect(sdHundredBlock('45 05th Av')).toBe('0 block of 5th Av');
  });
});
