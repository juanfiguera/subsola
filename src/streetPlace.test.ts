import { describe, expect, it } from 'vitest';
import type { LotReport, MainOutFront } from './report';
import type { ServiceLine } from './scene/services';
import { placeOf, roadwayFt } from './streetPlace';

const main = (distanceM: number): MainOutFront => ({
  utility: 'gas',
  ref: `permit-${distanceM}`,
  distanceM,
  digSpots: 0,
  assumed: false,
  digs: 1,
  firstYear: 2010,
  lastYear: 2024,
  permittees: [],
});

// The curb valve 2 m out puts the curb 18 in past it: about 8 ft from the lot line.
const water: ServiceLine = {
  ref: 'svc-0',
  utility: 'water',
  a: [8, 0],
  b: [0, 0],
  depthFt: 4,
  curbValve: [2, 0],
  lot: {
    bbl: '1010160001',
    source: 'serviceLines',
    address: '1560 BROADWAY',
    material: 'non-lead',
    basis: 'Records',
    cityOwned: false,
    lot: { type: 'MultiPolygon', coordinates: [] },
  },
};

const report = (overrides: Partial<LotReport> = {}): LotReport => ({
  lotLine: { point: [0, 0], from: 'address' },
  bbl: null,
  water,
  sewer: null,
  connectionPermits: [],
  mains: [],
  live: [],
  recent: [],
  digSpots: [],
  fixtures: [],
  sideSewer: null,
  nearbySideSewer: null,
  // The far curb about 46 ft out.
  across: { street: 'Broadway', looking: 'north', farCurbM: 14 },
  ...overrides,
});

describe('placeOf', () => {
  it('puts each line under its strip, measured from the curb nearer to it', () => {
    const lot = report();
    expect(placeOf(lot, main(1))).toEqual({ under: 'Sidewalk', fromCurbFt: 5, farCurb: false });
    expect(placeOf(lot, main(2.5))).toEqual({ under: 'Curb line', fromCurbFt: 0, farCurb: false });
    expect(placeOf(lot, main(6))).toEqual({ under: 'Street', fromCurbFt: 12, farCurb: false });
    expect(placeOf(lot, main(12))).toEqual({ under: 'Street', fromCurbFt: 7, farCurb: true });
    expect(placeOf(lot, main(15))).toEqual({ under: 'Far sidewalk', fromCurbFt: 3, farCurb: true });
    expect(roadwayFt(lot)).toBeCloseTo(37.87, 1);
  });

  it('knows nothing of the curbs without the near one', () => {
    const lot = report({ water: null });
    expect(placeOf(lot, main(6))).toBeNull();
    expect(roadwayFt(lot)).toBeNull();
  });

  it('measures every line from the near curb when the far one is unknown', () => {
    const lot = report({ across: { street: 'Broadway', looking: 'north', farCurbM: null } });
    expect(placeOf(lot, main(12))).toEqual({ under: 'Street', fromCurbFt: 31, farCurb: false });
    expect(roadwayFt(lot)).toBeNull();
  });
});
