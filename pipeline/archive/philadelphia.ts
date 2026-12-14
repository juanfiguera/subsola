import { fetchLayer, roundDegrees } from './arcgis';
import { keepAllowed } from './massachusetts';

/**
 * Philadelphia's lane closure permits (Streets Department), current and future only: a permit
 * leaves the layer once it ends, so the nightly copy is the only history. Utility excavation is
 * one permit type among closures for parking, equipment and events. See docs/archive.md.
 */

export const PHILADELPHIA_LAYER =
  'https://services.arcgis.com/fLeGjb7u4uXqeF9q/ArcGIS/rest/services/LaneClosure_Master/FeatureServer/0';

/**
 * The only fields requested; the layer names no person or company. Left out: objectid, a row
 * number, and Shape__Length, which the line itself gives. The address is a block ("1400 block of
 * FRANKFORD AVE"), and purpose passes through the contact check like any text.
 */
export const PHILADELPHIA_FIELDS = [
  'permitnumber',
  'permittype',
  'occupancytype',
  'type',
  'status',
  'effectivedate',
  'expirationdate',
  'raindate',
  'purpose',
  'address',
  'seg_id',
] as const;

/** Every closure in the layer, cut to the allowlist, with its line in WGS84. */
export const fetchPhiladelphia = async () =>
  (await fetchLayer('Philadelphia', PHILADELPHIA_LAYER, PHILADELPHIA_FIELDS, 'objectid')).map(
    ({ attributes, geometry }) => ({
      ...keepAllowed(attributes, PHILADELPHIA_FIELDS),
      paths:
        geometry?.paths?.map((path) =>
          path.map(([lon, lat]) => [roundDegrees(lon!), roundDegrees(lat!)]),
        ) ?? null,
    }),
  );
