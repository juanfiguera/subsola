import { z } from 'zod';
import type { Feature, Geometry, Position } from 'geojson';
import { distanceMeters } from '../../src/geo';
import { shownHolder } from '../../src/sources/holders';
import { scrubContacts, scrubPurpose } from '../../src/sources/permits';
import { byPermitDayDesc, permitDay } from '../../src/sources/permitDay';
import {
  WORK_KINDS,
  WORK_LABELS,
  type WorkGroupProperties,
  type WorkRecord,
} from '../../src/sources/work';
import { LOT_WORK_REACH_M, openWork } from '../../src/streetWork';
import { isOpenOn } from '../../src/work';
import { titleCase } from '../../src/ui/dom';

/**
 * Non-utility street work in the MCP answers: borings, tree pits, poles, curbs, paving, city
 * contracts. New York only; null in the answers elsewhere, where cities publish no such permits.
 */

export const MAX_OTHER_WORK = 10;
const LOT_RECENT_WORK = 8;

export const otherWorkItemSchema = z.object({
  permitNumber: z.string(),
  kind: z.enum(WORK_KINDS),
  label: z.string().describe('"Borings and test pits"'),
  permittee: z
    .string()
    .describe('A company by name; a holder that may be a person is shown under one label'),
  work: z.string(),
  issued: z.string().nullable(),
  workStart: z.string().nullable(),
  workEnd: z.string().nullable(),
  permittedToday: z.boolean(),
  scheduled: z.boolean().describe('The work starts after today'),
  street: z.string(),
  distanceM: z.number().describe('Meters from the address to the block the permit is filed on'),
});

export type OtherWorkItem = z.infer<typeof otherWorkItemSchema>;

const NOTE =
  "Street openings that aren't utility work. They cut the street or sidewalk but are not evidence of a line, so no line is placed from them.";

export const lotOtherWorkSchema = z
  .object({
    permittedToday: z.array(otherWorkItemSchema),
    recent: z.array(otherWorkItemSchema).describe(`The newest, up to ${LOT_RECENT_WORK}`),
  })
  .nullable()
  .describe(
    `${NOTE} On the street in front of the address (within ${LOT_WORK_REACH_M} m). New York only; null elsewhere`,
  );

export const nearbyOtherWorkSchema = z
  .object({
    total: z.number().describe('Permits on record that match, before the cap'),
    permittedToday: z.number(),
    open: z
      .array(otherWorkItemSchema)
      .describe(`Permitted today, soonest ending first, up to ${MAX_OTHER_WORK}`),
    recent: z.array(otherWorkItemSchema).describe(`The newest, up to ${MAX_OTHER_WORK}`),
  })
  .nullable()
  .describe(
    `${NOTE} Within the same radius, since_year and permitted_today. New York only; null elsewhere, and null when a utility was asked for`,
  );

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Each permit once, on its nearest block, newest first. */
const nearestWithin = (
  origin: Position,
  groups: Feature<Geometry, WorkGroupProperties>[],
  radiusM: number,
) => {
  const nearest = new Map<string, { record: WorkRecord; distanceM: number }>();
  for (const group of groups) {
    const distanceM = distanceMeters(origin, group.geometry);
    if (!(distanceM <= radiusM)) continue;
    for (const record of group.properties.permits) {
      const seen = nearest.get(record.permitNumber);
      if (!seen || distanceM < seen.distanceM)
        nearest.set(record.permitNumber, { record, distanceM });
    }
  }
  return [...nearest.values()].sort(
    (a, b) => byPermitDayDesc(a.record, b.record) || a.distanceM - b.distanceM,
  );
};

const item = (record: WorkRecord, distanceM: number, today: string): OtherWorkItem => ({
  permitNumber: record.permitNumber,
  kind: record.work,
  label: WORK_LABELS[record.work],
  permittee: shownHolder(record.permittee),
  work: tidy((record.purpose && scrubPurpose(record.purpose)) || titleCase(record.type)),
  issued: record.issued ?? null,
  workStart: record.workStart ?? null,
  workEnd: record.workEnd ?? null,
  permittedToday: isOpenOn(record, today),
  scheduled: Boolean(record.workStart && record.workStart > today),
  street: tidy(scrubContacts(record.street)),
  distanceM: Math.round(distanceM),
});

export const lotOtherWork = (
  origin: Position,
  groups: Feature<Geometry, WorkGroupProperties>[] | null,
  today: string,
): z.infer<typeof lotOtherWorkSchema> => {
  if (!groups) return null;
  const found = nearestWithin(origin, groups, LOT_WORK_REACH_M);
  const distance = new Map(found.map(({ record, distanceM }) => [record.permitNumber, distanceM]));
  return {
    permittedToday: openWork(
      found.map(({ record }) => record),
      today,
    ).map((record) => item(record, distance.get(record.permitNumber)!, today)),
    recent: found
      .slice(0, LOT_RECENT_WORK)
      .map(({ record, distanceM }) => item(record, distanceM, today)),
  };
};

export const nearbyOtherWork = (
  origin: Position,
  groups: Feature<Geometry, WorkGroupProperties>[] | null,
  {
    radiusM,
    sinceYear,
    permittedToday,
    today,
  }: {
    radiusM: number;
    sinceYear: number | null;
    permittedToday: boolean;
    today: string;
  },
): z.infer<typeof nearbyOtherWorkSchema> => {
  if (!groups) return null;
  const matching = nearestWithin(origin, groups, radiusM).filter(({ record }) => {
    const day = permitDay(record);
    if (sinceYear !== null && !(day && Number(day.slice(0, 4)) >= sinceYear)) return false;
    return !permittedToday || isOpenOn(record, today);
  });
  const open = matching
    .filter(({ record }) => isOpenOn(record, today))
    .sort((a, b) => (a.record.workEnd ?? '').localeCompare(b.record.workEnd ?? ''));
  return {
    total: matching.length,
    permittedToday: open.length,
    open: open
      .slice(0, MAX_OTHER_WORK)
      .map(({ record, distanceM }) => item(record, distanceM, today)),
    recent: matching
      .slice(0, MAX_OTHER_WORK)
      .map(({ record, distanceM }) => item(record, distanceM, today)),
  };
};

const when = (work: OtherWorkItem) =>
  work.issued ? work.issued : work.workStart ? `starts ${work.workStart}` : 'undated';

/** The answers' text for street work: open jobs once each, then the newest permits. */
export const otherWorkText = (
  open: OtherWorkItem[],
  recent: OtherWorkItem[],
  { where, total }: { where: string; total?: number },
) => {
  const lines: string[] = [];
  // One holder's crew often holds a permit per block for the same job: said once.
  const jobs = new Map<string, OtherWorkItem>();
  for (const work of open) jobs.set(`${work.permittee}|${work.kind}|${work.workEnd}`, work);
  lines.push(
    jobs.size
      ? `Other street work permitted today ${where} (not utility work, so no line is placed from it): ${[
          ...jobs.values(),
        ]
          .map(
            (work) =>
              `${work.permittee}, ${work.label.toLowerCase()} until ${work.workEnd ?? 'an unlisted date'}`,
          )
          .join('; ')}.`
      : `Other street work permitted today ${where} (borings, tree pits, poles, curbs, paving): none on record.`,
  );
  if (recent.length) {
    lines.push(
      `${total !== undefined && total > recent.length ? `Newest ${recent.length} of ${total}` : 'Recent'} other street work permits (date | kind | permit holder | work | street):`,
    );
    for (const work of recent)
      lines.push(
        `- ${[when(work), work.label, work.permittee, work.work, `${work.street || 'street not listed'}, ${work.distanceM} m away`].join(' | ')}`,
      );
  }
  return lines;
};
