import { fetchLayer, roundDegrees } from './arcgis';
import { keepAllowed } from './massachusetts';

/**
 * Boston's street permits from the Street Access Awareness layers, the three of them together:
 * permits that have expired, are active now, or start later. The expired layer is a rolling year,
 * so a permit leaves the source about twelve months after it ends. See docs/archive.md.
 */

const SERVICES = 'https://services.arcgis.com/sFnw0xNflSi8J0uh/arcgis/rest/services';
export const BOSTON_LAYERS = {
  expired: `${SERVICES}/Analytics_Street_Access_Awareness_Expired_Permits/FeatureServer/0`,
  active: `${SERVICES}/Analytics_Street_Access_Awareness_Active_Permits/FeatureServer/0`,
  future: `${SERVICES}/Analytics_Street_Access_Awareness_Future_Permits/FeatureServer/0`,
} as const;
export type BostonLayer = keyof typeof BOSTON_LAYERS;

/**
 * The only fields requested. Left out: permit_description, free text typed by the applicant that
 * holds names and phone numbers of crews, police details and neighbours; the *_for_map labels,
 * which only restate the type fields; ObjectId, a row number that changes between refreshes.
 * company_name is the permit holder and passes through the company check.
 */
export const BOSTON_FIELDS = [
  'permit_number',
  'permit_type_code',
  'permit_type',
  'permit_work_type_code',
  'permit_work_type',
  'permit_start_date',
  'permit_end_date',
  'company_name',
  'length_estimated',
  'squarefootage_estimated',
  'sam_id',
  'sam_full_address',
] as const;

/** Every row of one layer, cut to the allowlist. Throws unless it got exactly the rows promised. */
export const fetchBostonLayer = async (layer: BostonLayer) =>
  (await fetchLayer(`Boston ${layer}`, BOSTON_LAYERS[layer], BOSTON_FIELDS, 'ObjectId')).map(
    ({ attributes, geometry }) => ({
      layer,
      ...keepAllowed(attributes, BOSTON_FIELDS),
      lon: geometry?.x === undefined ? null : roundDegrees(geometry.x),
      lat: geometry?.y === undefined ? null : roundDegrees(geometry.y),
    }),
  );
