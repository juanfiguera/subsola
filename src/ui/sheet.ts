/**
 * On a phone the card is a bottom sheet: `peek` shows the title, `half` the details and `full`
 * everything under the search bar. The heights live in CSS (body[data-sheet]); this sets the
 * state, follows a drag on the handle and snaps to the nearest height when it's let go. Its
 * height goes out as --sheet so the controls floating above it can follow.
 */
export type SheetState = 'peek' | 'half' | 'full';

// Less movement than this is a tap on the handle, not a drag.
const TAP_PX = 6;
// A drag let go faster than this, in pixels a millisecond, goes on to the next height that way
// even when it's still nearer the old one: a flick.
const FLICK_PX_PER_MS = 0.3;
const STATES = ['peek', 'half', 'full'] as const;

export const createSheet = (
  sheet: HTMLElement,
  handle: HTMLElement,
  body: HTMLElement,
  phone: MediaQueryList,
) => {
  let state: SheetState = 'peek';

  const publishHeight = () =>
    document.documentElement.style.setProperty(
      '--sheet',
      `${phone.matches ? sheet.getBoundingClientRect().height : 0}px`,
    );

  const apply = () => {
    if (phone.matches) document.body.dataset.sheet = state;
    else delete document.body.dataset.sheet;
    handle.setAttribute(
      'aria-label',
      state === 'full' ? 'Show less of the card' : 'Show more of the card',
    );
    publishHeight();
  };

  const set = (next: SheetState) => {
    state = next;
    apply();
  };

  /** The height each state settles at, read from the CSS by trying it on. */
  const heightOf = (candidate: SheetState) => {
    document.body.dataset.sheet = candidate;
    const height = sheet.getBoundingClientRect().height;
    document.body.dataset.sheet = state;
    return height;
  };

  /** Follows a drag that started at `startY`, and settles it where it's let go. */
  const drag = (startY: number) => {
    const startHeight = sheet.getBoundingClientRect().height;
    // Without the height animation first, trying a state on would read a height mid-animation.
    sheet.classList.add('is-dragging');
    const heights = STATES.map((s) => [s, heightOf(s)] as const);
    const lowest = Math.min(...heights.map(([, height]) => height));
    const highest = Math.max(...heights.map(([, height]) => height));
    let last = { y: startY, time: performance.now() };
    let speed = 0;

    const move = (y: number) => {
      const now = performance.now();
      // Upward positive, eased so one late jittery sample doesn't decide the flick.
      if (now > last.time) speed = speed * 0.3 + (0.7 * (last.y - y)) / (now - last.time);
      last = { y, time: now };
      const height = Math.min(highest, Math.max(lowest, startHeight + startY - y));
      sheet.style.height = `${height}px`;
      publishHeight();
    };
    const end = () => {
      sheet.classList.remove('is-dragging');
      const height = sheet.getBoundingClientRect().height;
      sheet.style.height = '';
      // A pause before letting go is a placement, not a flick.
      const moving = performance.now() - last.time < 100 ? speed : 0;
      const ordered = [...heights].sort((a, b) => a[1] - b[1]);
      if (Math.abs(moving) > FLICK_PX_PER_MS) {
        const next =
          moving > 0
            ? ordered.find(([, at]) => at > height + 1)
            : [...ordered].reverse().find(([, at]) => at < height - 1);
        set((next ?? (moving > 0 ? ordered.at(-1) : ordered[0]))![0]);
        return;
      }
      const [nearest] = heights.reduce((best, entry) =>
        Math.abs(entry[1] - height) < Math.abs(best[1] - height) ? entry : best,
      );
      set(nearest);
    };
    return { move, end };
  };

  handle.addEventListener('pointerdown', (down) => {
    if (!phone.matches) return;
    handle.setPointerCapture(down.pointerId);
    const startY = down.clientY;
    const following = drag(startY);
    const move = (event: PointerEvent) => following.move(event.clientY);
    const end = (event: PointerEvent) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (Math.abs(event.clientY - startY) < TAP_PX) {
        following.end();
        set(state === 'peek' ? 'half' : 'peek');
        return;
      }
      following.end();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });

  // The card itself drags the sheet too: the handle alone was too small a target, and a swipe
  // on the card scrolled it inside its peek instead. Up grows the sheet until it's full, then
  // scrolls; down scrolls back to the top, then shrinks it. Touch events, not pointer ones, so
  // the drag can stop the browser's own scrolling once it has decided.
  let touch: { x: number; y: number; mode: 'undecided' | 'sheet' | 'scroll' } | null = null;
  let following: ReturnType<typeof drag> | null = null;
  body.addEventListener(
    'touchstart',
    (event) => {
      if (!phone.matches || event.touches.length !== 1) return;
      const point = event.touches[0];
      touch = { x: point!.clientX, y: point!.clientY, mode: 'undecided' };
    },
    { passive: true },
  );
  body.addEventListener(
    'touchmove',
    (event) => {
      if (!touch || event.touches.length !== 1) return;
      const point = event.touches[0];
      const [x, y] = [point!.clientX, point!.clientY];
      if (touch.mode === 'undecided') {
        const [dx, dy] = [x - touch.x, y - touch.y];
        if (Math.hypot(dx, dy) < TAP_PX) return;
        const grows = dy < 0 && state !== 'full';
        const shrinks = dy > 0 && body.scrollTop <= 0;
        touch.mode = Math.abs(dy) > Math.abs(dx) && (grows || shrinks) ? 'sheet' : 'scroll';
        if (touch.mode === 'sheet') following = drag(touch.y);
      }
      if (touch.mode !== 'sheet' || !following) return;
      event.preventDefault();
      following.move(y);
    },
    { passive: false },
  );
  const release = () => {
    following?.end();
    following = null;
    touch = null;
  };
  body.addEventListener('touchend', release);
  body.addEventListener('touchcancel', release);

  // Enter or Space on the handle, which fires a click with no pointer behind it. A tap's own
  // click comes with a detail of 1 and was handled on pointerup.
  handle.addEventListener('click', (event) => {
    if (!phone.matches || event.detail !== 0) return;
    set(state === 'peek' ? 'half' : 'peek');
  });

  // The height animates between states and changes with the window, so keep --sheet current.
  new ResizeObserver(publishHeight).observe(sheet);
  phone.addEventListener('change', apply);
  apply();

  return { set, state: () => state };
};
