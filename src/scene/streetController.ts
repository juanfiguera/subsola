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
 * What an arrow key does. Plain arrows turn and tilt, the way a right-drag does; Shift+arrows
 * slide the map, the way a plain drag does. Up tilts toward the horizon, as deck.gl's does.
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

type PinchEvent = Extract<ControllerEvent, { scale: number }>;

/** Pixels two fingers travel, or how far they pinch or twist, before a gesture is told apart. */
const TELL_APART_PX = 12;
const TELL_APART_SCALE = 0.06;
const TELL_APART_TWIST = 8;

/**
 * What two fingers are doing, the way phone maps read it: sliding up or down together tilts,
 * anything else pinches (zoom, and twist to turn). Null until they've moved far enough to tell.
 * `dx` and `dy` are how far the point between them moved, `scale` how far they spread (1 is
 * none) and `twist` how far they turned, in degrees.
 */
export const twoFingerGesture = ({
  dx,
  dy,
  scale,
  twist,
}: {
  dx: number;
  dy: number;
  scale: number;
  twist: number;
}): 'tilt' | 'pinch' | null => {
  if (Math.abs(Math.log(scale)) > TELL_APART_SCALE || Math.abs(twist) > TELL_APART_TWIST)
    return 'pinch';
  if (Math.abs(dy) > TELL_APART_PX && Math.abs(dy) > 2 * Math.abs(dx)) return 'tilt';
  if (Math.hypot(dx, dy) > TELL_APART_PX) return 'pinch';
  return null;
};

/**
 * deck.gl's orbit controller with the mapping maps use: a plain drag slides the map, and
 * right-drag or a held modifier key (Shift, Ctrl, Alt, Cmd) turns and tilts, which deck.gl does
 * itself with `dragMode: 'pan'`. One finger slides, as on a phone map. What it can't be
 * configured into:
 * - Two fingers pinch to zoom and twist to turn at once. deck.gl ties twist to
 *   `multiTouchDrag: 'rotate'`, which also keeps the pinch from starting, so twist is turned back
 *   on by hand.
 * - Two fingers sliding up or down together tilt, as on phone maps (`twoFingerGesture`).
 * - Plain arrows turn and tilt, and Shift+arrows slide: on a map that pans with the mouse, the
 *   keys are the one way to turn without a second button.
 */
export class StreetController extends OrbitController {
  /** What the two fingers down now are doing, once told apart. */
  private twoFingers: 'tilt' | 'pinch' | null = null;
  private twoFingersStart: { center: [number, number]; rotation: number } | null = null;

  override setProps(props: ControllerSetProps) {
    super.setProps({ ...props, multiTouchDrag: null });
    this.touchRotate = props.touchRotate ?? false;
  }

  protected override _onPinchStart(event: PinchEvent): boolean {
    const started = super._onPinchStart(event);
    this.twoFingers = null;
    this.twoFingersStart = started
      ? { center: [event.offsetCenter.x, event.offsetCenter.y], rotation: event.rotation }
      : null;
    return started;
  }

  protected override _onPinch(event: PinchEvent): boolean {
    const start = this.twoFingersStart;
    if (!start || !this.isDragging()) return super._onPinch(event);
    const dy = event.offsetCenter.y - start.center[1];
    this.twoFingers ??= twoFingerGesture({
      dx: event.offsetCenter.x - start.center[0],
      dy,
      scale: event.scale,
      twist: event.rotation - start.rotation,
    });
    // Held still until it's clear which: a tilt that zoomed first would jump.
    if (!this.twoFingers) return true;
    if (this.twoFingers === 'pinch') return super._onPinch(event);
    // The same rate as a turning drag: the screen's height is half a turn.
    const { height } = this.controllerState.getViewportProps();
    const next = this.controllerState.rotate({ deltaAngleY: (dy / height) * 180 });
    this.updateViewport(next, null, { isDragging: true, isRotating: true });
    return true;
  }

  protected override _onPinchEnd(event: PinchEvent): boolean {
    const tilting = this.twoFingers === 'tilt' && this.isDragging();
    this.twoFingers = null;
    this.twoFingersStart = null;
    if (!tilting) return super._onPinchEnd(event);
    const next = this.controllerState.zoomEnd().rotateEnd();
    this.updateViewport(next, null, { isDragging: false, isRotating: false });
    return true;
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
