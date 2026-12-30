import { compassOf } from '../scene/slope';

/** Which way north and east point on screen, in degrees clockwise from screen up. */
export interface CompassReading {
  north: number;
  east: number;
}

const DEGREES = Math.PI / 180;

/**
 * The way the screen faces, as a compass word. Screen up, split along the on-screen north and
 * east, so a mirrored view from under the street reads right too.
 */
export const facing = ({ north, east }: CompassReading) =>
  compassOf([Math.cos(east * DEGREES), Math.cos(north * DEGREES)]);

/** The tooltip: what pressing it does, then the heading the dial shows. */
export const compassTitle = (reading: CompassReading) =>
  `Reset to north (N). Facing ${facing(reading)}`;

/** Turns the dial with the map. The accessible name stays "Reset to north" in the markup. */
export const showCompass = (
  button: Pick<HTMLElement, 'style' | 'title'>,
  reading: CompassReading,
) => {
  button.style.setProperty('--north', `${reading.north}deg`);
  button.style.setProperty('--east', `${reading.east}deg`);
  const title = compassTitle(reading);
  // Every camera frame lands here; rewrite the tooltip only when the word changes.
  if (button.title !== title) button.title = title;
};

/** Where a point sits around a center, in degrees clockwise from screen up. */
export const dialAngle = (center: [number, number], point: [number, number]) =>
  Math.atan2(point[0] - center[0], center[1] - point[1]) / DEGREES;

/** The turn from one dial angle to the next, the short way round, clockwise positive. */
export const dialTurn = (from: number, to: number) => {
  const turn = ((((to - from) % 360) + 540) % 360) - 180;
  return turn === -180 ? 180 : turn;
};

/** Pixels the pointer moves on the dial before a press counts as a drag, not a click. */
export const DIAL_DRAG_PX = 4;
