import { distance2 as gap, type Vec2 } from '../scene/local';

/**
 * What a saved picture names: the place in the middle of the view when it was saved, never the
 * place that was searched for unless that is still what's in the middle.
 *
 * The rule, most precise first:
 * 1. The app's place (state.place): the searched address until the camera settles somewhere
 *    else, then the address the geocoder found nearest the middle of the view (followView in
 *    main.ts, which also covers a location check, since that moves the camera to it). It names
 *    the picture only while it still answers for this view: the view's middle is within
 *    `FOLLOW_STEP_M` of where it was asked for (the step past which the card asks again) and
 *    within `PLACE_REACH_M` of the address itself. A move the geocoder hasn't answered yet, or
 *    one it failed, falls through.
 * 2. The street the middle of the view is on, from the street centerlines already loaded (no
 *    network call), with the two cross streets either side when the loaded streets meet it:
 *    "W 46th St between 7th Ave and Broadway", or "W 46th St and 7th Ave" at a corner.
 * 3. No street near the middle (a park, a rail yard): just the city.
 */

/**
 * About half a block face: closer than this, the address in view hasn't changed enough for the
 * card to ask again (followView in main.ts), so the card's address still stands.
 */
export const FOLLOW_STEP_M = 40;
// The camera lands on the street out front, which for a building set back on a big lot can be a
// good way from the address point; past this the address is off to the side, not in the middle.
const PLACE_REACH_M = 120;
// About half a long avenue block: the middle of a block is never farther than this from a street.
const STREET_REACH_M = 75;
// Cross streets past this are blocks away, not the ends of the block on screen.
const CROSS_REACH_M = 400;
// Within this of a cross street the middle of the view is the corner.
const CORNER_M = 12;
// Centerlines meet at shared points; this allows for the odd one drawn a little short.
const TOUCH_M = 3;

export interface ViewPlace {
  /** The address's first line, as the card writes it: "1560 Broadway". */
  line: string;
  /** Where the address is, in the scene's local meters. */
  point: Vec2;
  /** The view middle this place was found for; null when nothing has been asked yet. */
  anchor: Vec2 | null;
}

/** A street as the scene labels it ("W 46th St"), with its centerline in local meters. */
export interface ViewStreet {
  text: string;
  paths: Vec2[][];
}

export interface ViewFacts {
  center: Vec2;
  place: ViewPlace | null;
  streets: ViewStreet[];
  /** "New York City" */
  city: string;
}

/** The nearest point to `p` on the segment a-b. */
const foot = (p: Vec2, a: Vec2, b: Vec2): Vec2 => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length2 = dx * dx + dy * dy;
  const t = length2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2 : 0;
  const clamped = Math.max(0, Math.min(1, t));
  return [a[0] + clamped * dx, a[1] + clamped * dy];
};

const segmentsOf = (paths: Vec2[][]): [Vec2, Vec2][] =>
  paths.flatMap((path) => path.slice(1).map((point, i): [Vec2, Vec2] => [path[i]!, point]));

const unit = (a: Vec2, b: Vec2): Vec2 => {
  const length = gap(a, b) || 1;
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
};

/** Where two segments meet: a crossing, or one's end touching the other. */
const meeting = ([a, b]: [Vec2, Vec2], [c, d]: [Vec2, Vec2]): Vec2 | null => {
  const r: Vec2 = [b[0] - a[0], b[1] - a[1]];
  const s: Vec2 = [d[0] - c[0], d[1] - c[1]];
  const denominator = r[0] * s[1] - r[1] * s[0];
  if (denominator !== 0) {
    const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / denominator;
    const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / denominator;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [a[0] + t * r[0], a[1] + t * r[1]];
  }
  for (const end of [c, d]) if (gap(end, foot(end, a, b)) <= TOUCH_M) return end;
  for (const end of [a, b]) if (gap(end, foot(end, c, d)) <= TOUCH_M) return end;
  return null;
};

/**
 * A scene label as a title writes it: city data pads some names ("W  45th St"), and title case
 * capitalizes the small words ("Ave Of The Americas").
 */
const tidy = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ (Of|The|De|La|Del)(?= )/g, (word) => word.toLowerCase());

/** The street under the middle of the view and the cross streets either side, as words. */
export const streetInView = (center: Vec2, streets: ViewStreet[]): string | null => {
  let best: { street: ViewStreet; at: Vec2; along: Vec2; distance: number } | null = null;
  for (const street of streets) {
    for (const [a, b] of segmentsOf(street.paths)) {
      const at = foot(center, a, b);
      const distance = gap(center, at);
      if (distance < (best?.distance ?? Infinity))
        best = { street, at, along: unit(a, b), distance };
    }
  }
  if (!best || best.distance > STREET_REACH_M) return null;
  const { street, at, along } = best;
  // Only the stretch of this street near the middle; the same name may run on for miles.
  const near = segmentsOf(street.paths).filter(
    ([a, b]) => gap(at, foot(at, a, b)) <= CROSS_REACH_M,
  );
  let ahead: { text: string; t: number } | null = null;
  let behind: { text: string; t: number } | null = null;
  for (const other of streets) {
    if (other.text === street.text) continue;
    for (const segment of segmentsOf(other.paths)) {
      if (gap(at, foot(at, segment[0], segment[1])) > CROSS_REACH_M) continue;
      // A street meeting this one end on, like W 46th St running into E 46th St, isn't a cross street.
      const direction = unit(segment[0], segment[1]);
      if (Math.abs(direction[0] * along[1] - direction[1] * along[0]) < 0.5) continue;
      for (const own of near) {
        const point = meeting(own, segment);
        if (!point) continue;
        const offset: Vec2 = [point[0] - at[0], point[1] - at[1]];
        const t = offset[0] * along[0] + offset[1] * along[1];
        // A curve can bring the street back past the middle; only crossings on this run count.
        if (Math.abs(offset[0] * along[1] - offset[1] * along[0]) > 30) continue;
        if (Math.abs(t) > CROSS_REACH_M) continue;
        if (t >= 0 && (!ahead || t < ahead.t)) ahead = { text: other.text, t };
        if (t < 0 && (!behind || t > behind.t)) behind = { text: other.text, t };
      }
    }
  }
  const corner = [ahead, behind]
    .filter((cross): cross is { text: string; t: number } => Boolean(cross))
    .sort((x, y) => Math.abs(x.t) - Math.abs(y.t))[0];
  const name = tidy(street.text);
  if (corner && Math.abs(corner.t) <= CORNER_M) return `${name} and ${tidy(corner.text)}`;
  if (ahead && behind && ahead.text !== behind.text)
    return `${name} between ${tidy(behind.text)} and ${tidy(ahead.text)}`;
  return name;
};

/** "1560 Broadway, New York City": what the picture's title names; see the rule above. */
export const pictureTitle = ({ center, place, streets, city }: ViewFacts): string => {
  if (
    place?.anchor &&
    gap(center, place.anchor) < FOLLOW_STEP_M &&
    gap(center, place.point) <= PLACE_REACH_M
  )
    return `${place.line}, ${city}`;
  const street = streetInView(center, streets);
  return street ? `${street}, ${city}` : city;
};
