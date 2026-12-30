import { OrbitView, type OrbitViewState } from '@deck.gl/core';
import { describe, expect, it } from 'vitest';
import {
  arrowMove,
  type InteractionFlags,
  StreetController,
  TILT_STEP,
  TURN_STEP,
  userMoving,
} from './streetController';

type ControllerOptions = ConstructorParameters<typeof StreetController>[0];
type ControllerEvent = Parameters<StreetController['handleEvent']>[0];

const WIDTH = 800;
const HEIGHT = 600;
const START = { target: [10, 20, 0], zoom: 2, rotationX: 45, rotationOrbit: 30 } as const;

/** A controller wired the way Deck wires it, minus the canvas, recording what it reports. */
const setup = () => {
  const view = new OrbitView({ orbitAxis: 'Z', orthographic: true, fovy: 5 });
  const registered = new Set<string>();
  const reports: OrbitViewState[] = [];
  const controller = new StreetController({
    timeline: {} as ControllerOptions['timeline'],
    eventManager: {
      on: (name: string) => registered.add(name),
      off: (name: string) => registered.delete(name),
    } as unknown as ControllerOptions['eventManager'],
    makeViewport: (viewState: Record<string, unknown>) =>
      view.makeViewport({ width: WIDTH, height: HEIGHT, viewState: viewState as OrbitViewState })!,
    onViewStateChange: ({ viewState }) => reports.push(viewState as OrbitViewState),
    onStateChange: () => {},
  });
  let current: OrbitViewState = { ...START, target: [...START.target] };
  const apply = () =>
    controller.setProps({
      id: 'street',
      x: 0,
      y: 0,
      width: WIDTH,
      height: HEIGHT,
      ...current,
      minRotationX: -6,
      maxRotationX: 90,
      inertia: 0,
      dragMode: 'rotate',
      touchRotate: true,
    });
  apply();
  /** Sends an event, then feeds the reported view back in, as Deck does between events. */
  const send = (event: Record<string, unknown>) => {
    const before = reports.length;
    controller.handleEvent({
      stopPropagation: () => {},
      srcEvent: {},
      ...event,
    } as unknown as ControllerEvent);
    // Keys report a short transition to their view; only where it ends matters here.
    if (reports.length > before) {
      const { target, zoom, rotationX, rotationOrbit } = reports[reports.length - 1]!;
      current = { target, zoom, rotationX, rotationOrbit };
      apply();
    }
    return current;
  };
  const drag = (from: [number, number], to: [number, number], extra = {}) => {
    send({ type: 'panstart', offsetCenter: { x: from[0], y: from[1] }, ...extra });
    send({ type: 'panmove', offsetCenter: { x: to[0], y: to[1] }, ...extra });
    return send({ type: 'panend', offsetCenter: { x: to[0], y: to[1] }, velocity: 0, ...extra });
  };
  const key = (code: string, shiftKey = false) =>
    send({ type: 'keydown', key: code, srcEvent: { code, shiftKey } });
  return { registered, drag, key, send };
};

describe('arrowMove', () => {
  it('turns left and right, and tilts up toward the horizon', () => {
    expect(arrowMove('ArrowLeft', false)).toEqual({ kind: 'turn', orbit: -TURN_STEP, tilt: 0 });
    expect(arrowMove('ArrowRight', false)).toEqual({ kind: 'turn', orbit: TURN_STEP, tilt: 0 });
    expect(arrowMove('ArrowUp', false)).toEqual({ kind: 'turn', orbit: 0, tilt: -TILT_STEP });
    expect(arrowMove('ArrowDown', false)).toEqual({ kind: 'turn', orbit: 0, tilt: TILT_STEP });
  });

  it('slides with Shift, like a Shift-drag', () => {
    expect(arrowMove('ArrowLeft', true)).toMatchObject({ kind: 'slide', y: 0 });
    expect(arrowMove('ArrowUp', true)).toMatchObject({ kind: 'slide', x: 0 });
  });

  it('leaves every other key alone', () => {
    expect(arrowMove('KeyQ', false)).toBeNull();
    expect(arrowMove('Equal', true)).toBeNull();
  });
});

describe('StreetController', () => {
  it('turns and tilts about the target on a plain drag', () => {
    const { drag } = setup();
    const after = drag([400, 300], [600, 360]);
    expect(after.target).toEqual(START.target);
    expect(after.rotationOrbit).toBeCloseTo(START.rotationOrbit + (200 / WIDTH) * 180);
    expect(after.rotationX).toBeCloseTo(START.rotationX + (60 / HEIGHT) * 180);
  });

  it('keeps the tilt within its limits', () => {
    const { drag } = setup();
    expect(drag([400, 0], [400, 600]).rotationX).toBe(90);
    expect(drag([400, 600], [400, 0]).rotationX).toBe(-6);
  });

  it('moves the map on a right-drag or a Shift-drag, keeping the bearing', () => {
    for (const extra of [{ rightButton: true }, { srcEvent: { shiftKey: true } }]) {
      const { drag } = setup();
      const after = drag([400, 300], [500, 300], extra);
      expect(after.rotationOrbit).toBe(START.rotationOrbit);
      expect(after.target).not.toEqual(START.target);
    }
  });

  it('pinches, twists and pans with two fingers, and never tilts', () => {
    const { send, registered } = setup();
    // A two-finger slide would tilt instead, and hold the pinch back until it fails.
    expect(registered.has('multipanstart')).toBe(false);
    expect(registered.has('pinchstart')).toBe(true);
    send({ type: 'pinchstart', offsetCenter: { x: 400, y: 300 }, scale: 1, rotation: 0 });
    send({ type: 'pinchmove', offsetCenter: { x: 460, y: 340 }, scale: 2, rotation: -20 });
    const after = send({
      type: 'pinchend',
      offsetCenter: { x: 460, y: 340 },
      scale: 2,
      rotation: -20,
    });
    expect(after.zoom).toBeCloseTo(START.zoom + 1);
    expect(after.rotationOrbit).toBeCloseTo(START.rotationOrbit + 20);
    expect(after.rotationX).toBe(START.rotationX);
    expect(after.target).not.toEqual(START.target);
  });

  it('turns and tilts on plain arrows, about the target', () => {
    const { key } = setup();
    expect(key('ArrowRight').rotationOrbit).toBe(START.rotationOrbit + TURN_STEP);
    expect(key('ArrowLeft').rotationOrbit).toBe(START.rotationOrbit);
    expect(key('ArrowUp').rotationX).toBe(START.rotationX - TILT_STEP);
    const after = key('ArrowDown');
    expect(after.rotationX).toBe(START.rotationX);
    expect(after.target).toEqual(START.target);
  });

  it('moves the map on Shift+arrows', () => {
    const { key } = setup();
    const after = key('ArrowRight', true);
    expect(after.rotationOrbit).toBe(START.rotationOrbit);
    expect(after.target).not.toEqual(START.target);
  });

  it('still zooms on the plus and minus keys', () => {
    const { key } = setup();
    expect(key('Equal').zoom).toBeGreaterThan(START.zoom);
  });
});

describe('userMoving', () => {
  it('counts a drag, and the glide after a flick, as the user moving', () => {
    expect(userMoving({ isPanning: true }, false)).toBe(true);
    expect(userMoving({ inTransition: true, isPanning: true }, false)).toBe(true);
    expect(userMoving({ inTransition: true, isRotating: true }, false)).toBe(true);
  });

  it("doesn't count the scene's own flights", () => {
    expect(userMoving({ inTransition: true }, true)).toBe(false);
    expect(userMoving({ inTransition: true }, false)).toBe(false);
    expect(userMoving({ inTransition: true, isPanning: true }, true)).toBe(false);
  });

  it('agrees with what the deck.gl controller reports for a flicked pan', () => {
    const view = new OrbitView({ orbitAxis: 'Z', orthographic: true, fovy: 5 });
    const flags: InteractionFlags[] = [];
    const controller = new StreetController({
      timeline: {} as ControllerOptions['timeline'],
      eventManager: { on: () => {}, off: () => {} } as unknown as ControllerOptions['eventManager'],
      makeViewport: (viewState: Record<string, unknown>) =>
        view.makeViewport({
          width: WIDTH,
          height: HEIGHT,
          viewState: viewState as OrbitViewState,
        })!,
      onViewStateChange: ({ interactionState }) => flags.push({ ...interactionState }),
      onStateChange: () => {},
    });
    const props = {
      id: 'street',
      x: 0,
      y: 0,
      width: WIDTH,
      height: HEIGHT,
      ...START,
      target: [...START.target] as [number, number, number],
    };
    controller.setProps({ ...props, inertia: 300, dragMode: 'rotate', touchRotate: true });
    const send = (event: Record<string, unknown>) =>
      controller.handleEvent({
        stopPropagation: () => {},
        srcEvent: { shiftKey: true },
        ...event,
      } as unknown as ControllerEvent);
    send({ type: 'panstart', offsetCenter: { x: 400, y: 300 } });
    send({ type: 'panmove', offsetCenter: { x: 460, y: 300 } });
    send({
      type: 'panend',
      offsetCenter: { x: 460, y: 300 },
      velocity: 1,
      velocityX: 1,
      velocityY: 0,
    });
    // The glide's frames carry these flags until it ends; deck.gl adds inTransition once Deck
    // hands the glide back to it.
    const glide = flags.at(-1)!;
    expect(glide.isPanning).toBe(true);
    expect(userMoving({ ...glide, inTransition: true }, false)).toBe(true);
  });
});
