import { describe, expect, it } from 'vitest';
import { ageInDays, parseReplicationHeader, updateStep } from './osmReplication';

const fileinfo = (option: Record<string, string>) =>
  JSON.stringify({ file: { format: 'PBF' }, header: { boxes: [], option } });

const newYork = {
  osmosis_replication_base_url: 'https://download.geofabrik.de/north-america/us/new-york/updates/',
  osmosis_replication_sequence_number: '5015',
  osmosis_replication_timestamp: '2026-12-26T21:21:21Z',
};

describe('parseReplicationHeader', () => {
  it("reads Geofabrik's New York feed from osmium fileinfo -j", () => {
    expect(parseReplicationHeader(fileinfo(newYork))).toEqual({
      baseUrl: newYork.osmosis_replication_base_url,
      sequence: 5015,
      timestamp: new Date('2026-12-26T21:21:21Z'),
    });
  });

  it('accepts the feed from before the November 2026 move, and escaped colons', () => {
    const header = parseReplicationHeader(
      fileinfo({
        ...newYork,
        osmosis_replication_base_url:
          'https://download.geofabrik.de/north-america/us/new-york-updates',
        osmosis_replication_timestamp: '2026-11-01T20\\:21\\:00Z',
      }),
    );
    expect(header.timestamp).toEqual(new Date('2026-11-01T20:21:00Z'));
  });

  it('refuses a file with nothing to update from', () => {
    expect(() => parseReplicationHeader(fileinfo({ generator: 'osmium/1.19.1' }))).toThrow(
      /no replication base URL/,
    );
  });

  it('refuses another server or another region', () => {
    for (const url of [
      'https://planet.openstreetmap.org/replication/hour/',
      'http://download.geofabrik.de/north-america/us/new-york/updates/',
      'https://download.geofabrik.de/north-america/us/new-jersey/updates/',
      'https://download.geofabrik.de/north-america/us/new-york/updates/extra/',
    ])
      expect(() =>
        parseReplicationHeader(fileinfo({ ...newYork, osmosis_replication_base_url: url })),
      ).toThrow(/not/);
  });

  it('refuses a missing sequence or timestamp', () => {
    const without = (key: keyof typeof newYork) =>
      fileinfo(Object.fromEntries(Object.entries(newYork).filter(([name]) => name !== key)));
    expect(() => parseReplicationHeader(without('osmosis_replication_sequence_number'))).toThrow(
      /sequence/,
    );
    expect(() => parseReplicationHeader(without('osmosis_replication_timestamp'))).toThrow(
      /timestamp/,
    );
  });
});

describe('updateStep', () => {
  it("follows pyosmium-up-to-date's exit codes", () => {
    expect(updateStep(0)).toBe('done');
    expect(updateStep(1)).toBe('more');
    expect(updateStep(3)).toBe('failed');
    expect(updateStep(254)).toBe('failed');
    expect(updateStep(null)).toBe('failed');
  });
});

describe('ageInDays', () => {
  it('counts days from the data to now', () => {
    expect(ageInDays(new Date('2026-12-01T00:00:00Z'), new Date('2026-12-31T00:00:00Z'))).toBe(30);
  });
});
