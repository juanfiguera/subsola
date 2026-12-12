import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import { isSensitiveText, withholdSensitive } from './sensitive';
import { scrubPurpose } from './permits';

describe('isSensitiveText', () => {
  it('catches work described as security systems', () => {
    for (const text of [
      'Conduit Installation for Security Cameras at the Site',
      'INSTALL CCTV CONDUIT',
      'Installation of Anti-Terrorism Bollards as per RP#2527',
      'New York Bridge Security Hazard Mitigation',
      'surveillance camera feed',
      'Access control conduit to card readers',
      'NYPD fiber',
      'counter-terrorism barrier footing',
      'Install security bollards',
      'Vehicle barrier foundation',
    ])
      expect(isSensitiveText(text), text).toBe(true);
  });

  it('leaves ordinary utility work alone', () => {
    for (const text of [
      'GAS MAIN',
      'Find and repair electrical fault',
      'Test Pits for Tower Crane- New Building Construction',
      'Cores/ Boring for FDNY Connection Relocation',
      'secure plates over excavation',
      'REPAIR SEWER CAMERA INSPECTION FINDINGS',
      'CCTV of 8 in sewer lateral',
      'Sewer Cleaning &amp; CCTV Inspections',
      'Conduit Repair for NYCDOT Red Light Camera',
      'Install New Fixed Speed Camera for NYCDOT',
      'Conduit Repair for NYCDOT Bus Lane Camera',
      'JERSEY BARRIERS',
      'DEPLOY / INSTALL FOLDABLE FLOOD BARRIER',
    ])
      expect(isSensitiveText(text), text).toBe(false);
  });
});

describe('scrubPurpose', () => {
  it('withholds security work and scrubs the rest', () => {
    expect(scrubPurpose('Conduit for Security Cameras')).toBe('');
    expect(scrubPurpose('GAS MAIN, call 212-555-0100')).toBe('GAS MAIN, call [phone removed]');
  });
});

describe('withholdSensitive', () => {
  const group = (permits: { purpose?: string; locationNote?: string }[]) =>
    ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [0, 0] },
      properties: { key: 'k', permits },
    }) as Feature<Geometry, { key: string; permits: typeof permits }>;

  it('drops security text from cells built before the build withheld it', () => {
    const [out] = withholdSensitive([
      group([
        { purpose: 'Conduit Installation for Security Cameras', locationNote: "4' WEC" },
        { purpose: 'GAS MAIN' },
      ]),
    ]);
    expect(out?.properties.permits).toEqual([
      { purpose: undefined, locationNote: "4' WEC" },
      { purpose: 'GAS MAIN' },
    ]);
  });

  it('returns untouched groups as they were', () => {
    const plain = group([{ purpose: 'GAS MAIN' }]);
    expect(withholdSensitive([plain])[0]).toBe(plain);
  });
});
