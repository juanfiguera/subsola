import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Position } from 'geojson';
import { lotReportAt, placeStreet, type StreetRecords } from '../../src/street';
import { NYC } from '../../src/regions';
import { useDepthStandards } from '../../src/depth';
import { createFrame } from '../../src/scene/local';
import type { GeocodedAddress } from '../../src/sources/geocode';
import type { LotReport, MainOutFront } from '../../src/report';
import type { ServiceLine } from '../../src/scene/services';
import { placeOf } from '../../src/streetPlace';
import { whatsUnderAnswer, whatsUnderOutput } from './answers';

/**
 * The street as the lot report describes it, in the whats_under text: on real Union Square
 * records (the placement golden test's), so the curb, far curb and lines are the build's own.
 */
const FRAME_ORIGIN: [number, number] = [-73.99055, 40.7369];
const RECORDS = new URL(
  '../../src/scene/testdata/nyc-union-square-records.json.gz',
  import.meta.url,
);

const records = JSON.parse(gunzipSync(readFileSync(RECORDS)).toString('utf8')) as StreetRecords;

const centroid = (ring: Position[]): [number, number] => [
  ring.reduce((sum, point) => sum + point[0]!, 0) / ring.length,
  ring.reduce((sum, point) => sum + point[1]!, 0) / ring.length,
];

const addressOf = (bbl: string): GeocodedAddress => {
  const lot = records.serviceLots.find((candidate) => candidate.bbl === bbl)!;
  const ring = lot.lot.coordinates[0]![0]!;
  return {
    label: `${lot.address}, Manhattan`,
    lngLat: centroid(ring),
    street: lot.address.replace(/^\d+\s+/, ''),
    borough: 'Manhattan',
    bbl,
  };
};

const answerFor = (bbl: string) => {
  useDepthStandards(NYC.depths);
  const frame = createFrame(FRAME_ORIGIN);
  const placed = placeStreet(frame, records, 'nyc');
  const address = addressOf(bbl);
  const report = lotReportAt(
    frame,
    address,
    { ...records, connectionPermits: new Map(), assets: [] },
    placed,
    [],
  );
  const answer = whatsUnderAnswer({
    asked: { requested: address.label, differs: false },
    report,
    address,
    region: NYC,
    builtAt: '2026-12-30T08:37:00.000Z',
    incomplete: false,
    serviceLots: records.serviceLots,
    groups: records.permitGroups,
    today: '2026-12-30',
  });
  return { report, ...answer };
};

describe('whats_under describes the street out front', () => {
  // 13 East 17th Street, on the north side of the street (odd numbers are), mid-block.
  const { report, structured, text } = answerFor('1008460012');

  it('names the street, the way the section looks and its width', () => {
    expect(report.across?.street).toBeTruthy();
    expect(text).toMatch(
      /Street out front: E 17th St, about \d+ ft from curb to curb\. The lot report draws it as a section looking (east|west) \(by Manhattan's street grid, not the compass\), with this lot on the left\./,
    );
  });

  it("says each line's strip and distance from the nearer curb, as the report's table does", () => {
    const places = report.mains.map((main) => placeOf(report, main));
    expect(places.every((place) => place !== null)).toBe(true);
    for (const place of places) {
      const curb = place!.farCurb ? 'far curb' : 'nearer curb';
      if (place!.under !== 'Curb line')
        expect(text).toContain(`about ${place!.fromCurbFt} ft from the ${curb}.`);
    }
    expect(text).toMatch(/Under the street, about \d+ ft from the nearer curb\./);
  });

  it('links the lot report and keeps the structured answer to its schema', () => {
    expect(text).toContain(
      'Lot report, with this section drawn and each line numbered: https://subsola.com/?q=13%20East%2017th%20St%2C%20Manhattan&report=1',
    );
    expect(whatsUnderOutput.parse(structured)).toEqual(structured);
    expect(JSON.stringify(structured)).not.toContain('report=1');
    expect(text.trim().split('\n').at(-2)).toBe(`See this spot on Subsola: ${structured.mapUrl}`);
  });
  it('never ends a sentence twice, on any lot of the fixture', () => {
    const lots = [...new Set(records.serviceLots.map((lot) => lot.bbl))];
    for (const bbl of lots) expect(answerFor(bbl).text).not.toMatch(/\.\. /);
  });
});

describe('whats_under on a street drawn by hand', () => {
  const water: ServiceLine = {
    ref: 'svc-0',
    utility: 'water',
    a: [8, 0],
    b: [0, 0],
    depthFt: 4,
    // The curb 18 in past the valve: about 8 ft from the lot line.
    curbValve: [2, 0],
    lot: {
      bbl: '4006530001',
      source: 'serviceLines',
      address: '25-87 37 STREET',
      material: 'non-lead',
      basis: 'Records',
      cityOwned: false,
      lot: { type: 'MultiPolygon', coordinates: [] },
    },
  };
  const main = (utility: MainOutFront['utility'], distanceM: number): MainOutFront => ({
    utility,
    ref: `permit-${distanceM}`,
    distanceM,
    digSpots: 0,
    assumed: false,
    digs: 1,
    firstYear: 2010,
    lastYear: 2024,
    permittees: [],
  });
  const report = (overrides: Partial<LotReport>): LotReport => ({
    lotLine: { point: [0, 0], from: 'address' },
    bbl: '4006530001',
    water,
    sewer: null,
    connectionPermits: [],
    mains: [main('electric', 1), main('gas', 2.5), main('water', 15)],
    live: [],
    recent: [],
    digSpots: [],
    fixtures: [],
    sideSewer: null,
    nearbySideSewer: null,
    ...overrides,
  });
  const address: GeocodedAddress = {
    label: '25-87 37 STREET, Astoria',
    lngLat: [-73.9183, 40.7704],
    street: '37 STREET',
    borough: 'Queens',
    bbl: '4006530001',
  };
  const textOf = (lot: LotReport) =>
    whatsUnderAnswer({
      asked: { requested: '25-87 37th St, Astoria', differs: false },
      report: lot,
      address,
      region: NYC,
      builtAt: '2026-12-30T08:37:00.000Z',
      incomplete: false,
      serviceLots: [],
      groups: [],
      today: '2026-12-30',
    }).text;

  it('words the sidewalk, the curb line and the far sidewalk', () => {
    const text = textOf(report({ across: { street: '37th St', looking: 'north', farCurbM: 14 } }));
    // Off Manhattan's grid, north is the compass's.
    expect(text).toContain(
      'Street out front: 37th St, about 38 ft from curb to curb. The lot report draws it as a section looking north, with this lot on the left.',
    );
    expect(text).toMatch(
      /- Electric: .*\. Under the sidewalk on this side, about 5 ft from the nearer curb\. Position from/,
    );
    expect(text).toMatch(/- Gas: .*\. Along the curb on this side\. Position from/);
    expect(text).toMatch(
      /- Water: .*\. Under the far sidewalk, about 3 ft from the far curb\. Position from/,
    );
  });

  it('leaves out what it does not know, and still links the report', () => {
    const text = textOf(report({ water: null }));
    expect(text).not.toContain('Street out front');
    expect(text).not.toContain('nearer curb');
    expect(text).toContain(
      'Lot report, with this section drawn and each line numbered: https://subsola.com/?q=25-87%2037th%20St%2C%20Astoria&report=1',
    );
  });
});
