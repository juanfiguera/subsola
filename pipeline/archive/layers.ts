import { fetchLayer, roundDegrees, type ArcgisFeature } from './arcgis';
import { companyCheck, keepAllowed } from './massachusetts';
import { withoutCrewContact } from './sanAntonio';

/**
 * One ArcGIS layer of a nightly snapshot, described rather than coded: what to ask for, which field
 * names the company, and which fields are free text an applicant typed. See docs/archive.md.
 */
export interface LayerSpec {
  /** Written on every row, so a city's layers can share one file. */
  layer: string;
  url: string;
  /** The only fields requested, besides `company`. */
  fields: readonly string[];
  /**
   * The source field naming who holds the permit. Requested, put through the company check and
   * written as `company_name`; a value that may be a person's is withheld.
   */
  company?: string;
  /** Typed by the applicant: set to null when it may name someone on the crew or the staff. */
  freeText?: readonly string[];
}

// Utilities, agencies and trades in the US cities archived here that carry none of the generic
// company words isCompanyName looks for. A name with none of these is withheld.
const US_COMPANY =
  /\b(AT&T|ATT|AT ?& ?T|VERIZON|COMCAST|COX|CENTURYLINK|LUMEN|CROWN CASTLE|ZAYO|MCI|MCIMETRO|SPECTRUM|CHARTER|GOOGLE|FIBER|FIBERTEL|WIRELESS|TELECOM|TELECOMMUNICATIONS|CABLE|BROADBAND|BELLSOUTH|FPL|TECO|PEOPLES GAS|NV ENERGY|SOUTHWEST GAS|ROCKY MOUNTAIN POWER|DOMINION|LGE|LG&E|MLGW|MSD|WASD|SEWER|LVVWD|SLCPU|PUBLIC UTILITIES|MASTEC|PRIMORIS|MEARS|EXCAVATING|EXCAVATION|EXCAVATORS|BARRICADES?|BORING|DRILLING|UNDERGROUND|PLUMBING|CONCRETE|ASPHALT|ELECTRICAL|MECHANICAL|BUILDERS|TRUCKING|CRANE|DEPARTMENT|DEPT|COUNTY|STATE|SCHOOL|DISTRICT|UNIVERSITY|HOSPITAL|ASSOCIATES|BROS|BROTHERS|SONS|ENTERPRISES|INDUSTRIES|HOLDINGS|PROPERTIES|DEVELOPMENT|REALTY|PARTNERS|TRUST|INSTALLATIONS|FLORIDA|TEXAS|NEVADA|UTAH|KENTUCKY|OREGON|TENNESSEE|OKLAHOMA|LAS VEGAS|SALT LAKE|LOUISVILLE|TAMPA|MIAMI|PORTLAND|MEMPHIS)\b/i;

export const isUsCompany = companyCheck(US_COMPANY);

const COMPANY_OUT = 'company_name';

const roundPath = (path: number[][]) =>
  path.map(([lon, lat]) => [roundDegrees(lon!), roundDegrees(lat!)]);

/** The feature's place in WGS84: a point as lon/lat, a line as paths, an area as rings. */
const placeOf = (geometry: ArcgisFeature['geometry']) => {
  if (!geometry) return {};
  if (geometry.x !== undefined && geometry.y !== undefined)
    return { lon: roundDegrees(geometry.x), lat: roundDegrees(geometry.y) };
  if (geometry.paths) return { paths: geometry.paths.map(roundPath) };
  if (geometry.rings) return { rings: geometry.rings.map(roundPath) };
  return {};
};

/** The fields a spec writes, in order: the allowlist with the company field renamed. */
export const writtenFields = (spec: LayerSpec) => [
  ...spec.fields,
  ...(spec.company ? [COMPANY_OUT] : []),
];

/** Every row of one layer, cut to its allowlist, with the company and free text checked. */
export const fetchSpec = async (label: string, spec: LayerSpec) => {
  const requested = [...spec.fields, ...(spec.company ? [spec.company] : [])];
  const features = await fetchLayer(`${label} ${spec.layer}`, spec.url, requested);
  return features.map(({ attributes, geometry }) => {
    const source: Record<string, unknown> = { ...attributes };
    if (spec.company) source[COMPANY_OUT] = attributes[spec.company];
    const row = keepAllowed(source, writtenFields(spec), isUsCompany);
    for (const field of spec.freeText ?? []) row[field] = withoutCrewContact(row[field]);
    return { layer: spec.layer, ...row, ...placeOf(geometry) };
  });
};
