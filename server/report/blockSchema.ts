import { z } from 'zod';
import { recentDigsOutput, whatsUnderOutput } from '../mcp/answers';
import { WORK_KINDS } from '../../src/sources/work';

/**
 * The block report's response, version 1. Add-only: a field may be added, never renamed, retyped
 * or removed, so a consumer written against v1 (the hosted PDF service) keeps working. A change
 * that can't be made that way goes to /api/report/v2/block. Documented in docs/biz-api.md.
 */

export const BLOCK_REPORT_VERSION = 1;

const utilityEnum = whatsUnderOutput.shape.utilities.element.shape.utility;

export const blockWorkItemSchema = z.object({
  permit: z.string().describe('The city permit number'),
  kind: z.enum(WORK_KINDS),
  label: z.string().describe('"Borings and test pits"'),
  type: z.string().describe('The permit type as the city files it'),
  holder: z
    .string()
    .describe('A company by name; a holder that may be a person is shown under one label'),
  street: z.string().describe('"37 STREET between 34 AVENUE and BROADWAY"'),
  issued: z.string().nullable().describe('YYYY-MM-DD'),
  workStart: z.string().nullable().describe('YYYY-MM-DD'),
  workEnd: z.string().nullable().describe('YYYY-MM-DD'),
  purpose: z.string().nullable().describe('What the holder wrote, contacts removed'),
  openToday: z.boolean().describe("The work window includes today's date"),
});

export const blockOtherWorkSchema = z
  .object({
    radiusM: z.number(),
    total: z.number().describe('Permits within radiusM over the whole published history'),
    firstDay: z.string().nullable(),
    lastDay: z.string().nullable(),
    lastTwelveMonths: z.number(),
    permittedToday: z.number().describe("Permits whose work window includes today's date"),
    byKind: z
      .array(z.object({ kind: z.enum(WORK_KINDS), label: z.string(), count: z.number() }))
      .describe('Every kind with a permit, most first'),
    open: z.array(blockWorkItemSchema).describe('Permitted today, soonest ending first, up to 20'),
    recent: z.array(blockWorkItemSchema).describe('The newest, up to 15'),
  })
  .describe(
    "Street openings that aren't utility work: borings and test pits, tree pits, signals and poles, curbs and sidewalks, paving, city contracts. They place no line. New York only; empty where the records have none",
  );

export const blockLotSchema = z.object({
  bbl: z.string().describe('Borough, block and lot, 10 digits'),
  lot: z.string().nullable().describe('"Tax block 628, lot 12"'),
  address: z.string().describe("The lot's address as DEP's service line inventory files it"),
  report: whatsUnderOutput.describe('The same lot report the MCP whats_under tool answers'),
  otherWorkToday: z
    .array(blockWorkItemSchema)
    .describe("Non-utility street work permitted today on the lot's street, soonest ending first"),
});

export const blockLineSchema = z.object({
  utility: utilityEnum,
  label: z.string(),
  placement: z.enum(['surveyed', 'permits', 'inferred']),
  placedBy: z.string(),
  confidence: z.string(),
  depthSummary: z.string(),
  lotsFronting: z.number().describe('Lots on the block whose report lists this line out front'),
  nearestFt: z.number().describe('The shortest distance from any of those lot lines'),
  permitsOnBlock: z
    .number()
    .nullable()
    .describe(
      "The permits that placed this line in front of one lot: the lot's frontage with the most. Not every permit for this utility around the block; see permits.summary.byUtility",
    ),
  permitYears: z.string().nullable().describe('The years of those same permits, "1991 to 2026"'),
});

export const blockPermitSummarySchema = z
  .object({
    total: z.number().describe('Permits within radiusM over the whole published history'),
    firstDay: z.string().nullable().describe('The oldest permit day, YYYY-MM-DD'),
    lastDay: z.string().nullable().describe('The newest permit day, YYYY-MM-DD'),
    lastTwelveMonths: z.number().describe('Permits dated in the year up to today'),
    permittedToday: z.number().describe("Permits whose work window includes today's date"),
    byUtility: z
      .array(z.object({ utility: utilityEnum, count: z.number() }))
      .describe('Every utility with a permit, most first'),
    topHolders: z
      .array(z.object({ name: z.string(), count: z.number() }))
      .describe(
        'The 8 holders with the most permits, most first. Names that may be a person are counted together under one label, as on the insights page',
      ),
  })
  .describe('Counted over every permit within radiusM, not only the newest listed in digs');

export const blockReportV1 = z.object({
  version: z.literal(BLOCK_REPORT_VERSION),
  requestedAddress: z.string(),
  matchedAddress: z.string(),
  matchDiffers: z.boolean(),
  city: z.string(),
  cityId: z.string(),
  recordsAsOf: z.string().describe('When the records were last built, ISO 8601'),
  generatedAt: z.string().describe('When this response was made, ISO 8601'),
  incomplete: z.boolean().describe('Some map data failed to load; the answer may miss records'),
  block: z.object({
    name: z.string().describe('"Queens tax block 628"'),
    borough: z.string(),
    boroughCode: z.string().describe('1 Manhattan, 2 Bronx, 3 Brooklyn, 4 Queens, 5 Staten Island'),
    taxBlock: z.string().describe('Five digits, zero-padded'),
  }),
  lotsOnBlock: z.number().describe("Lots on the block in DEP's inventory within reach"),
  lotsShown: z.number(),
  lotCap: z.number(),
  lots: z.array(blockLotSchema),
  lines: z.array(blockLineSchema),
  permits: z.object({
    radiusM: z.number(),
    total: z.number(),
    shown: z.number(),
    digs: recentDigsOutput.shape.digs,
    summary: blockPermitSummarySchema,
  }),
  otherWork: blockOtherWorkSchema,
  notice: z.string(),
  call811: whatsUnderOutput.shape.call811,
  mapUrl: z.string().describe('The block on subsola.com'),
  credits: z.string(),
});

export type BlockReportV1 = z.infer<typeof blockReportV1>;
export type BlockLine = z.infer<typeof blockLineSchema>;
export type BlockPermitSummary = z.infer<typeof blockPermitSummarySchema>;
export type BlockOtherWork = z.infer<typeof blockOtherWorkSchema>;
export type BlockWorkItem = z.infer<typeof blockWorkItemSchema>;
