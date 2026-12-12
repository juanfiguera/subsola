import { describe, expect, it } from 'vitest';
import type { StreetLabel } from './build';
import { streetTagsNear } from './streetTags';

const street = (text: string, paths: StreetLabel['paths']): StreetLabel => ({
  text,
  position: [0, 0],
  angle: 0,
  paths,
});

// An avenue of three 80 m blocks along x, crossed at x = 0 by a street along y.
const avenue = street('4th Ave', [
  [
    [-120, 0],
    [-40, 0],
  ],
  [
    [-40, 0],
    [40, 0],
  ],
  [
    [40, 0],
    [120, 0],
  ],
]);
const crossStreet = street('President St', [
  [
    [0, -80],
    [0, 0],
  ],
  [
    [0, 0],
    [0, 80],
  ],
]);
const farStreet = street('Union St', [
  [
    [1000, 0],
    [1080, 0],
  ],
]);

describe('streetTagsNear', () => {
  it('names each nearby street first, nearest first, then each block', () => {
    const tags = streetTagsNear([farStreet, crossStreet, avenue], [0, 10], 0.2);
    const texts = tags.map((tag) => tag.text);
    expect(texts.slice(0, 2)).toEqual(['President St', '4th Ave']);
    expect(texts.filter((text) => text === '4th Ave')).toHaveLength(1 + 3);
    expect(texts.filter((text) => text === 'President St')).toHaveLength(1 + 2);
    expect(texts).not.toContain('Union St');
  });

  it('puts a block tag mid block first', () => {
    const tags = streetTagsNear([avenue], [0, 10], 0.2);
    const blockTags = tags.slice(1);
    expect(blockTags.map((tag) => tag.spots[0])).toEqual(
      expect.arrayContaining([
        [-80, 0],
        [0, 0],
        [80, 0],
      ]),
    );
  });

  it('leaves out streets beyond reach', () => {
    expect(streetTagsNear([farStreet], [0, 0], 0.2)).toEqual([]);
  });
});
