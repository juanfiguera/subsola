import { fetchLayer, roundDegrees } from './arcgis';
import { keepAllowed } from './massachusetts';
import { isCompanyName } from './permits';

/**
 * San Antonio's right-of-way permits (Public Works), a rolling twelve months: each permit drops
 * out about a year after it was created, so the nightly copy is the only history. See
 * docs/archive.md.
 */

export const SAN_ANTONIO_LAYER =
  'https://services.arcgis.com/g1fRTDLeMgspWrYp/arcgis/rest/services/ROW_Permitting/FeatureServer/0';

/**
 * The only fields requested. Left out: APPLICANT, PHONE and EMAIL, the person who filed;
 * APPLICATION_NAME, a title the applicant types that sometimes is their own name; X_COORD and
 * Y_COORD, which restate the point in State Plane. BUSINESS_NAME passes through the company check
 * and DESCRIPTION_OF_WORK through `withoutCrewContact`.
 */
export const SAN_ANTONIO_FIELDS = [
  'RECORD_ID',
  'BUSINESS_NAME',
  'STATUS',
  'CREATE_DATE',
  'Work_Start_Date',
  'Work_End_Date',
  'LOCATION',
  'DESCRIPTION_OF_WORK',
] as const;

// Utilities, agencies and firms in San Antonio's permits that carry none of the generic company
// words isCompanyName looks for. A name with a handful of permits and none of these is withheld.
const SAN_ANTONIO_COMPANY =
  /\b(SAWS|SAN ANTONIO|CPS|COSA|BEXAR|TXDOT|TEXAS|GOOGLE|FIBER|AT&T|VERIZON|WIRELESS|SPECTRUM|CHARTER|ASTOUND|BROADBAND|LUMEN|LEVEL ?3|MCI|CROWN CASTLE|EXTENET|SOFTDIG|DALKIA|PLUMBING|PIPE|CLEANING|FIRELINE|EXCAVATION|SANDBLASTING|COATING|ROAD|MAINTENANCE|HOMES|ASSOCIATES|JOINT VENTURE|S\.C|SOUTH CENTRAL)\b/i;

export const isSanAntonioCompany = (name: string) =>
  isCompanyName(name) || SAN_ANTONIO_COMPANY.test(name);

// Crews write a foreman's name and cell into the description ("FOREMAN JANE DOE PH 210-..."). A
// phone or email already nulls the text; these words catch the name when the number is missing.
// Project managers and inspectors are named the same way ("SLCPU Project Manager is Jane").
const CREW_CONTACT =
  /\b(foreman|supervisor|superintendent|contact|cell|ph|call|manager|pm|inspector)\b/i;
// Numbers typed straight onto a name ("JANE DOE210-555-0100") have no word boundary for the shared
// phone pattern to find.
const GLUED_PHONE = /\d{3}[-.\s)]\s?\d{3}[-.\s]\d{4}/;

/** The description, or null when it may name someone on the crew. */
export const withoutCrewContact = (text: unknown) =>
  typeof text === 'string' && !CREW_CONTACT.test(text) && !GLUED_PHONE.test(text) ? text : null;

/** Every permit in the layer, cut to the allowlist. */
export const fetchSanAntonio = async () =>
  (await fetchLayer('San Antonio', SAN_ANTONIO_LAYER, SAN_ANTONIO_FIELDS)).map(
    ({ attributes, geometry }) => {
      // The layer writes a missing business as the word None.
      const business = attributes.BUSINESS_NAME === 'None' ? null : attributes.BUSINESS_NAME;
      const row = keepAllowed(
        { ...attributes, BUSINESS_NAME: business },
        SAN_ANTONIO_FIELDS,
        isSanAntonioCompany,
      );
      return {
        ...row,
        DESCRIPTION_OF_WORK: withoutCrewContact(row.DESCRIPTION_OF_WORK),
        lon: geometry?.x === undefined ? null : roundDegrees(geometry.x),
        lat: geometry?.y === undefined ? null : roundDegrees(geometry.y),
      };
    },
  );
