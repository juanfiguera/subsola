import { describe, expect, it } from 'vitest';
import type { WhatsUnder } from '../mcp/answers';
import { depthLabel, layersFromUtilities, recordsDate, streetLayersSvg } from './layers';

type Utility = WhatsUnder['utilities'][number];

const depth = (
  shallowestFt: number | null,
  deepestFt: number | null,
  measuredFt: number | null = null,
) =>
  ({
    shallowestFt,
    deepestFt,
    measuredFt,
    basis: 'x',
    summary: 'x',
    standard: null,
  }) as Utility['depth'];

const utility = (label: string, kind: Utility['utility'], d: Utility['depth']) =>
  ({ utility: kind, label, depth: d }) as Utility;

describe('depthLabel', () => {
  it('marks every depth as an estimate unless a record measured it', () => {
    expect(depthLabel(depth(2, 4))).toBe('2–4 ft est.');
    expect(depthLabel(depth(1.5, 4))).toBe('1.5–4 ft est.');
    expect(depthLabel(depth(3.42, 5))).toBe('3 ft 5 in to 5 ft est.');
    expect(depthLabel(depth(3, 3))).toBe('about 3 ft est.');
    expect(depthLabel(depth(5, 25, 9))).toBe('about 9 ft, measured');
    expect(depthLabel(depth(null, null))).toBe('depth not published');
  });
});

describe('layersFromUtilities', () => {
  it('keeps one layer per kind of line, shallowest on top', () => {
    const layers = layersFromUtilities([
      utility('Sewer', 'sewer', depth(6, 12)),
      utility('Water', 'water', depth(3, 4)),
      utility('Water', 'water', depth(3, 4)),
      utility('Telecom', 'telecom', depth(1.5, 3)),
      utility('Electric', 'electric', depth(null, null)),
    ]);
    expect(layers.map((layer) => layer.label)).toEqual(['Telecom', 'Water', 'Sewer', 'Electric']);
  });

  it('keeps a storm drain apart from the sewer it shares a color with', () => {
    const layers = layersFromUtilities([
      utility('Sewer', 'sewer', depth(6, 12)),
      utility('Storm drain', 'sewer', depth(4, 14)),
    ]);
    expect(layers.map((layer) => layer.label)).toEqual(['Storm drain', 'Sewer']);
  });
});

describe('recordsDate', () => {
  it('reads the build time as a day', () => {
    expect(recordsDate('2026-12-05T03:10:00Z')).toBe('Dec 5, 2026');
  });
});

describe('streetLayersSvg', () => {
  const picture = {
    street: '1 Market St',
    city: 'San Francisco',
    recordsAsOf: 'Dec 5, 2026',
    layers: layersFromUtilities([
      utility('Gas', 'gas', depth(2, 4)),
      utility('Water', 'water', depth(3, 4)),
    ]),
  };

  it('labels the street and every layer, with the records date and the 811 line', () => {
    const svg = streetLayersSvg(picture);
    expect(svg).toContain('>1 Market St,<');
    expect(svg).toContain('>San Francisco<');
    expect(svg).toContain('>Street<');
    expect(svg).toContain('>Gas<');
    expect(svg).toContain('>2–4 ft est.<');
    expect(svg).toContain('From public records as of Dec 5, 2026.');
    expect(svg).toContain('Layers spaced apart to read.');
    expect(svg).toContain('Call 811 before you dig.');
    // One plate for the street and one per layer.
    expect(svg.match(/<polygon points="560,/g)).toHaveLength(3);
  });

  it('puts a long street on its own and the city underneath', () => {
    const svg = streetLayersSvg({ ...picture, street: '1600 Pennsylvania Ave NW' });
    expect(svg).not.toContain('Pennsylvania Ave NW,<');
    expect(svg).toContain('font-size="26" fill="#3a4352">San Francisco<');
  });

  it('escapes what came in on the URL', () => {
    expect(streetLayersSvg({ ...picture, street: '<b>1 Main</b>' })).not.toContain('<b>');
  });
});
