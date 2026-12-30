import { OrbitController } from '@deck.gl/core';

type ControllerEvent = Parameters<OrbitController['handleEvent']>[0];
type KeyEvent = Extract<ControllerEvent, { key: string }>;
type ControllerSetProps = Parameters<OrbitController['setProps']>[0];

/** Degrees an arrow key turns the street, or tilts it. deck.gl's own Shift+arrow steps. */
export const TURN_STEP = 15;
export const TILT_STEP = 10;
/** Pixels a Shift+arrow slides the map. deck.gl's own arrow step. */
export const SLIDE_STEP = 50;

export type ArrowMove =
  /** Degrees added to the bearing and to the tilt (rotationX, 90 straight down). */
  { kind: 'turn'; orbit: number; tilt: number } | { kind: 'slide'; x: number; y: number };

/**
 * What an arrow key does. Plain arrows turn and tilt, the way a plain drag does; Shift+arrows
 * slide the map, the way a Shift-drag does. Up tilts toward the horizon, as deck.gl's does.
 */
export const arrowMove = (code: string, shifted: boolean): ArrowMove | null => {
  const step = (
    {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    } as Record<string, [number, number]>
  )[code];
  if (!step) return null;
  const [dx, dy] = step;
  return shifted
    ? { kind: 'slide', x: dx * SLIDE_STEP, y: dy * SLIDE_STEP }
    : { kind: 'turn', orbit: dx * TURN_STEP, tilt: dy * TILT_STEP };
};

/** The interaction flags deck.gl reports with each camera change. */
export type InteractionFlags = {
  inTransition?: boolean;
  isPanning?: boolean;
  isRotating?: boolean;
  isZooming?: boolean;
};

/**
 * Whether a camera change is the user's own move. deck.gl reports the glide after a flicked drag
 * as a transition, like the scene's own flights, but flags it as a pan, turn or zoom. `flying`
 * (a flight of ours under way) keeps a flag deck.gl left set from claiming one of ours.
 */
export const userMoving = (flags: InteractionFlags, flying: boolean) =>
  !flags.inTransition ||
  (!flying && Boolean(flags.isPanning || flags.isRotating || flags.isZooming));

/**
 * deck.gl's orbit controller with Street View's mapping: with `dragMode: 'rotate'` a plain drag
 * turns and tilts about the target and right- or Shift-drag pans, which deck.gl does itself.
 * Two things it can't be configured into:
 * - Two fingers pan, pinch and twist at once. deck.gl ties twist to `multiTouchDrag: 'rotate'`,
 *   which also makes a two-finger slide tilt and keeps the pinch from starting. Left off, the
 *   pinch carries the gesture alone, and its zoom already keeps the point between the fingers
 *   under them, which is the pan. So twist is turned back on by hand.
 * - Plain arrows turn instead of slide, to match the drag.
 */
export class StreetController extends OrbitController {
  override setProps(props: ControllerSetProps) {
    super.setProps({ ...props, multiTouchDrag: null });
    this.touchRotate = props.touchRotate ?? false;
  }

  protected override _onKeyDown(event: KeyEvent): boolean {
    const move = this.keyboard ? arrowMove(event.srcEvent.code, event.srcEvent.shiftKey) : null;
    if (!move) return super._onKeyDown(event);
    const state = this.controllerState;
    if (move.kind === 'slide') {
      const next = state.moveRight(move.x).moveDown(move.y);
      this.updateViewport(next, this._getTransitionProps(), { isPanning: true });
      return true;
    }
    const next = state.rotateRight(move.orbit).rotateDown(move.tilt);
    this.updateViewport(next, this._getTransitionProps(), { isRotating: true });
    return true;
  }
}
