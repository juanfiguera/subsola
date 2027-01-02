import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties } from '../sources/permits';
import type { StreetSegment } from '../sources/streets';
import type { UtilityKind } from '../utilities';
import { placeStreet, type StreetRecords } from '../street';
import { buildLotReport } from '../report';
import { buildPipes, type PipeRun } from './build';
import { continueAlongStreets, joinAtCorners } from './continuations';
import {
  curbHalfWidths,
  curbLaneOffsets,
  curbLaneUtilities,
  placeAlongCurbs,
  placeFromCurbs,
} from './curbLanes';
import { LANE_GAP_M, NYC_MEASURED } from './laneRule';
import { createFrame, type Vec2 } from './local';

const frame = createFrame([-73.959, 40.729]);
const lngLats = (line: Vec2[]) => line.map((p) => frame.toLngLat(p) as [number, number]);

// Main Street runs east along y = 0 in two blocks; Cross Street runs north along x = 100.
const mainBlocks: Vec2[][] = [
  [
    [0, 0],
    [100, 0],
  ],
  [
    [100, 0],
    [200, 0],
  ],
];
const crossBlocks: Vec2[][] = [
  [
    [100, -100],
    [100, 0],
  ],
  [
    [100, 0],
    [100, 100],
  ],
];
const street = (permitName: string, lines: Vec2[][]): StreetSegment => ({
  label: permitName,
  permitName,
  borough: 'MANHATTAN',
  geometry: { type: 'MultiLineString', coordinates: lines.map(lngLats) },
});
const streets = [street('MAIN STREET', mainBlocks), street('CROSS STREET', crossBlocks)];

// Main Street's roadway is 14 m wide (curbs 7 m each side); Cross Street's 12 m.
const curbs: Vec2[][] = [
  [
    [-20, 7],
    [220, 7],
  ],
  [
    [-20, -7],
    [220, -7],
  ],
  [
    [94, -120],
    [94, 120],
  ],
  [
    [106, -120],
    [106, 120],
  ],
];

const permitOn = (
  utility: UtilityKind,
  line: Vec2[],
  street = 'MAIN STREET',
): Feature<Geometry, PermitGroupProperties> => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: lngLats(line) },
  properties: {
    key: `${utility}-${line.join('|')}`,
    utility,
    count: 2,
    firstYear: 2020,
    lastYear: 2024,
    mainCount: 0,
    permits: [
      {
        permitNumber: `${utility}-1`,
        street,
        permittee: 'Someone',
        type: 'Excavation',
        dataset: 'permits',
      } as unknown as PermitGroupProperties['permits'][number],
    ],
    geometryKind: 'segment',
  },
});

const recordsWith = (
  permitGroups: Feature<Geometry, PermitGroupProperties>[],
  withCurbs = curbs,
): StreetRecords => ({
  permitGroups,
  streets,
  mains: [],
  serviceLots: [],
  spots: [],
  curbs: withCurbs,
});

/** Every point's y, rounded, so a lane along Main Street reads as one number. */
const laneY = (run: PipeRun) => {
  const ys = [...new Set(run.path.map((p) => Math.round(p[1] * 10) / 10))];
  expect(ys).toHaveLength(1);
  return ys[0]!;
};

describe('curbLaneUtilities', () => {
  it('lays only New York electric along the curbs', () => {
    expect([...curbLaneUtilities('nyc')]).toEqual(['electric']);
    for (const city of ['dc', 'sf', 'la', 'sd', 'sea', 'den', 'chi', 'dal', 'sj', 'mia'] as const)
      expect(curbLaneUtilities(city).size).toBe(0);
  });
});

describe('curbHalfWidths', () => {
  const eastward: Vec2[] = [
    [0, 0],
    [100, 0],
  ];

  it('reads each curb, right of travel being south on an eastbound block', () => {
    const lopsided: Vec2[][] = [
      [
        [-20, 8],
        [120, 8],
      ],
      [
        [-20, -5],
        [120, -5],
      ],
    ];
    expect(curbHalfWidths(eastward, lopsided)).toEqual({ right: 5, left: 8 });
  });

  it('gives up on a centerline down a median, whose nearest curbs are the island', () => {
    const divided: Vec2[][] = [3, -3, 15, -15].map((y) => [
      [-20, y],
      [120, y],
    ]);
    expect(curbHalfWidths(eastward, divided)).toBeNull();
  });

  it('gives up when a side has no curb', () => {
    expect(curbHalfWidths(eastward, [curbs[0]!])).toBeNull();
    expect(curbHalfWidths(eastward, [])).toBeNull();
  });

  it("reads a block again in a new load only where that load's curbs near it changed", () => {
    const north: Vec2[] = [
      [-20, 8],
      [120, 8],
    ];
    const south: Vec2[] = [
      [-20, -5],
      [120, -5],
    ];
    const farAway: Vec2[] = [
      [5000, 5000],
      [5100, 5000],
    ];
    expect(curbHalfWidths(eastward, [north, south])).toEqual({ right: 5, left: 8 });
    // A cell loaded far off: same curbs near the block, same answer.
    expect(curbHalfWidths(eastward, [north, south, farAway])).toEqual({ right: 5, left: 8 });
    // A cell loaded next to it with a nearer south curb: read again.
    const nearerSouth: Vec2[] = [
      [-20, -4],
      [120, -4],
    ];
    expect(curbHalfWidths(eastward, [north, south, farAway, nearerSouth])).toEqual({
      right: 4,
      left: 8,
    });
    // The same points in a new curb are new curbs, and are read, not assumed.
    expect(curbHalfWidths(eastward, [[...north], south])).toEqual({ right: 5, left: 8 });
  });
});

describe('curbLaneOffsets', () => {
  it('puts a lane 1.5 m inside each curb', () => {
    expect(curbLaneOffsets({ right: 6, left: 9 }, [])).toEqual([4.5, -7.5]);
  });

  it('moves a lane off another utility toward its curb, never past it', () => {
    // A 10 m roadway: 3.5 m from the centerline lands on the sewer at 3 and the gas at -3.
    const [right, left] = curbLaneOffsets({ right: 5, left: 5 }, [1.5, 3, -1.5, -3]);
    expect(right).toBeCloseTo(4.2);
    expect(left).toBeCloseTo(-4.2);
    for (const offset of [right!, left!]) expect(Math.abs(offset)).toBeLessThanOrEqual(5);
  });

  it('leaves out a side with no room', () => {
    // 3.5 m to the right curb: the lane would sit between water and sewer with no gap.
    expect(curbLaneOffsets({ right: 3.5, left: 6 }, [1.5, 3])).toEqual([-4.5]);
  });

  it('keeps the two lanes apart on a very narrow street', () => {
    const offsets = curbLaneOffsets({ right: 2.2, left: 2.2 }, []);
    expect(offsets).toHaveLength(2);
    expect(Math.abs(offsets[0]! - offsets[1]!)).toBeGreaterThanOrEqual(1.2 - 1e-9);
  });
});

describe('placeStreet with curb lanes', () => {
  const groups = [
    permitOn('electric', mainBlocks[0]!),
    permitOn('gas', mainBlocks[0]!),
    permitOn('electric', crossBlocks[0]!, 'CROSS STREET'),
  ];

  it('draws New York electric 1.5 m inside each curb and gas just inside it, on the south side', () => {
    const placed = placeStreet(frame, recordsWith(groups), 'nyc');
    const electric = placed.runs.filter((run) => run.ref === 'permit-0');
    expect(electric.map(laneY).sort((a, b) => a - b)).toEqual([-5.5, 5.5]);
    expect(electric.every((run) => run.alongCurb)).toBe(true);
    const gas = placed.runs.filter((run) => run.ref === 'permit-1');
    expect(gas).toHaveLength(1);
    const y = laneY(gas[0]!);
    // Crews' notes put New York gas nearer the south curb of east-west streets.
    expect(y).toBeLessThan(0);
    expect(y).toBeGreaterThanOrEqual(-5.5 + LANE_GAP_M - 0.05);
    expect(gas[0]!.alongCurb).toBeUndefined();
  });

  it('keeps the single lane where the curbs are unknown', () => {
    const placed = placeStreet(frame, recordsWith(groups, []), 'nyc');
    const electric = placed.runs.filter((run) => run.ref === 'permit-0');
    expect(electric.map(laneY)).toEqual([4.5]);
    expect(electric[0]!.alongCurb).toBeUndefined();
  });

  it('places every other city exactly as before', () => {
    const records = recordsWith(groups);
    const pipes = buildPipes(frame, groups);
    const continuations = continueAlongStreets(frame, groups, pipes.runs, streets);
    const junctions = joinAtCorners(frame, [...pipes.runs, ...continuations], streets);
    const placed = placeStreet(frame, records, 'dc');
    expect(placed.runs).toEqual([...pipes.runs, ...continuations, ...junctions]);
    expect(placed.runs.some((run) => run.alongCurb)).toBe(false);
  });

  it('carries both lanes through a block with no permit', () => {
    const placed = placeStreet(frame, recordsWith(groups), 'nyc');
    const carried = placed.continuations.filter(
      (run) => run.utility === 'electric' && run.street === 'MAIN STREET',
    );
    expect(carried.map(laneY).sort((a, b) => a - b)).toEqual([-5.5, 5.5]);
    expect(carried.every((run) => run.assumed && run.alongCurb)).toBe(true);
  });

  it('joins each curb lane at the corner without crossing to the other curb', () => {
    const placed = placeStreet(frame, recordsWith(groups), 'nyc');
    const joins = placed.junctions.filter((run) => run.utility === 'electric');
    expect(joins.length).toBeGreaterThan(0);
    for (const join of joins) {
      const [a, b] = [join.path[0]!, join.path[join.path.length - 1]!];
      // Main Street's centerline is y = 0 and Cross Street's x = 100: a join that crosses
      // either has jumped the roadway to the other curb's lane.
      expect(Math.sign(Math.round(a[1])) * Math.sign(Math.round(b[1]))).not.toBe(-1);
      expect(Math.sign(Math.round(a[0] - 100)) * Math.sign(Math.round(b[0] - 100))).not.toBe(-1);
    }
  });

  it('lists electric at the nearer curb lane first, then the far one', () => {
    const placed = placeStreet(frame, recordsWith(groups), 'nyc');
    const report = buildLotReport({
      bbl: undefined,
      services: [],
      connectionPermits: new Map(),
      runs: placed.runs.filter((run) => !('meeting' in run)),
      groups,
      active: [],
      digSpots: [],
      fixtures: [],
      origin: [50, -12],
    });
    const electric = report.mains.filter((main) => main.utility === 'electric');
    // The section drawing spans the whole street, so the lane inside the far curb is listed too.
    expect(electric).toHaveLength(2);
    expect(electric[0]!.distanceM).toBeCloseTo(12 - 5.5);
    expect(electric[0]!.alongCurb).toBe(true);
    expect(electric[1]!.distanceM).toBeCloseTo(12 + 5.5);
  });
});

describe('placeAlongCurbs with crew notes', () => {
  const groups = [permitOn('electric', mainBlocks[0]!)];

  it('keeps the noted lane and adds the lane inside the other curb', () => {
    // Notes put electric 4 m right of travel, on the south side.
    const noted = buildPipes(frame, groups, new Map([['permit-0', { lateralM: 4, digSpots: 3 }]]));
    const runs = placeAlongCurbs(frame, groups, noted.runs, curbs, curbLaneUtilities('nyc'));
    expect(runs.map((run) => [laneY(run), run.digSpots, run.alongCurb ?? false])).toEqual([
      [-4, 3, false],
      [5.5, 0, true],
    ]);
  });

  it('changes nothing for a city with no curb lanes', () => {
    const noted = buildPipes(frame, groups, new Map([['permit-0', { lateralM: 4, digSpots: 3 }]]));
    expect(placeAlongCurbs(frame, groups, noted.runs, curbs, curbLaneUtilities('sea'))).toBe(
      noted.runs,
    );
  });
});

describe('placeFromCurbs', () => {
  const gas = [permitOn('gas', mainBlocks[0]!)];
  const share = NYC_MEASURED.fromCurb!.gas!.shareOfHalfWidth;

  it('puts a measured utility at its share of this block, measured from its own curb', () => {
    const runs = placeFromCurbs(
      frame,
      gas,
      buildPipes(frame, gas, new Map(), NYC_MEASURED).runs,
      curbs,
      NYC_MEASURED,
    );
    // Main Street's curbs are 7 m out; gas sits share x 7 m in from the south one.
    expect(laneY(runs[0]!)).toBeCloseTo(-(7 - share * 7), 1);
  });

  it('scales with the street: a wider roadway puts the lane farther from the centerline', () => {
    const wide: Vec2[][] = [
      [
        [-20, 10],
        [220, 10],
      ],
      [
        [-20, -10],
        [220, -10],
      ],
    ];
    const runs = placeFromCurbs(
      frame,
      gas,
      buildPipes(frame, gas, new Map(), NYC_MEASURED).runs,
      wide,
      NYC_MEASURED,
    );
    expect(laneY(runs[0]!)).toBeCloseTo(-(10 - share * 10), 1);
  });

  it('leaves lines placed from crews notes, and blocks whose curbs cannot be read', () => {
    const built = buildPipes(frame, gas, new Map(), NYC_MEASURED).runs;
    const noted = built.map((run) => ({ ...run, digSpots: 2 }));
    expect(placeFromCurbs(frame, gas, noted, curbs, NYC_MEASURED)).toEqual(noted);
    expect(placeFromCurbs(frame, gas, built, [], NYC_MEASURED)).toEqual(built);
  });

  it('changes nothing for a rule without measured lanes', () => {
    const built = buildPipes(frame, gas).runs;
    expect(placeFromCurbs(frame, gas, built, curbs, undefined)).toEqual(built);
  });
});
