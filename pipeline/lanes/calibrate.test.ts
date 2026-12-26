import { describe, expect, it } from 'vitest';
import { calibrate, quantile, type CutObservation } from './calibrate';
import { parseCalibration } from '../../src/scene/laneCalibration';

// Cuts that sit `share` of the half width in from the curb, on streets 4 to 8 m half wide.
const cuts = (n: number, share: number, extra: Partial<CutObservation> = {}): CutObservation[] =>
  Array.from({ length: n }, (_, i) => {
    const halfWidthM = 4 + (i % 5);
    return {
      utility: 'gas',
      fromCurbM: share * halfWidthM,
      halfWidthM,
      year: 2010 + (i % 16),
      finding: 'car (other)',
      lane: i % 2 ? 'driving' : 'parking',
      ...extra,
    };
  });
const options = {
  current: () => 0.5,
  testFromYear: 2021,
  generated: '2026-12-26',
  sources: [{ name: 'test', url: 'https://example.com', retrieved: '2026-12-26' }],
};

describe('calibrate', () => {
  it('recovers the share of the half width where cuts sit, and scores the rule on later years', () => {
    const result = calibrate('test', cuts(2000, 0.3), options).utilities.gas!;
    expect(result.shareOfHalfWidth).toBeCloseTo(0.3, 3);
    expect(result.holdout.errorShareM).toBeCloseTo(0, 2);
    expect(result.nTrain + result.nTest).toBe(2000);
    expect(result.adopt).toBe(true);
    expect(result.reason).toMatch(/Misses test cuts by 0 m against/);
  });

  it("keeps today's placement when it already does as well", () => {
    // Today's placement is exactly where the cuts are.
    const result = calibrate('test', cuts(2000, 0.3), {
      ...options,
      current: (_u, half) => 0.3 * half,
    }).utilities.gas!;
    expect(result.adopt).toBe(false);
    expect(result.reason).toMatch(/already does about as well/);
  });

  it('changes nothing on too few cuts', () => {
    const result = calibrate('test', cuts(200, 0.3), options).utilities.gas!;
    expect(result.adopt).toBe(false);
    expect(result.reason).toMatch(/Too few measured cuts/);
  });

  it('fits on one source and reports the others as a check', () => {
    const inspections = cuts(2000, 0.3);
    const notes = cuts(500, 0.1, { finding: 'crew note', lane: 'not recorded' });
    const result = calibrate('test', [...inspections, ...notes], {
      ...options,
      fitOn: (cut) => cut.finding !== 'crew note',
    }).utilities.gas!;
    expect(result.shareOfHalfWidth).toBeCloseTo(0.3, 3);
    expect(result.n).toBe(2000);
    expect(result.byFinding['crew note']!.n).toBe(500);
    expect(result.byFinding['crew note']!.medianFromCurbM).toBeLessThan(
      result.byFinding['car (other)']!.medianFromCurbM,
    );
  });

  it('names a side only when the records clearly lean to one curb', () => {
    const leaning = [
      ...cuts(400, 0.3, { side: 'S' }),
      ...cuts(100, 0.3, { side: 'N' }),
      ...cuts(250, 0.3, { side: 'E' }),
      ...cuts(250, 0.3, { side: 'W' }),
    ];
    const result = calibrate('test', leaning, options).utilities.gas!;
    expect(result.preferredSide).toEqual({ eastWestStreets: 'S', northSouthStreets: undefined });
    expect(result.sides).toEqual({ S: 400, N: 100, E: 250, W: 250 });
  });

  it('writes a file the app accepts', () => {
    expect(() =>
      parseCalibration(JSON.parse(JSON.stringify(calibrate('test', cuts(2000, 0.3), options)))),
    ).not.toThrow();
  });
});

describe('quantile', () => {
  it('interpolates between ranks', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([5], 0.25)).toBe(5);
  });
});
