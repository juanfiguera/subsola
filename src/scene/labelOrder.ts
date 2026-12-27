import { distance2, type Vec2 } from './local';

/*
 * Labels are placed greedily, first come first served, so their order decides which of two
 * colliding labels shows. Sorting by distance alone left ties (two runs meeting at the corner
 * nearest the view center, a street's two blocks either side of it) in the order the blocks
 * arrived, and that order followed the network. These break ties by what and where each one is.
 */

const byNumber = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Paths compared point by point, then the shorter first. */
export const byPath = (a: Vec2[], b: Vec2[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const order = byNumber(a[i]![0], b[i]![0]) || byNumber(a[i]![1], b[i]![1]);
    if (order) return order;
  }
  return a.length - b.length;
};

/** Pipe label candidates: nearest the view center first, then by utility, depth and route. */
export const byNearestRun =
  <T extends { at: Vec2; r: { utility: string; depthFt: number; path: Vec2[] } }>(center: Vec2) =>
  (a: T, b: T) =>
    byNumber(distance2(a.at, center), distance2(b.at, center)) ||
    byText(a.r.utility, b.r.utility) ||
    byNumber(a.r.depthFt, b.r.depthFt) ||
    byPath(a.r.path, b.r.path);

/** Street tags: nearest first, then by name, then by where the tag would sit. */
export const byNearestTag = <T extends { distance: number; text: string; spots: Vec2[] }>(
  a: T,
  b: T,
) => byNumber(a.distance, b.distance) || byText(a.text, b.text) || byPath(a.spots, b.spots);
