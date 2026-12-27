import { describe, expect, it } from 'vitest';
import {
  ALL_UNDERGROUND_FROM,
  ELECTRIC_UNDERGROUND_FROM,
  mapsRecordedFrom,
  subdivisionOf,
  subdivisionStreets,
} from './subdivisions';

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

const lots = (
  roadsegid: number,
  mapnum: string,
  recorded: string | null,
  count = 10,
  maptype = 'MAP',
) => ({ roadsegid, mapnum, maptype, recorded: recorded ? day(recorded) : null, lots: count });

// Maps numbered in the order they were recorded, around the electric rule's date, as in SanGIS.
const around1970 = [
  lots(1, '6600', '1970-02-10'),
  lots(1, '6610', '1970-03-02'),
  lots(1, '6620', '1970-04-01'),
  lots(1, '6625', '1970-04-20'),
  lots(1, '6640', '1970-04-30'),
  lots(2, '6656', '1970-05-12'),
  lots(2, '6658', '1970-05-20'),
  lots(2, '6661', '1970-06-03'),
  lots(2, '6679', '1970-07-15'),
  lots(2, '6690', '1970-08-01'),
];

describe('mapsRecordedFrom', () => {
  it('goes by the map’s own recording date where SanGIS has one', () => {
    const maps = mapsRecordedFrom(around1970, ELECTRIC_UNDERGROUND_FROM);
    expect(maps.get('6640')).toBe(false);
    expect(maps.get('6656')).toBe(true);
  });

  it('dates an undated map by the dated maps numbered just below it', () => {
    const maps = mapsRecordedFrom(
      [...around1970, lots(3, '6700', null), lots(3, '6645', null)],
      ELECTRIC_UNDERGROUND_FROM,
    );
    // Its five dated neighbors below were all recorded after May 5, 1970.
    expect(maps.get('6700')).toBe(true);
    // The dated maps just below it came before the date, so it may have too.
    expect(maps.get('6645')).toBe(false);
  });

  it('leaves out an undated map with too few dated maps below it', () => {
    expect(mapsRecordedFrom([lots(1, '12', null)], ELECTRIC_UNDERGROUND_FROM).get('12')).toBe(
      false,
    );
  });

  it('ignores parcel maps, lot books and other records', () => {
    const maps = mapsRecordedFrom(
      [lots(1, '20001', '1990-01-01', 3, 'PM'), lots(1, 'LB 5', null, 3, 'LP')],
      ELECTRIC_UNDERGROUND_FROM,
    );
    expect(maps.size).toBe(0);
  });
});

describe('subdivisionStreets', () => {
  it('takes a street whose lots come from a map recorded after the electric rule', () => {
    // Carmel Pointe: road segment 50329, lots of map 10807, recorded 1983-12-23.
    const streets = subdivisionStreets([...around1970, lots(50329, '10807', '1983-12-23', 8)]);
    expect(streets.get(50329)).toEqual({
      map: '10807',
      recorded: '1983-12-23',
      utilities: ['electric'],
    });
  });

  it('adds telecom only for maps recorded after the city code required every utility underground', () => {
    const streets = subdivisionStreets([lots(7, '16001', '2005-03-01')]);
    expect(streets.get(7)?.utilities).toEqual(['electric', 'telecom']);
    expect(ALL_UNDERGROUND_FROM).toBe(day('2000-01-01'));
  });

  it('leaves out a street mostly fronted by older lots', () => {
    const streets = subdivisionStreets([
      ...around1970,
      lots(9, '10807', '1983-12-23', 2),
      lots(9, '1500', '1925-01-01', 6),
    ]);
    expect(streets.has(9)).toBe(false);
    // A corner lot or two from an older map doesn't keep a new street off.
    const mostlyNew = subdivisionStreets([
      lots(9, '10807', '1983-12-23', 6),
      lots(9, '1500', '1925-01-01', 2),
    ]);
    expect(mostlyNew.get(9)?.map).toBe('10807');
  });
});

describe('subdivisionOf', () => {
  const streets = new Map([
    [50329, { map: '10807', recorded: '1983-12-23', utilities: ['electric' as const] }],
  ]);
  // Carmel Pointe's segment was added to SanGIS's road base on 1985-06-01.
  const carmelPointe = {
    roadsegid: 50329,
    rightway: 46,
    dedstat: 'D',
    segclass: '5',
    addsegdt: day('1985-06-01'),
  };

  it('applies only to dedicated local streets, with their right of way where recorded', () => {
    expect(subdivisionOf(carmelPointe, streets)).toEqual({
      map: '10807',
      recorded: '1983-12-23',
      utilities: ['electric'],
      rightOfWayFt: 46,
      streetAdded: '1985-06-01',
    });
    expect(subdivisionOf({ ...carmelPointe, rightway: 0 }, streets)).toEqual({
      map: '10807',
      recorded: '1983-12-23',
      utilities: ['electric'],
      streetAdded: '1985-06-01',
    });
    // Private streets and collectors aren't laid out by the city's local street standard.
    expect(subdivisionOf({ ...carmelPointe, dedstat: 'P' }, streets)).toBeUndefined();
    expect(subdivisionOf({ ...carmelPointe, segclass: '4' }, streets)).toBeUndefined();
  });

  it('leaves out a street already in the road base’s 1980 first load, or with no date', () => {
    expect(
      subdivisionOf({ ...carmelPointe, addsegdt: day('1980-04-01') }, streets),
    ).toBeUndefined();
    expect(subdivisionOf({ ...carmelPointe, addsegdt: null }, streets)).toBeUndefined();
  });
});

describe('re-mapped old blocks', () => {
  it('leaves out condominium and lot split maps of fewer than five lots', () => {
    // A 2004 one-lot map on the 400 block of Fir St, downtown.
    expect(subdivisionStreets([lots(29318, '14848', '2004-06-01', 1)]).has(29318)).toBe(false);
    expect(subdivisionStreets([lots(5, '14000', '2001-01-01', 4)]).has(5)).toBe(false);
  });

  it('needs at least two of the map’s lots on the street', () => {
    const streets = subdivisionStreets([
      lots(1, '13130', '1994-05-01', 7),
      lots(2, '13130', '1994-05-01', 1),
    ]);
    expect(streets.has(1)).toBe(true);
    expect(streets.has(2)).toBe(false);
  });
});
