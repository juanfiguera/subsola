import { describe, expect, it } from 'vitest';
import {
  classifyMiaPermit,
  holderCase,
  miaApplication,
  miaMentionsMain,
  miaPermitStatusSkip,
  miaWorkType,
  MIA_HOLDERS,
  OTHER_HOLDER,
} from './permits';

const code = (owner: string, utility?: string) =>
  MIA_HOLDERS.find((holder) => holder.owner === owner && (!utility || holder.utility === utility))!
    .code;

describe('holderCase', () => {
  it('asks the most specific pattern first and sends back only a number', () => {
    const sql = holderCase();
    expect(sql.startsWith('CASE WHEN')).toBe(true);
    expect(sql.endsWith('ELSE 0 END')).toBe(true);
    // WASD's sewer division before WASD unnamed, which its name also matches.
    expect(sql.indexOf("'WASD%WASTEWATER%'")).toBeLessThan(sql.indexOf("'WASD%'"));
    expect(sql).not.toMatch(/THEN '/);
  });

  it('gives every holder its own code', () => {
    const codes = MIA_HOLDERS.map((holder) => holder.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.every((each) => each > 0)).toBe(true);
  });
});

describe('classifyMiaPermit', () => {
  it("takes the utility from the holder: FPL's electric, TECO's gas, AT&T's telecom", () => {
    expect(classifyMiaPermit(code('FPL'), ['Handhole/ Pull Box'])).toEqual([
      { utility: 'electric', owner: 'FPL', assumed: false },
    ]);
    expect(classifyMiaPermit(code('TECO Peoples Gas'), ['New', 'Gas Main'])).toEqual([
      { utility: 'gas', owner: 'TECO Peoples Gas', assumed: false },
    ]);
    expect(classifyMiaPermit(code('AT&T'), ['Telecommunication Connection'])).toEqual([
      { utility: 'telecom', owner: 'AT&T', assumed: false },
    ]);
  });

  it("files WASD's sewer and water divisions apart, and WASD unnamed as water, assumed", () => {
    expect(classifyMiaPermit(code('Miami-Dade Water and Sewer', 'sewer'), ['New'])).toEqual([
      { utility: 'sewer', owner: 'Miami-Dade Water and Sewer', assumed: false },
    ]);
    expect(classifyMiaPermit(code('Miami-Dade Water and Sewer', 'wasd'), ['New'])).toEqual([
      { utility: 'water', owner: 'Miami-Dade Water and Sewer', assumed: true },
    ]);
    expect(
      classifyMiaPermit(code('Miami-Dade Water and Sewer', 'wasd'), ['Sanitary Sewer Main']),
    ).toEqual([{ utility: 'sewer', owner: 'Miami-Dade Water and Sewer', assumed: false }]);
  });

  it('reads the work a city, county or unknown holder lists, and never invents a utility', () => {
    expect(classifyMiaPermit(code('City of Miami'), ['Stormwater Main'])).toEqual([
      { utility: 'sewer', owner: 'City of Miami', assumed: false },
    ]);
    expect(classifyMiaPermit(0, ['Water Main', 'Gas Main'])).toEqual([
      { utility: 'water', owner: OTHER_HOLDER, assumed: false },
      { utility: 'gas', owner: OTHER_HOLDER, assumed: false },
    ]);
    expect(classifyMiaPermit(0, ['New', 'Removal'])).toBe('no utility named');
  });

  it('leaves out work up a pole or above the street, and small cells', () => {
    expect(classifyMiaPermit(code('FPL'), ['Down Guy  /Pole Anchor'])).toBe('overhead');
    expect(classifyMiaPermit(code('Crown Castle'), ['Antennae'])).toBe('small cell');
    // A pole and a trench to it still opens the street.
    expect(
      classifyMiaPermit(code('AT&T'), ['Telecommunication Pole', 'Empty Underground  Conduit']),
    ).toMatchObject([{ utility: 'telecom' }]);
  });

  it('keeps cable pulled through existing conduit as no dig', () => {
    expect(classifyMiaPermit(code('FPL'), ['Cable Pulling', 'Night Work'])).toEqual([
      { utility: 'electric', owner: 'FPL', assumed: false, noOpening: true },
    ]);
    expect(classifyMiaPermit(code('FPL'), ['Cable Pulling', 'Splice Pits'])).toEqual([
      { utility: 'electric', owner: 'FPL', assumed: false },
    ]);
  });
});

describe('Miami permit fields', () => {
  it('tidies the pick list and finds a main', () => {
    expect(miaWorkType(' Down Guy  /Pole Anchor ')).toBe('Down Guy /Pole Anchor');
    expect(miaMentionsMain(['New', 'Water Main'])).toBe(true);
    expect(miaMentionsMain(['Handhole/ Pull Box'])).toBe(false);
  });

  it('counts only permits issued', () => {
    expect(miaPermitStatusSkip('Closed', Date.UTC(2024, 1, 1))).toBeNull();
    expect(miaPermitStatusSkip('Extended', Date.UTC(2024, 1, 1))).toBeNull();
    expect(miaPermitStatusSkip('Pending', Date.UTC(2024, 1, 1))).toBe('never issued');
    expect(miaPermitStatusSkip('Expired', null)).toBe('never issued');
  });

  it('reads the year and kind from an application number', () => {
    expect(miaApplication('PW26002307UP')).toEqual({ year: 2026, kind: 'UP' });
    expect(miaApplication('pw25000068dr')).toEqual({ year: 2025, kind: 'DR' });
    expect(miaApplication('PW26001265RW')).toEqual({ year: 2026, kind: 'RW' });
    expect(miaApplication('CITY OF MIAMI')).toBeNull();
  });
});
