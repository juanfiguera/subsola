import type { StreetLabel } from './build';
import { closestOnPolyline, pointAlong, polylineLength, type Vec2 } from './local';
import { byNearestTag, byPath } from './labelOrder';

// Street tags show for streets this close to the view center.
const STREET_TAG_RADIUS_M = 200;
// A tag right at the closest spot often lands on a corner, where two street names pile up and
// neither clearly belongs to its own street. A little way along the street it's unambiguous.
// In screen pixels, so the spots stay on screen however close the camera is.
const NEAREST_SPOTS_PX = [250, -250, 450, -450, 120, -120, 0];
// Mid block first, then either side of it when something already sits there.
const BLOCK_SPOTS = [0.5, 0.35, 0.65, 0.2, 0.8];

export interface StreetTag {
  text: string;
  /** Where the tag may go, best first. */
  spots: Vec2[];
  distance: number;
}

/**
 * Tags for the streets around the view center. First one per street, near its closest spot to
 * the center, nearest street first, so the streets the reader is looking at are named before any
 * other. Then one per block within reach, so a street that runs across the screen is named
 * along it instead of once: with pipes drawn over the road, a single name is easy to lose.
 * Placement drops the ones that collide or repeat a name too close by.
 */
export const streetTagsNear = (
  streets: StreetLabel[],
  center: Vec2,
  metersPerPixel: number,
): StreetTag[] => {
  const nearest: StreetTag[] = [];
  const blocks: StreetTag[] = [];
  for (const street of streets) {
    const near = street.paths
      .map((path) => ({ path, ...closestOnPolyline(path, center) }))
      .filter(({ distance }) => distance <= STREET_TAG_RADIUS_M);
    if (near.length === 0) continue;
    // On a tie (the center on a corner both pieces end at), the same piece whatever their order.
    const closest = near.reduce((best, item) =>
      item.distance < best.distance ||
      (item.distance === best.distance && byPath(item.path, best.path) < 0)
        ? item
        : best,
    );
    const length = polylineLength(closest.path) || 1;
    const spots = NEAREST_SPOTS_PX.map(
      (shift) => closest.fraction + (shift * metersPerPixel) / length,
    )
      .filter((fraction) => fraction >= 0 && fraction <= 1)
      .map((fraction) => pointAlong(closest.path, fraction));
    nearest.push({ text: street.text, spots, distance: closest.distance });
    for (const { path, distance } of near) {
      blocks.push({
        text: street.text,
        spots: BLOCK_SPOTS.map((fraction) => pointAlong(path, fraction)),
        distance,
      });
    }
  }
  return [...nearest.sort(byNearestTag), ...blocks.sort(byNearestTag)];
};
