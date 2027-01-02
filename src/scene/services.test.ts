import { describe, expect, it } from 'vitest';
import type { ServiceLot } from '../sources/services';
import type { PipeRun } from './build';
import type { LocalFrame, Vec2 } from './local';
import { CURB_VALVE_FROM_CURB_M, buildServices, curbValveOn } from './services';

// Coordinates in these tests are already local meters.
const frame: LocalFrame = {
  origin: [0, 0],
  toLocal: (p) => [p[0]!, p[1]!],
  toLngLat: (p) => p,
};

const lotAt = (x0: number, y0: number, x1: number, y1: number): ServiceLot => ({
  bbl: '1',
  source: 'serviceLines',
  address: '1 TEST STREET',
  material: 'lead',
  basis: 'Records',
  cityOwned: false,
  lot: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
          [x0, y0],
        ],
      ],
    ],
  },
});

const main = (path: Vec2[], utility: PipeRun['utility'] = 'water'): PipeRun => ({
  ref: 'permit-0',
  utility,
  path,
  depthFt: 3.4,
  digSpots: 0,
});

describe('buildServices', () => {
  const street = main([
    [-50, 0],
    [50, 0],
  ]);

  it('runs square from the main to the middle of the lot front', () => {
    const [line] = buildServices(frame, [lotAt(10, 8, 18, 30)], [street], []);
    expect(line?.a[1]).toBeCloseTo(0);
    expect(line?.b[1]).toBeCloseTo(8);
    expect(line?.a[0]).toBeCloseTo(line!.b[0]);
    expect(line?.depthFt).toBe(3.4);
    expect(line?.lot.material).toBe('lead');
  });

  it('skips lots too far from any water main', () => {
    expect(buildServices(frame, [lotAt(10, 40, 18, 60)], [street], [])).toEqual([]);
  });

  it("reaches farther for San Diego's points inside the lot, and draws no house sewer", () => {
    const point = { ...lotAt(10, 38, 12, 40), source: 'sdServiceLines' as const };
    const sewer = main(
      [
        [-50, 1],
        [50, 1],
      ],
      'sewer',
    );
    const lines = buildServices(frame, [point], [street, sewer], []);
    expect(lines.map((line) => line.utility)).toEqual(['water']);
    expect(lines[0]?.b[1]).toBeCloseTo(38);
    expect(buildServices(frame, [lotAt(10, 38, 12, 40)], [street], [])).toEqual([]);
  });

  it('draws a Seattle service from its mapped tap to the meter, and none with no main there', () => {
    const meter = { ...lotAt(10, 14, 12, 16), source: 'seaServiceLines' as const };
    const [line, ...rest] = buildServices(
      frame,
      [{ ...meter, tap: [20, 0.5] }],
      [
        street,
        main(
          [
            [-50, 30],
            [50, 30],
          ],
          'sewer',
        ),
      ],
      [],
    );
    expect(rest).toEqual([]);
    expect(line?.utility).toBe('water');
    expect(line?.a[0]).toBeCloseTo(20);
    expect(line?.a[1]).toBeCloseTo(0);
    expect(line?.b[1]).toBeCloseTo(14);
    expect(buildServices(frame, [{ ...meter, tap: [20, 40] }], [street], [])).toEqual([]);
  });

  it('only connects to water and sewer', () => {
    const gas = main(
      [
        [-50, 0],
        [50, 0],
      ],
      'gas',
    );
    expect(buildServices(frame, [lotAt(10, 8, 18, 30)], [gas], [])).toEqual([]);
  });

  it('gives the lot a house sewer beside its water service', () => {
    const sewer = {
      ...main(
        [
          [-50, -3],
          [50, -3],
        ],
        'sewer',
      ),
      depthFt: 5,
    };
    const [water, house] = buildServices(frame, [lotAt(10, 8, 18, 30)], [street, sewer], []);
    expect(house?.utility).toBe('sewer');
    expect(house?.depthFt).toBe(5);
    expect(house?.a[1]).toBeCloseTo(-3);
    expect(house?.b[1]).toBeCloseTo(8);
    expect(Math.abs(house!.b[0] - water!.b[0])).toBeCloseTo(2);
  });

  it('taps the nearest main, and the first given of two equally near', () => {
    const across = (y: number, depthFt: number): PipeRun => ({
      ...main([
        [-50, y],
        [50, y],
      ]),
      depthFt,
    });
    const lot = lotAt(10, 8, 18, 30);
    // Mains 18 m, 8 m and 6 m off the lot, farthest first.
    const nearer = buildServices(frame, [lot], [across(-10, 1), across(0, 2), across(36, 3)], []);
    expect(nearer[0]?.depthFt).toBe(3);
    // Two exactly as near: the order the runs came in decides, as it did before the grid.
    for (const [first, second] of [
      [4, 5],
      [5, 4],
    ] as const) {
      const [line] = buildServices(frame, [lot], [across(0, first), across(38, second)], []);
      expect(line?.depthFt).toBe(first);
    }
  });
});

describe('curbValveOn', () => {
  // Curbs on both sides of a street running east-west, 5 m either side of center.
  const curbs: Vec2[][] = [
    [
      [-50, 5],
      [50, 5],
    ],
    [
      [-50, -5],
      [50, -5],
    ],
  ];

  it('sits 18 inches past the curb nearest the lot', () => {
    const valve = curbValveOn([12, -1], [12, 8], curbs);
    expect(valve?.[0]).toBeCloseTo(12);
    expect(valve?.[1]).toBeCloseTo(5 + CURB_VALVE_FROM_CURB_M);
  });

  it('uses the lot-side curb when the line crosses the whole street', () => {
    const valve = curbValveOn([12, -8], [12, 8], curbs);
    expect(valve?.[1]).toBeCloseTo(5 + CURB_VALVE_FROM_CURB_M);
  });

  it('is missing when no curb is crossed', () => {
    expect(curbValveOn([12, -1], [12, 4], curbs)).toBeUndefined();
  });
});

describe('buildServices on the addressed street', () => {
  // A through-lot from y = 8 to y = 41 between MAIN STREET's main (y = 0) and BACK STREET's
  // (y = 48): its back is a meter nearer its main than its front, so the nearest main alone
  // would take it to the street behind.
  const throughLot = (address: string): ServiceLot => ({
    ...lotAt(10, 8, 18, 41),
    address,
  });
  const frontMain = main([
    [-50, 0],
    [50, 0],
  ]);
  const backMain = {
    ...main([
      [-50, 48],
      [50, 48],
    ]),
    ref: 'permit-1',
  };
  const streets = [
    {
      permitName: 'MAIN STREET',
      paths: [
        [
          [-60, 1],
          [60, 1],
        ] as Vec2[],
      ],
    },
    {
      permitName: 'BACK STREET',
      paths: [
        [
          [-60, 47],
          [60, 47],
        ] as Vec2[],
      ],
    },
  ];

  it("runs a through-lot's service to the main on the street its address is on", () => {
    const [line] = buildServices(
      frame,
      [throughLot('12 MAIN STREET')],
      [backMain, frontMain],
      [],
      streets,
    );
    expect(line?.a[1]).toBeCloseTo(0);
    expect(line?.b[1]).toBeCloseTo(8);
  });

  it('takes the nearest main as before without an address or the streets', () => {
    const nearestBack = (lot: ServiceLot, named = streets) =>
      buildServices(frame, [lot], [backMain, frontMain], [], named)[0]?.a[1];
    expect(nearestBack(throughLot(''))).toBeCloseTo(48);
    expect(nearestBack(throughLot('MAIN STREET'))).toBeCloseTo(48);
    expect(nearestBack(throughLot('12 MAIN STREET'), [])).toBeCloseTo(48);
    expect(nearestBack(throughLot('12 ELM STREET'))).toBeCloseTo(48);
  });

  it("falls back to the nearest main when the address's street has none in reach", () => {
    const farFront = main([
      [-50, -20],
      [50, -20],
    ]);
    const [line] = buildServices(
      frame,
      [throughLot('12 MAIN STREET')],
      [backMain, farFront],
      [],
      [
        {
          ...streets[0]!,
          paths: [
            [
              [-60, -19],
              [60, -19],
            ],
          ],
        },
        streets[1]!,
      ],
    );
    expect(line?.a[1]).toBeCloseTo(48);
  });

  it("doesn't take a cross street's main at a corner for the addressed street", () => {
    // CROSS STREET runs north-south at x = 0; its main passes 6 m from the lot's corner, where
    // it crosses MAIN STREET's centerline but runs across it, not along it.
    const crossMain = {
      ...main([
        [4, -50],
        [4, 60],
      ]),
      ref: 'permit-2',
    };
    const [line] = buildServices(
      frame,
      [throughLot('12 MAIN STREET')],
      [crossMain, backMain],
      [],
      [
        ...streets,
        {
          permitName: 'CROSS STREET',
          paths: [
            [
              [0, -60],
              [0, 60],
            ],
          ],
        },
      ],
    );
    // No main along MAIN STREET in reach: the nearest, the cross street's, as before.
    expect(line?.a[0]).toBeCloseTo(4);
  });
});
