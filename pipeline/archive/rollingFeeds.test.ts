import { describe, expect, it } from 'vitest';
import { isUsCompany, writtenFields } from './layers';
import { COMPANY_FIELD, PERSON_FIELD } from './massachusetts';
import { FEED_CITIES } from './rollingFeeds';

// Fields PERSON_FIELD flags by their name that hold no person, listed one by one.
const NOT_A_PERSON = new Set(['StreetName']);
const personLike = (field: string) => PERSON_FIELD.test(field) && !NOT_A_PERSON.has(field);

const specs = FEED_CITIES.flatMap((feed) =>
  feed.layers.map((spec) => [`${feed.city} ${spec.layer}`, spec] as const),
);

describe('rolling feed allowlists', () => {
  it.each(specs)('%s requests no person or contact field', (_, spec) => {
    expect(spec.fields.filter(personLike)).toEqual([]);
  });

  it.each(specs)('%s writes its company only as company_name', (_, spec) => {
    const written = writtenFields(spec);
    expect(written.filter((field) => personLike(field) && !COMPANY_FIELD.test(field))).toEqual([]);
    if (spec.company) expect(written).not.toContain(spec.company);
  });

  it('never asks Salt Lake City for the applicant or their contacts', () => {
    const slc = FEED_CITIES.find((feed) => feed.city === 'salt-lake-city')!;
    for (const spec of slc.layers)
      expect(spec.fields.filter((field) => /app(?!Business)|Phone|Email/i.test(field))).toEqual([]);
  });

  it('never asks Tampa for its staff', () => {
    const tampa = FEED_CITIES.find((feed) => feed.city === 'tampa')!;
    for (const spec of tampa.layers)
      for (const field of ['PROJMANAGER', 'PROJECTMANAGER', 'CLAIMEDBY', 'INSPECTOR', 'LASTEDITOR'])
        expect(spec.fields).not.toContain(field);
  });

  it('gives every city a distinct name', () => {
    const cities = FEED_CITIES.map((feed) => feed.city);
    expect(new Set(cities).size).toBe(cities.length);
  });
});

describe('isUsCompany', () => {
  it('keeps the utilities and firms that file in these cities', () => {
    for (const name of [
      'Las Vegas Valley Water District',
      'SOUTHWEST GAS CORPORATION',
      'NV ENERGY',
      'FPL DISTRIBUTION',
      'BELLSOUTH TELECOMMUNICATIONS, LLC dba AT&T-FLORIDA',
      'WASD-SEWER DIVISION',
      'Louisville Gas and Electric',
      'MSD',
      'ENBRIDGE',
      'Cliff Johnson Excavating',
      'PUBLIC UTILITIES',
    ])
      expect(isUsCompany(name), name).toBe(true);
  });

  it('withholds a person, or a firm with a person riding along', () => {
    for (const name of [
      'Jane Q Public',
      'owner builder',
      'MasTec North America (Jane Public)',
      'Jane Public / Acme Paving Inc',
    ])
      expect(isUsCompany(name), name).toBe(false);
  });
});
