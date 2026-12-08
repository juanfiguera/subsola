import type { Feature, Geometry, Position } from 'geojson';
import { distanceMeters } from './geo';
import { byPermitDayDesc } from './sources/permitDay';
import type { WorkGroupProperties, WorkRecord } from './sources/work';
import { isOpenOn } from './work';

/**
 * Non-utility street work (borings, tree pits, poles, curbs) near a point, as the lot report and
 * the block report read it.
 */

// A lot's own street: its middle is about half a lot deep, the street's middle about as far again.
export const LOT_WORK_REACH_M = 30;
const LOT_RECENT_WORK = 8;

/** Every permit on a block within `radiusM`, each once however many blocks it names, newest first. */
export const workRecordsWithin = (
  origin: Position,
  groups: Feature<Geometry, WorkGroupProperties>[],
  radiusM: number,
): WorkRecord[] => {
  const permits = new Map<string, WorkRecord>();
  for (const group of groups) {
    if (!(distanceMeters(origin, group.geometry) <= radiusM)) continue;
    for (const record of group.properties.permits) permits.set(record.permitNumber, record);
  }
  return [...permits.values()].sort(byPermitDayDesc);
};

/** Permitted today, soonest ending first. */
export const openWork = (records: WorkRecord[], today: string) =>
  records
    .filter((record) => isOpenOn(record, today))
    .sort((a, b) => (a.workEnd ?? '').localeCompare(b.workEnd ?? ''));

export interface LotStreetWork {
  open: WorkRecord[];
  recent: WorkRecord[];
}

/** The street work on one lot's street: what's open today and the newest permits. */
export const lotStreetWork = (
  origin: Position,
  groups: Feature<Geometry, WorkGroupProperties>[],
  today: string,
): LotStreetWork => {
  const records = workRecordsWithin(origin, groups, LOT_WORK_REACH_M);
  return { open: openWork(records, today), recent: records.slice(0, LOT_RECENT_WORK) };
};
