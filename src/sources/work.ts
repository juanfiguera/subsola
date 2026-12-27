import type { PermitRecord } from './permits';
import type { DetailRef } from './cellDetail';

/**
 * Street work that isn't a utility: the rest of NYC DOT's street opening permits. Borings, tree
 * pits, sign and light poles, curbs, paving and city contracts all cut the street or sidewalk, and
 * a crew about to dig wants to know about them, but none is evidence of a line, so they never draw
 * one. Kept apart from utility permits for that reason. Kept out of permits.ts, which the map
 * loads lazily, so cards can read the kinds and labels.
 */

export const STREET_OPENING_SERIES = 'STREET OPENING PERMIT';

/** The rows the build downloads on top of utility permits: every street opening. */
export const STREET_OPENING_FILTER = `permitseriesshortdesc = '${STREET_OPENING_SERIES}'`;

export const WORK_KINDS = [
  'borings',
  'trees',
  'signals',
  'sidewalk',
  'paving',
  'contract',
  'other',
] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export const WORK_LABELS: Record<WorkKind, string> = {
  borings: 'Borings and test pits',
  trees: 'Tree pits',
  signals: 'Signals, lights and poles',
  sidewalk: 'Curb and sidewalk',
  paving: 'Paving and restoration',
  contract: 'Reconstruction contracts',
  other: 'Other street work',
};

// Filed in the street opening series but open nothing worth showing: a request to work during an
// embargo, a canopy, material stored for later, a record-keeping permit, a type DOT itself lost.
const NOT_WORK =
  /EMBARGO|ERECT CANOPY|STORAGE OF MAT|STO\.? OF MAT|PERMIT OF RECORD|DESCRIPTION NOT FOUND/;

// Order matters: "SIDEWALK RECONSTRUCTION CONTRACTS" is sidewalk work, "TRAFFIC STREET LIGHT" a
// signal, "CORE RE-DIG" a boring, before the broader words below catch them.
const KINDS: [WorkKind, RegExp][] = [
  ['borings', /BORING|CORES\b|CORE RE-DIG|TEST PIT|MONITORING WELL/],
  ['trees', /TREE PIT/],
  ['signals', /TRAFFIC|STREET LIGHT|POLE|FIRE ALARM/],
  [
    'sidewalk',
    /CURB|SIDEWALK|FENCE|BUS SHELTER|FURNITURE|NEWSSTAND|KIOSK|LEADER DRAIN|CHARGING STATION/,
  ],
  ['paving', /PAVE|PAVING|MILLING|RESTORATION|RE-DIG|HARDWARE|CASTING/],
  ['contract', /RECONSTRUCTION|RAPID TRANSIT|BRIDGES|NYS DOT|ARMY CORPS|E\.D\.C\.|SCA - CONTRACT/],
];

/**
 * What kind of street work a non-utility NYC permit is, or null when it isn't a street opening
 * or opens nothing worth showing. Call it only for rows `classifyPermit` turned down.
 */
export const classifyWork = (type: string, series: string | undefined): WorkKind | null => {
  if (series?.trim().toUpperCase() !== STREET_OPENING_SERIES) return null;
  const t = type.toUpperCase();
  if (NOT_WORK.test(t)) return null;
  return KINDS.find(([, pattern]) => pattern.test(t))?.[0] ?? 'other';
};

/** One permit for street work, as the map, the report and the PDF read it. */
export type WorkRecord = Omit<PermitRecord, 'utility' | 'mentionsMain'> & { work: WorkKind };

export interface WorkGroupProperties {
  /** The block, so a block loaded from two overlapping cells is kept once. */
  key: string;
  count: number;
  firstYear: number | null;
  lastYear: number | null;
  /** Newest first. */
  permits: WorkRecord[];
  geometryKind: 'segment' | 'point';
  /** Set while the permits' purposes and statuses wait in a cell's detail file (cellDetail.ts). */
  detailIn?: DetailRef;
}
