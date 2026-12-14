import { describe, expect, it } from 'vitest';
import { BOSTON_FIELDS } from './boston';
import { CAMBRIDGE_FIELDS } from './cambridge';
import { COMPANY_FIELD, PERSON_FIELD, keepAllowed } from './massachusetts';
import { PHILADELPHIA_FIELDS } from './philadelphia';
import { SAN_ANTONIO_FIELDS, isSanAntonioCompany, withoutCrewContact } from './sanAntonio';

describe('San Antonio and Philadelphia allowlists', () => {
  const allowlists = { 'san antonio': SAN_ANTONIO_FIELDS, philadelphia: PHILADELPHIA_FIELDS };

  it.each(Object.entries(allowlists))('%s requests no person or contact field', (_, fields) => {
    expect(
      fields.filter((field) => PERSON_FIELD.test(field) && !COMPANY_FIELD.test(field)),
    ).toEqual([]);
  });

  it('never asks San Antonio for the applicant or their contacts', () => {
    for (const field of ['APPLICANT', 'PHONE', 'EMAIL', 'APPLICATION_NAME'])
      expect(SAN_ANTONIO_FIELDS as readonly string[]).not.toContain(field);
  });

  it('still lets Boston and Cambridge through unchanged', () => {
    expect(BOSTON_FIELDS).toContain('company_name');
    expect(CAMBRIDGE_FIELDS).toContain('client_company_name');
  });
});

describe('isSanAntonioCompany', () => {
  it('keeps the utilities and firms that file there', () => {
    for (const name of [
      'SAN ANTONIO WATER SYSTEM',
      'CPS ENERGY - OH',
      'GOOGLE FIBER - BAU',
      'COSA STREETS - EAST',
      'VERIZON WIRELESS',
      'CROWN CASTLE WHIP/LATERAL',
      'LEVEL3/ LUMEN',
      'AT&T SA ENGINEERING',
      'MT EXCAVATION',
    ])
      expect(isSanAntonioCompany(name), name).toBe(true);
  });

  it('withholds a name that may be a person', () => {
    expect(isSanAntonioCompany('Jane Q Public')).toBe(false);
    expect(
      keepAllowed({ BUSINESS_NAME: 'Jane Q Public' }, SAN_ANTONIO_FIELDS, isSanAntonioCompany),
    ).toEqual({ BUSINESS_NAME: null, BUSINESS_NAME_withheld: true });
  });
});

describe('withoutCrewContact', () => {
  it('keeps a plain description of the work', () => {
    expect(withoutCrewContact('Emergency water main break affecting several customers')).toBe(
      'Emergency water main break affecting several customers',
    );
  });

  it('drops a description that names someone on the crew', () => {
    expect(withoutCrewContact('GAS LEAK REPAIR FOREMAN JANE PUBLIC')).toBeNull();
    expect(withoutCrewContact('GAS LEAK REPAIR GF: JANE PUBLIC210-555-0100')).toBeNull();
    expect(withoutCrewContact('Repair, call Jane at the yard')).toBeNull();
    expect(withoutCrewContact(null)).toBeNull();
  });
});
