import type { Feature, Geometry } from 'geojson';

// Crews sometimes say what the work protects ("Conduit Installation for Security Cameras"). The
// record is public, but an address search shouldn't hand out a list of where security systems are
// being wired, so that text is withheld and the permit shows its type.
const SECURITY =
  /\b(?:security|surveillance|access control|card readers?|nypd|police|(?:anti|counter)-?terror\w*|bollards?|vehicle barriers?|ballistic)\b/i;
const CAMERAS = /\b(?:cctv|cameras?)\b/i;
// Sewer crews say CCTV or camera for televising a pipe, which is ordinary utility work.
const PIPE_INSPECTION =
  /\b(?:sewers?|pipes?|laterals?|mains?|culverts?|drains?|inspect\w*|televis\w*)\b/i;

// DOT's speed, red light and bus lane cameras are enforcement the city publishes, not security.
const TRAFFIC_CAMERAS =
  /\b(?:speed|red light|bus lane|traffic|toll)\s+(?:enforcement\s+)?cameras?\b/i;

export const isSensitiveText = (text: string) =>
  SECURITY.test(text) ||
  (CAMERAS.test(text) && !PIPE_INSPECTION.test(text) && !TRAFFIC_CAMERAS.test(text));

interface FreeText {
  purpose?: string;
  locationNote?: string;
}

const withoutSensitive = <T extends FreeText>(record: T): T =>
  (record.purpose && isSensitiveText(record.purpose)) ||
  (record.locationNote && isSensitiveText(record.locationNote))
    ? {
        ...record,
        purpose: record.purpose && isSensitiveText(record.purpose) ? undefined : record.purpose,
        locationNote:
          record.locationNote && isSensitiveText(record.locationNote)
            ? undefined
            : record.locationNote,
      }
    : record;

/** Permit groups with security text withheld, for cells built before the build withheld it. */
export const withholdSensitive = <P extends { permits: FreeText[] }>(
  groups: Feature<Geometry, P>[],
): Feature<Geometry, P>[] =>
  groups.map((group) =>
    group.properties.permits.some(
      (record) =>
        (record.purpose && isSensitiveText(record.purpose)) ||
        (record.locationNote && isSensitiveText(record.locationNote)),
    )
      ? {
          ...group,
          properties: {
            ...group.properties,
            permits: group.properties.permits.map(withoutSensitive),
          },
        }
      : group,
  );
