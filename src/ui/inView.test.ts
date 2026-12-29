import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../scene/local';
import { pictureTitle, streetInView, type ViewStreet } from './inView';

// A Manhattan-like grid in local meters: W 46th and W 47th St run east-west, 7th Ave and
// Broadway north-south, each street drawn as block-long pieces meeting at the corners.
const W46: ViewStreet = {
  text: 'W 46th St',
  paths: [
    [
      [-300, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [250, 0],
    ],
    [
      [250, 0],
      [500, 0],
    ],
  ],
};
const W47: ViewStreet = {
  text: 'W 47th St',
  paths: [
    [
      [-300, 80],
      [0, 80],
      [250, 80],
      [500, 80],
    ],
  ],
};
const SEVENTH: ViewStreet = {
  text: '7th Ave',
  paths: [
    [
      [0, -80],
      [0, 0],
    ],
    [
      [0, 0],
      [0, 80],
    ],
  ],
};
const BROADWAY: ViewStreet = {
  text: 'Broadway',
  paths: [
    [
      [250, -80],
      [250, 0],
      [250, 80],
    ],
  ],
};
// E 46th St carries on where W 46th St ends: the same line, so not a cross street.
const E46: ViewStreet = {
  text: 'E 46th St',
  paths: [
    [
      [500, 0],
      [800, 0],
    ],
  ],
};
const streets = [W46, W47, SEVENTH, BROADWAY, E46];

const searched = (anchor: Vec2 | null) => ({
  line: '1560 Broadway',
  point: [262, 30] as Vec2,
  anchor,
});

describe('pictureTitle', () => {
  it('names the searched address while the view is still on it', () => {
    expect(
      pictureTitle({
        center: [250, 25],
        place: searched([250, 20]),
        streets,
        city: 'New York City',
      }),
    ).toBe('1560 Broadway, New York City');
  });

  it('names the street in view once the camera leaves the searched address', () => {
    // Panned a block west and down onto W 46th St; the geocoder hasn't answered for here yet.
    expect(
      pictureTitle({
        center: [120, 4],
        place: searched([250, 20]),
        streets,
        city: 'New York City',
      }),
    ).toBe('W 46th St between 7th Ave and Broadway, New York City');
  });

  it('names the address the card followed the view to', () => {
    expect(
      pictureTitle({
        center: [120, 4],
        place: { line: '151 W 46th St', point: [110, -12], anchor: [118, 6] },
        streets,
        city: 'New York City',
      }),
    ).toBe('151 W 46th St, New York City');
  });

  it('never names an address that is off to the side of the view', () => {
    // A shared link can put the camera on a street well away from the address it names.
    expect(
      pictureTitle({
        center: [120, 4],
        place: { line: '1560 Broadway', point: [262, 30], anchor: [120, 4] },
        streets,
        city: 'New York City',
      }),
    ).toBe('W 46th St between 7th Ave and Broadway, New York City');
  });

  it('falls to the street when the place has no view it answers for', () => {
    expect(
      pictureTitle({ center: [120, 4], place: searched(null), streets, city: 'New York City' }),
    ).toBe('W 46th St between 7th Ave and Broadway, New York City');
  });

  it('names just the city when no street is near the middle of the view', () => {
    expect(
      pictureTitle({ center: [120, 600], place: searched([250, 20]), streets, city: 'San Diego' }),
    ).toBe('San Diego');
  });
});

describe('streetInView', () => {
  it('reads a corner as the two streets', () => {
    expect(streetInView([4, 3], streets)).toBe('W 46th St and 7th Ave');
  });

  it('skips a street that only carries this one on', () => {
    // Between Broadway and E 46th St's start there is no cross street to the east.
    expect(streetInView([400, 2], streets)).toBe('W 46th St');
  });

  it('works on a street drawn as one long line through the corners', () => {
    expect(streetInView([120, 78], streets)).toBe('W 47th St between 7th Ave and Broadway');
  });

  it('writes names as a title does, not as the city data pads them', () => {
    const padded = { ...W46, text: 'W  46th St' };
    const avenue = { ...SEVENTH, text: 'Ave Of The Americas' };
    expect(streetInView([120, 4], [padded, avenue, BROADWAY])).toBe(
      'W 46th St between Ave of the Americas and Broadway',
    );
  });

  it('finds cross streets that pass through the middle of a line', () => {
    const avenue: ViewStreet = {
      text: '7th Ave',
      paths: [
        [
          [0, -80],
          [0, 160],
        ],
      ],
    };
    const broadway: ViewStreet = {
      text: 'Broadway',
      paths: [
        [
          [250, -80],
          [250, 160],
        ],
      ],
    };
    expect(streetInView([120, 78], [W47, avenue, broadway])).toBe(
      'W 47th St between 7th Ave and Broadway',
    );
  });
});
