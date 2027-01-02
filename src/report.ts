import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties, PermitRecord } from './sources/permits';
import { onlyGasService } from './sources/gasService';
import { byPermitDayDesc } from './sources/permitDay';
import type { AssetKind } from './sources/assets';
import type { ConnectionPermit } from './sources/connections';
import type { PipeRun } from './scene/build';
import type { ServiceLine } from './scene/services';
import type { DigSpot } from './scene/digSpots';
import type { ActiveWork } from './work';
import type { UtilityKind } from './utilities';
import { closestOnPolyline, distance2, type Vec2 } from './scene/local';
import { isStormDrain, type SurveyedMain } from './sources/mains';
import { addressMatchKey, type SubdivisionStreet } from './sources/streets';
import { streetOfAddress, type LotLine, type NamedStreetPaths } from './frontage';
import { crossesCut, outwardOf, streetAcross } from './streetAcross';

/** One utility's line in the street in front of the lot, as the map draws it. */
export interface MainOutFront {
  utility: UtilityKind;
  ref: string;
  /** From the lot line to the drawn line. Drawn, not surveyed. */
  distanceM: number;
  /** Crew notes that placed the lane; 0 means default spacing. */
  digSpots: number;
  /** No permit on this block; carried on from the rest of the street. */
  assumed: boolean;
  digs: number;
  firstYear: number | null;
  lastYear: number | null;
  /** Permittees by how often they dug this block, most first. */
  permittees: string[];
  /** On the utility's own surveyed route rather than placed from permits. */
  surveyed?: SurveyedMain;
  /** Drawn inside the nearer curb, where the owner lays it on both sides of the street. */
  alongCurb?: true;
  /** At the generic spacing, outside the blocks the city's lane rule covers. */
  outsideRule?: true;
  /** Drawn by rule for a street in a newer subdivision, with no record of it; see subdivisionRule.ts. */
  subdivision?: SubdivisionStreet;
  /** Gas known only from buildings' permits naming gas service, with no dig on the block. */
  gasService?: true;
}

export interface NearbyFixture {
  kind: AssetKind;
  title: string;
  distanceM: number;
}

/** The street out front, seen as a cut across it from this lot's side. */
export interface StreetAcross {
  /** The street's name, as the city labels it. */
  street: string | null;
  /** The way a reader faces with this lot on their left, as a compass word: "north", "southwest". */
  looking: string | null;
  /** From the lot line to the curb across the street, where the city maps its curbs. */
  farCurbM: number | null;
}

export interface LotReport {
  /** Where everything is measured from, and how that was decided. */
  lotLine: LotLine;
  /** Set where the street's name, direction or far curb are known. */
  across?: StreetAcross;
  bbl: string | null;
  water: ServiceLine | null;
  sewer: ServiceLine | null;
  connectionPermits: ConnectionPermit[];
  /**
   * The nearest line of each utility, then every other line the cut across the street crosses
   * (the far side's, a second main), nearest first. One kind can appear more than once.
   */
  mains: MainOutFront[];
  /** Permits open on the blocks out front today. */
  live: PermitRecord[];
  /** The newest permits on the blocks out front. */
  recent: PermitRecord[];
  digSpots: DigSpot[];
  fixtures: NearbyFixture[];
  /** The building's own sewer on its recorded route, where the city maps them (San Francisco, Seattle). */
  sideSewer: SurveyedMain | null;
  /**
   * The mapped house connection nearest the lot line, where the city maps them without the
   * address they serve (Los Angeles).
   */
  nearbySideSewer: { main: SurveyedMain; distanceM: number } | null;
}

export interface LotReportInput {
  bbl: string | undefined;
  services: ServiceLine[];
  connectionPermits: Map<string, ConnectionPermit[]>;
  runs: PipeRun[];
  groups: Feature<Geometry, PermitGroupProperties>[];
  active: ActiveWork[];
  digSpots: DigSpot[];
  fixtures: { kind: AssetKind; title: string; position: Vec2 }[];
  /** "1 DR CARLTON B GOODLETT PL", to find the building's side sewer by address. */
  address?: string;
  /**
   * The lot line from the building's frontage on its named street, for an address point set far
   * back from it (frontage.ts). Used only when no service line places the lot line.
   */
  frontage?: LotLine | null;
  /** The address point, in the frame's meters; the frame's origin unless the view moved on. */
  origin?: Vec2;
  /**
   * Street centerlines and curbs in the frame's meters, to name and measure the street out front
   * (`across`). Without either, the report has no `across`.
   */
  streets?: NamedStreetPaths[];
  curbs?: Vec2[][];
  /** How far the local street grid's north is turned from true north (localGrid.ts). */
  localNorthDeg?: number;
}

interface InReach {
  run: PipeRun;
  distanceM: number;
  /** The run's point nearest the lot line. */
  closest: Vec2;
}

// About a wide street from the lot line: a line farther than this belongs to another street.
const FRONT_REACH_M = 25;
// Denver Water places a line by a point on the building, about 20 m back from the street, so the
// street out front reaches that much farther from it. Dallas Water Utilities' points sit the same
// way, about 27 m back, and WASD's in Miami about 26 m.
const DEN_FRONT_REACH_M = 45;
// Crew notes this close to the lot line describe digs in front of it.
const DIG_SPOT_REACH_M = 40;
const RECENT_PERMITS = 8;
// A Seattle side sewer starts at the building's plumbing; the geocoder's point sits on the
// building or its parcel. One farther than this serves a neighbour.
const SIDE_SEWER_REACH_M = 15;
// LA's house connections are mapped from the sewer to the property line, about a lot's depth from
// its address point, so the nearest one can sit farther off and still serve this lot.
const HOUSE_CONNECTION_REACH_M = 30;
const REPORTED_FIXTURES: AssetKind[] = ['hydrant', 'catch-basin', 'manhole'];
// Two lines of one kind closer than this across the cut are one line filed twice: a block's run
// split where its permits were grouped apart, or a permit lane over the owner's mapped route.
// Drawn lanes of different utilities are kept 1.2 m apart (LANE_GAP_M), and two real mains of
// one utility in a street sit on opposite sides or a lane or more apart, several meters.
const SAME_LINE_M = 2;

// Storm drains and recycled water are lines of their own kind, apart from sewer and water.
const lineKind = (run: PipeRun) =>
  `${run.utility}|${isStormDrain(run.surveyed) ? 'storm' : run.surveyed?.use === 'recycled' ? 'recycled' : ''}`;

// The owner's map first, then permits, then a line carried on or drawn by rule with no record.
const authority = (run: PipeRun) => (run.surveyed ? 0 : run.assumed || run.subdivision ? 2 : 1);

/**
 * Everything the public record says about one lot and the street in front of it. The lot line
 * is where its water service meets the lot; without one, the building's frontage on its street
 * when the address point is set far back (see `frontage`), or else the geocoded point.
 */
export const buildLotReport = (input: LotReportInput): LotReport => {
  const ofLot = (utility: ServiceLine['utility']) =>
    input.services.find((line) => line.lot.bbl === input.bbl && line.utility === utility) ?? null;
  const water = ofLot('water');
  const sewer = ofLot('sewer');
  const placedBy = water ?? sewer;
  const lotLineFrom: LotLine = placedBy
    ? { point: placedBy.b, from: 'service' }
    : (input.frontage ?? { point: input.origin ?? [0, 0], from: 'address' });
  const lotLine: Vec2 = lotLineFrom.point;
  const reach =
    water?.lot.source === 'denServiceLines' ||
    water?.lot.source === 'dalServiceLines' ||
    water?.lot.source === 'miaServiceLines'
      ? DEN_FRONT_REACH_M
      : FRONT_REACH_M;

  const inReach: InReach[] = [];
  for (const run of input.runs) {
    // A building's own sewer isn't a main out front.
    if (run.surveyed?.use === 'side') continue;
    const { distance, point } = closestOnPolyline(run.path, lotLine);
    if (distance <= reach) inReach.push({ run, distanceM: distance, closest: point });
  }
  const closestOfAll = [...inReach].sort((a, b) => a.distanceM - b.distanceM)[0];
  const outward = outwardOf(lotLine, placedBy, closestOfAll?.closest ?? null);
  const crosses = (found: InReach) =>
    outward !== null && crossesCut(lotLine, outward, found.run.path, found.closest);

  // The nearest line of each utility the cut crosses: a report is one cut across one street, so
  // at a corner the cross street's lines aren't in it. A utility none of whose lines the cut
  // crosses keeps its nearest line, so a lot the cut test misreads loses nothing it had. San
  // Diego maps both its water and its sewers, so a mapped main gets a row of its own beside the
  // permits' line (a street can have a large main and the smaller one that serves the lot), and
  // its storm drains and recycled water rows apart from the sewer and water main.
  const byKey = new Map<string, { nearest: InReach; crossing?: InReach }>();
  for (const found of inReach) {
    const { run, distanceM } = found;
    const key = run.surveyed
      ? `surveyed|${run.utility}|${isStormDrain(run.surveyed) || run.surveyed.use === 'recycled' ? run.surveyed.source : ''}`
      : run.utility;
    const best = byKey.get(key);
    const crossing = crosses(found) ? found : undefined;
    if (!best) {
      byKey.set(key, { nearest: found, ...(crossing ? { crossing } : {}) });
      continue;
    }
    if (distanceM < best.nearest.distanceM) best.nearest = found;
    if (crossing && (!best.crossing || distanceM < best.crossing.distanceM))
      best.crossing = crossing;
  }
  // Permits' lines first, then mapped mains, as they were listed before the cut was read.
  const entries = [...byKey.entries()].sort(
    ([a], [b]) => Number(a.startsWith('surveyed|')) - Number(b.startsWith('surveyed|')),
  );
  const kept = entries.map(([, best]) => best.crossing ?? best.nearest);
  // Past the nearest of each, every other line the cut across the street crosses: the far side's
  // lines and a second main of one utility. The owner's own map outranks permits, and permits
  // outrank a line carried on from the rest of the street.
  if (outward) {
    const others = inReach
      .filter((found) => !kept.includes(found))
      .filter(crosses)
      .sort((a, b) => authority(a.run) - authority(b.run) || a.distanceM - b.distanceM);
    for (const found of others) {
      const kind = lineKind(found.run);
      if (
        kept.some(
          (line) =>
            lineKind(line.run) === kind && Math.abs(line.distanceM - found.distanceM) < SAME_LINE_M,
        )
      )
        continue;
      kept.push(found);
    }
  }

  const groupOf = (ref: string) => input.groups[Number(ref.slice('permit-'.length))];
  const mains = kept
    .flatMap(({ run, distanceM }): MainOutFront[] => {
      if (run.surveyed)
        return [
          {
            utility: run.utility,
            ref: run.ref,
            distanceM,
            digSpots: 0,
            assumed: false,
            digs: 0,
            firstYear: null,
            lastYear: null,
            permittees: [],
            surveyed: run.surveyed,
          },
        ];
      if (run.assumed)
        return [
          {
            utility: run.utility,
            ref: run.ref,
            distanceM,
            digSpots: 0,
            assumed: true,
            digs: 0,
            firstYear: null,
            lastYear: null,
            permittees: [],
            ...(run.alongCurb ? { alongCurb: true as const } : {}),
            ...(run.subdivision ? { subdivision: run.subdivision } : {}),
          },
        ];
      const group = groupOf(run.ref);
      if (!group) return [];
      const counts = new Map<string, number>();
      for (const permit of group.properties.permits)
        counts.set(permit.permittee, (counts.get(permit.permittee) ?? 0) + 1);
      return [
        {
          utility: run.utility,
          ref: run.ref,
          distanceM,
          digSpots: run.digSpots,
          assumed: false,
          digs: group.properties.count,
          firstYear: group.properties.firstYear,
          lastYear: group.properties.lastYear,
          permittees: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name),
          ...(run.alongCurb ? { alongCurb: true as const } : {}),
          ...(run.outsideRule ? { outsideRule: true as const } : {}),
          ...(onlyGasService(group.properties.count, group.properties.permits)
            ? { gasService: true as const }
            : {}),
        },
      ];
    })
    .sort((a, b) => a.distanceM - b.distanceM);

  const frontRefs = new Set(mains.map((main) => main.ref));
  const frontPermits = mains.flatMap((main) => groupOf(main.ref)?.properties.permits ?? []);
  const recent = [...new Map(frontPermits.map((p) => [p.permitNumber, p])).values()]
    .sort(byPermitDayDesc)
    .slice(0, RECENT_PERMITS);

  const fixtures = REPORTED_FIXTURES.flatMap((kind) => {
    const closest = input.fixtures
      .filter((fixture) => fixture.kind === kind)
      .map((fixture) => ({ ...fixture, distanceM: distance2(fixture.position, lotLine) }))
      .sort((a, b) => a.distanceM - b.distanceM)[0];
    return closest ? [{ kind, title: closest.title, distanceM: closest.distanceM }] : [];
  });

  const addressKey = input.address ? addressMatchKey(input.address) : null;
  const sideRuns = input.runs.filter((run) => run.surveyed?.use === 'side');
  // San Francisco files each side sewer under an address. Seattle doesn't, so its nearest one to
  // the address point stands in, where the geocoder puts the building.
  const sideSewer =
    sideRuns.find(
      (run) =>
        addressKey !== null &&
        run.surveyed!.address !== null &&
        addressMatchKey(run.surveyed!.address) === addressKey,
    )?.surveyed ??
    sideRuns
      .filter((run) => run.surveyed!.address === null && run.surveyed!.source === 'seaSideSewers')
      .map((run) => ({
        run,
        distance: closestOnPolyline(run.path, input.origin ?? [0, 0]).distance,
      }))
      .filter(({ distance }) => distance <= SIDE_SEWER_REACH_M)
      .sort((a, b) => a.distance - b.distance)[0]?.run.surveyed ??
    null;

  let nearbySideSewer: LotReport['nearbySideSewer'] = null;
  for (const run of input.runs) {
    if (run.surveyed?.source !== 'laSideSewers') continue;
    const { distance } = closestOnPolyline(run.path, lotLine);
    if (
      distance <= HOUSE_CONNECTION_REACH_M &&
      (!nearbySideSewer || distance < nearbySideSewer.distanceM)
    )
      nearbySideSewer = { main: run.surveyed, distanceM: distance };
  }

  const across =
    input.streets || input.curbs
      ? streetAcross({
          lotLine,
          outward,
          streets: input.streets ?? [],
          curbs: input.curbs ?? [],
          addressStreet: input.address ? streetOfAddress(input.address) : null,
          frontageStreet: lotLineFrom.street,
          ...(input.localNorthDeg ? { localNorthDeg: input.localNorthDeg } : {}),
        })
      : null;

  return {
    lotLine: lotLineFrom,
    ...(across && (across.street || across.looking || across.farCurbM !== null) ? { across } : {}),
    sideSewer,
    nearbySideSewer,
    bbl: input.bbl ?? null,
    water,
    sewer,
    connectionPermits: input.bbl ? (input.connectionPermits.get(input.bbl) ?? []) : [],
    mains,
    live: input.active
      .filter((work) => frontRefs.has(`permit-${work.groupIndex}`))
      .map((work) => work.record),
    recent,
    digSpots: input.digSpots
      .filter((spot) => distance2(spot.position, lotLine) <= DIG_SPOT_REACH_M)
      .sort((a, b) => (b.issued ?? '').localeCompare(a.issued ?? '')),
    fixtures,
  };
};
