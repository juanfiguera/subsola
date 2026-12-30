import { describe, expect, it } from 'vitest';
import { compassTitle, dialAngle, dialTurn, facing, showCompass } from './compass';

describe('facing', () => {
  it('reads north up as facing north', () => {
    expect(facing({ north: 0, east: 90 })).toBe('north');
  });

  it('reads the heading from where north sits on screen', () => {
    // North off to the right of screen up: the screen faces west of north.
    expect(facing({ north: 90, east: 180 })).toBe('west');
    expect(facing({ north: 45, east: 135 })).toBe('northwest');
    expect(facing({ north: -90, east: 0 })).toBe('east');
    expect(facing({ north: 180, east: 270 })).toBe('south');
  });

  it('reads a mirrored view from under the street', () => {
    // East on the left of north instead of the right.
    expect(facing({ north: 0, east: -90 })).toBe('north');
    expect(facing({ north: 45, east: -45 })).toBe('northeast');
  });
});

describe('compassTitle', () => {
  it('says what pressing it does, then the heading', () => {
    expect(compassTitle({ north: 90, east: 180 })).toBe('Reset to north (N). Facing west');
  });
});

describe('showCompass', () => {
  const fakeButton = () => {
    const properties = new Map<string, string>();
    let writes = 0;
    let title = '';
    const button = {
      style: { setProperty: (name: string, value: string) => properties.set(name, value) },
      get title() {
        return title;
      },
      set title(value: string) {
        writes += 1;
        title = value;
      },
    } as unknown as Pick<HTMLElement, 'style' | 'title'>;
    return { button, properties, writes: () => writes };
  };

  it('turns the dial and names the heading', () => {
    const { button, properties } = fakeButton();
    showCompass(button, { north: 15, east: 105 });
    expect(properties.get('--north')).toBe('15deg');
    expect(properties.get('--east')).toBe('105deg');
    expect(button.title).toBe('Reset to north (N). Facing north');
  });

  it('leaves the tooltip alone while the heading word stays the same', () => {
    const { button, writes } = fakeButton();
    showCompass(button, { north: 0, east: 90 });
    showCompass(button, { north: 5, east: 95 });
    showCompass(button, { north: 10, east: 100 });
    expect(writes()).toBe(1);
  });
});

describe('dialAngle', () => {
  it('measures clockwise from screen up', () => {
    expect(dialAngle([10, 10], [10, 0])).toBeCloseTo(0);
    expect(dialAngle([10, 10], [20, 10])).toBeCloseTo(90);
    expect(dialAngle([10, 10], [10, 20])).toBeCloseTo(180);
    expect(dialAngle([10, 10], [0, 10])).toBeCloseTo(-90);
  });
});

describe('dialTurn', () => {
  it('takes the short way round, clockwise positive', () => {
    expect(dialTurn(0, 30)).toBe(30);
    expect(dialTurn(30, 0)).toBe(-30);
    expect(dialTurn(170, -170)).toBe(20);
    expect(dialTurn(-170, 170)).toBe(-20);
  });
});
