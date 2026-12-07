import { lotName } from '../../src/regions';
import type { GeocodedAddress } from '../../src/sources/geocode';
import type { ServiceLot } from '../../src/sources/services';
import { splitBbl } from '../../src/sources/connections';
import { useDepthStandards } from '../../src/depth';
import { placeStreet, lotReportAt } from '../../src/street';
import { activeWork, todayIn } from '../../src/work';
import { distanceMeters } from '../../src/geo';
import { fartherLines } from '../mcp/farther';
import type { Place } from '../mcp/lookup';
import {
  displayAddress,
  mapUrl,
  recentDigsAnswer,
  whatsUnderAnswer,
  type WhatsUnder,
} from '../mcp/answers';
import { BLOCK_REPORT_VERSION, type BlockLine, type BlockReportV1 } from './blockSchema';

/**
 * Every lot on one New York City tax block, each with the same lot report the MCP server's
 * whats_under answers, plus the lines along the block and the permits filed on it. Built from one
 * lookup of one address on the block: the cells around it (CONTEXT_RADIUS_M) are loaded once and
 * every lot is read from them, so a block costs about what one address does plus a little CPU per
 * lot. The hosted PDF service (docs/biz-api.md) is the main reader.
 */

// A Worker has 128 MB and a CPU budget; past this many lots the answer gets slow and large. A
// caller wanting the rest asks again with `lots`.
export const MAX_LOTS = 30;
// The permits around a block: its middle out to its farthest lot, plus about half a street.
const STREET_HALF_M = 20;
// Cells reach CONTEXT_RADIUS_M (260 m) from the address; a radius past this would read past them.
const MAX_PERMIT_RADIUS_M = 220;
export const MAX_BLOCK_PERMITS = 50;

const BOROUGHS: Record<string, string> = {
  '1': 'Manhattan',
  '2': 'Bronx',
  '3': 'Brooklyn',
  '4': 'Queens',
  '5': 'Staten Island',
};

export type BlockFailure =
  | { error: 'outside_coverage'; message: string }
  | { error: 'no_block'; message: string }
  | { error: 'no_lots'; message: string };

export type BlockResult = { ok: true; report: BlockReportV1 } | ({ ok: false } & BlockFailure);

export interface BlockInput {
  place: Place;
  /** The address as it was asked for. */
  requested: string;
  /** Lot numbers ("12") or full BBLs to keep; empty for every lot up to MAX_LOTS. */
  lots: string[];
  now: Date;
}

/** The middle of a lot's outer ring, or null for a lot filed without a shape. */
const lotCenter = (lot: ServiceLot): [number, number] | null => {
  const ring = lot.lot.coordinates[0]?.[0];
  if (!ring?.length) return null;
  // The ring repeats its first point at the end; counting it twice barely moves the middle.
  const sum = ring.reduce<[number, number]>(
    (total, point) => [total[0] + point[0]!, total[1] + point[1]!],
    [0, 0],
  );
  return [sum[0] / ring.length, sum[1] / ring.length];
};

const average = (points: [number, number][]): [number, number] => [
  points.reduce((sum, point) => sum + point[0], 0) / points.length,
  points.reduce((sum, point) => sum + point[1], 0) / points.length,
];

/** Whether a lot was asked for, by its lot number or its whole BBL. */
const wanted = (lot: ServiceLot, asked: string[]) =>
  !asked.length ||
  asked.some((entry) =>
    entry.length === 10 ? entry === lot.bbl : Number(entry) === Number(splitBbl(lot.bbl).lot),
  );

/** The lines out front of every lot, each kind once, with how many lots it runs past. */
export const linesAlong = (reports: Pick<WhatsUnder, 'utilities'>[]): BlockLine[] => {
  const lines = new Map<string, BlockLine>();
  for (const report of reports)
    for (const utility of report.utilities) {
      const key = `${utility.utility}|${utility.label}|${utility.placement}`;
      const seen = lines.get(key);
      if (seen) {
        seen.lotsFronting += 1;
        seen.nearestFt = Math.min(seen.nearestFt, utility.distanceFromLotLineFt);
        if (utility.permitsOnBlock !== null)
          seen.permitsOnBlock = Math.max(seen.permitsOnBlock ?? 0, utility.permitsOnBlock);
        seen.permitYears ??= utility.permitYears;
        continue;
      }
      lines.set(key, {
        utility: utility.utility,
        label: utility.label,
        placement: utility.placement,
        placedBy: utility.placedBy,
        confidence: utility.confidence,
        depthSummary: utility.depth.summary,
        lotsFronting: 1,
        nearestFt: utility.distanceFromLotLineFt,
        permitsOnBlock: utility.permitsOnBlock,
        permitYears: utility.permitYears,
      });
    }
  return [...lines.values()].sort(
    (a, b) => b.lotsFronting - a.lotsFronting || a.nearestFt - b.nearestFt,
  );
};

export const buildBlockReport = ({
  place,
  requested,
  lots: asked,
  now,
}: BlockInput): BlockResult => {
  const { address, region, frame, records, builtAt, cellsMissing, differs } = place;
  if (region.id !== 'nyc')
    return {
      ok: false,
      error: 'outside_coverage',
      message: 'Block reports cover New York City only for now.',
    };
  const ownBbl = address.bbl;
  if (!ownBbl || !/^\d{10}$/.test(ownBbl))
    return {
      ok: false,
      error: 'no_block',
      message: "The city's geocoder gave no tax lot for this address, so its block is unknown.",
    };
  const { borough: boroughCode, block: taxBlock } = splitBbl(ownBbl);
  const prefix = ownBbl.slice(0, 6);

  const onBlock = records.serviceLots
    .filter((lot) => lot.source === 'serviceLines' && lot.bbl.startsWith(prefix))
    .sort((a, b) => a.bbl.localeCompare(b.bbl));
  // The address's own lot leads, so a capped answer still has it.
  const ordered = [
    ...onBlock.filter((lot) => lot.bbl === ownBbl),
    ...onBlock.filter((lot) => lot.bbl !== ownBbl),
  ];
  const chosen = ordered.filter((lot) => wanted(lot, asked)).slice(0, MAX_LOTS);
  if (!chosen.length)
    return {
      ok: false,
      error: 'no_lots',
      message: asked.length
        ? 'None of the lots asked for is on this block in the records.'
        : "DEP's service line inventory has no lots on this block within reach.",
    };

  // Synchronous from here: the placement reads the city's depth standards from a shared slot.
  useDepthStandards(region.depths);
  const placed = placeStreet(frame, records);
  const today = todayIn(region.timeZone, now);
  const active = activeWork(records.permitGroups, today);

  const lotAnswers = chosen.map((lot) => {
    const label = lot.address ? `${lot.address}, ${address.borough}` : address.label;
    const lotAddress: GeocodedAddress = {
      label,
      lngLat: lotCenter(lot) ?? address.lngLat,
      street: undefined,
      borough: address.borough,
      bbl: lot.bbl,
    };
    const report = lotReportAt(frame, lotAddress, records, placed, active);
    const { structured } = whatsUnderAnswer({
      asked: { requested: displayAddress(lotAddress), differs: false },
      farther: fartherLines(report, placed.runs),
      report,
      address: lotAddress,
      region,
      builtAt,
      incomplete: cellsMissing > 0,
      serviceLots: records.serviceLots,
      groups: records.permitGroups,
      today,
    });
    return {
      bbl: lot.bbl,
      lot: lotName(lot.bbl, region),
      address: lot.address,
      center: lotAddress.lngLat,
      report: structured,
    };
  });

  const centers = lotAnswers.map((answer) => answer.center);
  const middle = average(centers);
  const reach = Math.max(
    ...centers.map((center) => distanceMeters(middle, { type: 'Point', coordinates: center })),
  );
  const radiusM = Math.min(MAX_PERMIT_RADIUS_M, Math.round(reach + STREET_HALF_M));
  const digs = recentDigsAnswer({
    asked: { requested, differs },
    address: { ...address, lngLat: middle },
    region,
    builtAt,
    incomplete: cellsMissing > 0,
    groups: records.permitGroups,
    radiusM,
    sinceYear: null,
    utility: null,
    permittedToday: false,
    today,
    limit: MAX_BLOCK_PERMITS,
  }).structured;

  const shown = displayAddress(address);
  const borough = BOROUGHS[boroughCode] ?? address.borough;
  return {
    ok: true,
    report: {
      version: BLOCK_REPORT_VERSION,
      requestedAddress: requested,
      matchedAddress: shown,
      matchDiffers: differs,
      city: region.name,
      cityId: region.id,
      recordsAsOf: builtAt,
      generatedAt: now.toISOString(),
      incomplete: cellsMissing > 0,
      block: {
        name: `${borough} tax block ${Number(taxBlock)}`,
        borough,
        boroughCode,
        taxBlock,
      },
      lotsOnBlock: onBlock.length,
      lotsShown: lotAnswers.length,
      lotCap: MAX_LOTS,
      lots: lotAnswers.map(({ bbl, lot, address: lotAddress, report }) => ({
        bbl,
        lot,
        address: lotAddress,
        report,
      })),
      lines: linesAlong(lotAnswers.map((answer) => answer.report)),
      permits: { radiusM, total: digs.total, shown: digs.shown, digs: digs.digs },
      notice: digs.notice,
      call811: digs.call811,
      mapUrl: mapUrl(shown),
      credits: digs.credits,
    },
  };
};
