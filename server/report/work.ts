import type { Feature, Geometry, Position } from 'geojson';
import { distanceMeters } from '../../src/geo';
import { shownHolder } from '../../src/sources/holders';
import { byPermitDayDesc, permitDay } from '../../src/sources/permitDay';
import {
  WORK_KINDS,
  WORK_LABELS,
  type WorkGroupProperties,
  type WorkKind,
  type WorkRecord,
} from '../../src/sources/work';
import { isOpenOn } from '../../src/work';
import type { BlockOtherWork, BlockWorkItem } from './blockSchema';

/**
 * The block report's non-utility street work (borings, tree pits, poles, curbs): counted over
 * the same radius as the utility permits, each permit once however many blocks it names.
 */

export const RECENT_WORK = 15;
export const OPEN_WORK = 20;
// A lot's own street: its middle is about half a lot deep, the street's middle about as far again.
export const LOT_WORK_REACH_M = 30;

const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;

const workItem = (record: WorkRecord, today: string): BlockWorkItem => ({
  permit: record.permitNumber,
  kind: record.work,
  label: WORK_LABELS[record.work],
  type: record.type,
  holder: shownHolder(record.permittee),
  street: record.street.replace(/\s+/g, ' ').trim(),
  issued: record.issued ?? null,
  workStart: record.workStart ?? null,
  workEnd: record.workEnd ?? null,
  purpose: record.purpose ?? null,
  openToday: isOpenOn(record, today),
});

const recordsWithin = (
  origin: Position,
  groups: Feature<Geometry, WorkGroupProperties>[],
  radiusM: number,
) => {
  const permits = new Map<string, WorkRecord>();
  for (const group of groups) {
    if (!(distanceMeters(origin, group.geometry) <= radiusM)) continue;
    for (const record of group.properties.permits) permits.set(record.permitNumber, record);
  }
  return [...permits.values()];
};

export const otherWorkSummary = (
  origin: Position,
  groups: Feature<Geometry, WorkGroupProperties>[],
  radiusM: number,
  today: string,
): BlockOtherWork => {
  const records = recordsWithin(origin, groups, radiusM).sort(byPermitDayDesc);
  const days = records
    .map(permitDay)
    .filter((day): day is string => Boolean(day))
    .sort();
  const yearAgo = yearBefore(today);
  const open = records
    .filter((record) => isOpenOn(record, today))
    .sort((a, b) => (a.workEnd ?? '').localeCompare(b.workEnd ?? ''));
  const counts = new Map<WorkKind, number>();
  for (const record of records) counts.set(record.work, (counts.get(record.work) ?? 0) + 1);
  return {
    radiusM,
    total: records.length,
    firstDay: days[0] ?? null,
    lastDay: days.at(-1) ?? null,
    lastTwelveMonths: days.filter((day) => day > yearAgo && day <= today).length,
    permittedToday: open.length,
    byKind: WORK_KINDS.filter((kind) => counts.has(kind))
      .map((kind) => ({ kind, label: WORK_LABELS[kind], count: counts.get(kind)! }))
      .sort((a, b) => b.count - a.count),
    open: open.slice(0, OPEN_WORK).map((record) => workItem(record, today)),
    recent: records.slice(0, RECENT_WORK).map((record) => workItem(record, today)),
  };
};

/** Street work permitted today on the street in front of one lot, soonest ending first. */
export const lotWorkToday = (
  center: Position,
  groups: Feature<Geometry, WorkGroupProperties>[],
  today: string,
): BlockWorkItem[] =>
  recordsWithin(center, groups, LOT_WORK_REACH_M)
    .filter((record) => isOpenOn(record, today))
    .sort((a, b) => (a.workEnd ?? '').localeCompare(b.workEnd ?? ''))
    .map((record) => workItem(record, today));
