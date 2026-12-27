import { z } from 'zod';
import type { Feature, Geometry } from 'geojson';
import type { PermitDataset, PermitGroupProperties, PermitRecord } from './permits';
import { WORK_KINDS, type WorkGroupProperties, type WorkRecord } from './work';
import { UTILITY_KINDS } from '../utilities';
import type { DetailRef } from './cellDetail';

/**
 * Permits as cells carry them from format 2 on. A dense New York cell was four fifths permit
 * text, and a phone holding 48 of them ran out of memory, so each permit is a row of numbers
 * pointing into the cell's tables of repeated strings (holders, types, streets), with dates as
 * day numbers. Everything placement and the overview read stays here. The two fields only a card,
 * the lot report or the MCP answer read, purpose and status, move to the cell's detail file
 * (cellDetail.ts).
 *
 * A row: [permitNumber, dataset, type, permittee, street, issued, workStart, workEnd,
 * locationNote, flags], then the work kind for street work. Text slots are indexes into `text`,
 * -1 for none; dates are days since 1970-01-01, the text itself if it isn't a plain date, or
 * null for none.
 */

const MAIN = 1;
const NO_OPENING = 2;
const RENEWAL = 4;
const EXTENSION = 8;

const DAY_MS = 86_400_000;
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every field of a permit record, sorted into the row, the group or the detail file. A field
 * added to PermitRecord fails to compile here until it's given a place, so none is dropped
 * unnoticed.
 */
export const RECORD_FIELDS = {
  permitNumber: 'row',
  utility: 'group',
  type: 'row',
  permittee: 'row',
  issued: 'row',
  workStart: 'row',
  workEnd: 'row',
  status: 'detail',
  street: 'row',
  purpose: 'detail',
  locationNote: 'row',
  mentionsMain: 'row',
  dataset: 'row',
  noOpening: 'row',
  renews: 'row',
} as const satisfies Record<keyof PermitRecord, 'row' | 'group' | 'detail'>;

export const textTablesSchema = z.object({
  dataset: z.array(z.string()).default([]),
  type: z.array(z.string()).default([]),
  permittee: z.array(z.string()).default([]),
  street: z.array(z.string()).default([]),
  note: z.array(z.string()).default([]),
  work: z.array(z.string()).default([]),
});

export type TextTables = z.infer<typeof textTablesSchema>;
type TableName = keyof TextTables;
type Row = (string | number | null)[];

/*
 * Each group's outline is checked; its rows are checked as they're read rather than by a schema,
 * since a schema over every slot of every row cost more than parsing the cell, and a bad slot
 * still throws, naming the cell.
 */
const year = z.number().nullable();
const geometryKind = z.enum(['segment', 'point']);
const rows = z.array(z.array(z.unknown()));

const thinGroup = <P extends z.ZodRawShape>(properties: P) =>
  z.object({
    type: z.literal('Feature'),
    geometry: z.object({ type: z.string() }).loose(),
    properties: z.object(properties),
  });

export const thinPermitGroupsSchema = z
  .array(
    thinGroup({
      key: z.string(),
      utility: z.enum(UTILITY_KINDS),
      count: z.number(),
      firstYear: year,
      lastYear: year,
      mainCount: z.number(),
      geometryKind,
      rows,
    }),
  )
  .default([]);

export const thinWorkGroupsSchema = z
  .array(
    thinGroup({
      key: z.string(),
      count: z.number(),
      firstYear: year,
      lastYear: year,
      geometryKind,
      rows,
    }),
  )
  .default([]);

type GroupOutline<P> = Omit<P, 'permits' | 'detailIn'>;

export interface ThinPermitLayers {
  text: TextTables;
  permitGroups: Feature<Geometry, GroupOutline<PermitGroupProperties> & { rows: Row[] }>[];
  workGroups: Feature<Geometry, GroupOutline<WorkGroupProperties> & { rows: Row[] }>[];
}

// Shared by every cell read in a visit, so a day used by thousands of permits is one string.
const dateTexts = new Map<number, string>();

const dateOf = (day: number): string => {
  let text = dateTexts.get(day);
  if (text === undefined) {
    text = new Date(day * DAY_MS).toISOString().slice(0, 10);
    dateTexts.set(day, text);
  }
  return text;
};

/* Writing, for pipeline/build.ts */

const dayOf = (date: string | undefined): number | string | null => {
  if (date === undefined) return null;
  if (!PLAIN_DATE.test(date)) return date;
  const day = Date.parse(`${date}T00:00:00Z`) / DAY_MS;
  // A date that doesn't exist ("2023-02-30") is kept as text, so it reads back as written.
  return Number.isInteger(day) && dateOf(day) === date ? day : date;
};

const flagsOf = (record: WorkRecord | PermitRecord) =>
  ('mentionsMain' in record && record.mentionsMain ? MAIN : 0) |
  (record.noOpening ? NO_OPENING : 0) |
  (record.renews === 'renewal' ? RENEWAL : 0) |
  (record.renews === 'extension' ? EXTENSION : 0);

const byCountThenText = ([a, countA]: [string, number], [b, countB]: [string, number]) =>
  countB - countA || (a < b ? -1 : a > b ? 1 : 0);

/**
 * Each table lists its strings most used first, so the commonest get the shortest indexes; ties go
 * alphabetically, so the same records always make the same bytes and upload skips the cell.
 */
const buildTables = (records: (PermitRecord | WorkRecord)[]) => {
  const counts: Record<TableName, Map<string, number>> = {
    dataset: new Map(),
    type: new Map(),
    permittee: new Map(),
    street: new Map(),
    note: new Map(),
    work: new Map(),
  };
  const count = (table: TableName, value: string | undefined) => {
    if (value !== undefined) counts[table].set(value, (counts[table].get(value) ?? 0) + 1);
  };
  for (const record of records) {
    count('dataset', record.dataset);
    count('type', record.type);
    count('permittee', record.permittee);
    count('street', record.street);
    count('note', record.locationNote);
    if ('work' in record) count('work', record.work);
  }
  const order = (table: TableName) =>
    [...counts[table].entries()].sort(byCountThenText).map(([value]) => value);
  const text: TextTables = {
    dataset: order('dataset'),
    type: order('type'),
    permittee: order('permittee'),
    street: order('street'),
    note: order('note'),
    work: order('work'),
  };
  const indexes = new Map(
    (Object.keys(text) as TableName[]).map((table) => [
      table,
      new Map(text[table].map((value, index) => [value, index])),
    ]),
  );
  const at = (table: TableName, value: string | undefined) =>
    value === undefined ? -1 : indexes.get(table)!.get(value)!;
  return { text, at };
};

/** A cell's permit and street work groups as format 2 rows and tables, without the detail. */
export const thinPermitLayers = (
  permitGroups: Feature<Geometry, PermitGroupProperties>[],
  workGroups: Feature<Geometry, WorkGroupProperties>[],
): ThinPermitLayers => {
  const { text, at } = buildTables([
    ...permitGroups.flatMap((group) => group.properties.permits),
    ...workGroups.flatMap((group) => group.properties.permits),
  ]);
  const rowOf = (record: PermitRecord | WorkRecord): Row => [
    record.permitNumber,
    at('dataset', record.dataset),
    at('type', record.type),
    at('permittee', record.permittee),
    at('street', record.street),
    dayOf(record.issued),
    dayOf(record.workStart),
    dayOf(record.workEnd),
    at('note', record.locationNote),
    flagsOf(record),
    ...('work' in record ? [at('work', record.work)] : []),
  ];
  return {
    text,
    permitGroups: permitGroups.map(({ type, geometry, properties }) => {
      const { permits, ...outline } = properties;
      for (const record of permits)
        if (record.utility !== outline.utility)
          throw new Error(
            `Permit ${record.permitNumber} is ${record.utility} in the ${outline.utility} group ${outline.key}; rows take their group's utility`,
          );
      return { type, geometry, properties: { ...outline, rows: permits.map(rowOf) } };
    }),
    workGroups: workGroups.map(({ type, geometry, properties }) => {
      const { permits, ...outline } = properties;
      return { type, geometry, properties: { ...outline, rows: permits.map(rowOf) } };
    }),
  };
};

/* Reading, for the app, the MCP server and the insights build */

const createReader = (cellKey: string, text: TextTables) => {
  const fail = (what: string, value: unknown): never => {
    throw new Error(`Cell ${cellKey}: bad ${what} ${JSON.stringify(value)} in a permit row`);
  };
  const textOf = (table: TableName, value: unknown): string | undefined => {
    if (value === -1) return undefined;
    const found = typeof value === 'number' ? text[table][value] : undefined;
    return found ?? fail(table, value);
  };
  const required = (table: TableName, value: unknown): string =>
    textOf(table, value) ?? fail(table, value);
  const date = (value: unknown): string | undefined => {
    if (value === null) return undefined;
    if (typeof value === 'number' && Number.isInteger(value)) return dateOf(value);
    return typeof value === 'string' ? value : fail('date', value);
  };
  const flags = (value: unknown): number =>
    typeof value === 'number' && Number.isInteger(value) ? value : fail('flags', value);
  const permitNumber = (value: unknown): string =>
    typeof value === 'string' ? value : fail('permit number', value);
  const workKind = (value: unknown) => {
    const kind = WORK_KINDS.find((candidate) => candidate === textOf('work', value));
    return kind ?? fail('work kind', value);
  };

  /** The fields utility permits and street work share. */
  const common = (row: unknown[]) => {
    const bits = flags(row[9]);
    const issued = date(row[5]);
    const record = {
      permitNumber: permitNumber(row[0]),
      type: required('type', row[2]),
      permittee: required('permittee', row[3]),
      ...(issued !== undefined && { issued }),
      workStart: date(row[6]),
      workEnd: date(row[7]),
      street: required('street', row[4]),
      locationNote: textOf('note', row[8]),
      dataset: required('dataset', row[1]) as PermitDataset,
      ...(Boolean(bits & NO_OPENING) && { noOpening: true as const }),
      ...(Boolean(bits & RENEWAL) && { renews: 'renewal' as const }),
      ...(Boolean(bits & EXTENSION) && { renews: 'extension' as const }),
    };
    return { record, bits };
  };

  return {
    permit: (utility: PermitRecord['utility'], row: unknown[]): PermitRecord => {
      const { record, bits } = common(row);
      return { ...record, utility, mentionsMain: Boolean(bits & MAIN) };
    },
    work: (row: unknown[]): WorkRecord => ({ ...common(row).record, work: workKind(row[10]) }),
  };
};

type ThinPermitGroup = z.infer<typeof thinPermitGroupsSchema>[number];
type ThinWorkGroup = z.infer<typeof thinWorkGroupsSchema>[number];

/**
 * A format 2 cell's groups as the app reads them: permits without their purposes and statuses,
 * which withDetail (cellDetail.ts) fills in.
 * With `detailIn` given, each group names the cell whose detail file holds those.
 */
export const readThinPermitLayers = (
  cellKey: string,
  text: TextTables,
  permitGroups: ThinPermitGroup[],
  workGroups: ThinWorkGroup[],
  detailIn: DetailRef | undefined,
): {
  permitGroups: Feature<Geometry, PermitGroupProperties>[];
  workGroups: Feature<Geometry, WorkGroupProperties>[];
} => {
  const read = createReader(cellKey, text);
  const detail = detailIn === undefined ? {} : { detailIn };
  return {
    permitGroups: permitGroups.map(({ geometry, properties: { rows, ...outline } }) => ({
      type: 'Feature',
      // Only its type is checked, as in format 1; the build wrote it from GeoJSON.
      geometry: geometry as unknown as Geometry,
      properties: {
        ...outline,
        permits: rows.map((row) => read.permit(outline.utility, row)),
        ...detail,
      },
    })),
    workGroups: workGroups.map(({ geometry, properties: { rows, ...outline } }) => ({
      type: 'Feature',
      geometry: geometry as unknown as Geometry,
      properties: { ...outline, permits: rows.map(read.work), ...detail },
    })),
  };
};
