/**
 * Save image: the 3D view as it is on screen, with a footer under it naming the place in view,
 * the records date and the 811 warning, so the picture still says what it is once it leaves the
 * site. The footer sits below the view rather than over it, so it never hides the street.
 */

export interface PictureCaption {
  /** "1560 Broadway, New York City"; ui/inView.ts decides it. */
  title: string;
  /** "Dec 5, 2026", or null when the records were read live. */
  recordsAsOf: string | null;
  /** The city's 811 notice period, `region.markout.notice`: "two full working days". */
  notice: string;
  /** Saved from the exploded view, whose layers are spaced evenly, not by depth. */
  exploded: boolean;
}

/** The exploded view's own warning, as its on-screen notice gives it. */
export const NOT_TO_SCALE = 'Not to scale: layers are spaced evenly, not by depth.';

/**
 * The records line, and the warnings for the band: the 811 warning worded as the lot report
 * words it, then, for the exploded view, that the depths aren't drawn to scale. A picture of the
 * exploded stack without that line would show made-up depths as if they were real.
 */
export const captionLines = ({ recordsAsOf, notice, exploded }: PictureCaption) => ({
  records: recordsAsOf
    ? `Records as of ${recordsAsOf}. Lines are drawn where records place them.`
    : 'Records read today. Lines are drawn where records place them.',
  warnings: [
    `Built from public records. This is not a utility locate. Call 811 at least ${notice} before you dig.`,
    ...(exploded ? [NOT_TO_SCALE] : []),
  ],
});

/** Greedy word wrap: as many words to a line as fit in `width`. */
export const wrapWords = (text: string, width: number, measure: (line: string) => number) =>
  text.split(' ').reduce<string[]>((lines, word) => {
    const last = lines.at(-1);
    if (last !== undefined && measure(`${last} ${word}`) <= width) {
      lines[lines.length - 1] = `${last} ${word}`;
      return lines;
    }
    return [...lines, word];
  }, []);

const HEAD_CSS_PX = 62;
const PAD_CSS_PX = 16;
const WARNING_SIZE_CSS_PX = 15;
const WARNING_LINE_CSS_PX = 20;
// Below this a phone-width picture wraps the warning onto another line rather than shrink it.
const WARNING_MIN_CSS_PX = 13;
const ICON_CSS_PX = 20;
// The site's mark: a strip of locator paint, electric, gas, telecom, water, sewer (style.css .mark).
const MARK_COLORS = ['#e3262b', '#f2c200', '#f47c20', '#1f6fd1', '#2e9a48'];
// Caution yellow and its ink are the site's 811 colors (--hivis, --on-hivis), the same in both
// themes: the warning band reads the same on a light or dark picture, at about 12:1.
const HIVIS = '#ffd60a';
const ON_HIVIS = '#1b2230';

const BODY_FONT = (weight: number, size: number) => `${weight} ${size}px Barlow, sans-serif`;
const DISPLAY_FONT = (size: number) => `800 ${size}px "Barlow Condensed", sans-serif`;

/** A warning triangle with its "!", `size` wide, its tip at `top`. */
const drawWarningIcon = (
  context: CanvasRenderingContext2D,
  x: number,
  top: number,
  size: number,
) => {
  const height = size * 0.9;
  context.save();
  context.fillStyle = ON_HIVIS;
  context.lineJoin = 'round';
  context.lineWidth = size * 0.12;
  context.strokeStyle = ON_HIVIS;
  context.beginPath();
  context.moveTo(x + size / 2, top);
  context.lineTo(x + size, top + height);
  context.lineTo(x, top + height);
  context.closePath();
  context.fill();
  context.stroke();
  context.fillStyle = HIVIS;
  const stem = size * 0.12;
  context.fillRect(x + size / 2 - stem / 2, top + height * 0.32, stem, height * 0.36);
  context.fillRect(x + size / 2 - stem / 2, top + height * 0.76, stem, stem);
  context.restore();
};

/**
 * Draws `view` (a canvas just redrawn, so its pixels are still there) above the footer. Must run
 * in the same task as the redraw: WebGL clears a frame once the browser has shown it.
 */
export const framePicture = (
  view: HTMLCanvasElement,
  caption: PictureCaption,
  colors: { ground: string; panel: string; ink: string; muted: string; line: string },
) => {
  // The canvas is drawn at up to 2x the CSS size; the footer follows the same scale.
  const scale = view.width / Math.max(1, view.clientWidth || view.width);
  const pad = PAD_CSS_PX * scale;
  const room = view.width - pad * 2;
  const picture = document.createElement('canvas');
  const measuring = picture.getContext('2d');
  if (!measuring) throw new Error('No 2D canvas');
  const { records, warnings } = captionLines(caption);

  // The warnings keep one legible size and wrap on a narrow phone, each starting its own line.
  // Where one takes more than two lines they step down a little, never below 13 CSS px.
  const iconRoom = (ICON_CSS_PX + 10) * scale;
  const textRoom = room - iconRoom;
  let warningSize = WARNING_SIZE_CSS_PX * scale;
  measuring.font = BODY_FONT(600, warningSize);
  const wrapAll = () =>
    warnings.map((warning) =>
      wrapWords(warning, textRoom, (line) => measuring.measureText(line).width),
    );
  let wrapped = wrapAll();
  if (wrapped.some((lines) => lines.length > 2)) {
    warningSize = Math.max(WARNING_MIN_CSS_PX * scale, warningSize * 0.87);
    measuring.font = BODY_FONT(600, warningSize);
    wrapped = wrapAll();
  }
  const warningLines = wrapped.flat();
  const lineHeight = (WARNING_LINE_CSS_PX * warningSize) / WARNING_SIZE_CSS_PX;
  const bandPad = 11 * scale;
  const band = Math.round(bandPad * 2 + lineHeight * warningLines.length);
  const head = Math.round(HEAD_CSS_PX * scale);

  picture.width = view.width;
  picture.height = view.height + head + band;
  // Resizing a canvas resets its drawing state, so this context starts clean.
  const context = picture.getContext('2d')!;

  context.fillStyle = colors.ground;
  context.fillRect(0, 0, picture.width, view.height);
  context.drawImage(view, 0, 0);

  context.fillStyle = colors.panel;
  context.fillRect(0, view.height, picture.width, head);
  context.fillStyle = colors.line;
  context.fillRect(0, view.height, picture.width, Math.max(1, scale));

  // The mark and wordmark sit small at the footer's top right, as the site's header has them,
  // with the address of the site under them.
  const markSize = 13 * scale;
  context.font = DISPLAY_FONT(16 * scale);
  const wordWidth = context.measureText('Subsola').width;
  const brandWidth = markSize + 5 * scale + wordWidth;
  const brandX = picture.width - pad - brandWidth;
  const markY = view.height + 14 * scale;
  context.save();
  context.beginPath();
  context.roundRect(brandX, markY, markSize, markSize, 3.5 * scale);
  context.clip();
  MARK_COLORS.forEach((color, i) => {
    context.fillStyle = color;
    context.fillRect(brandX + (i * markSize) / 5, markY, markSize / 5 + 0.5, markSize);
  });
  context.restore();
  context.fillStyle = colors.muted;
  context.textBaseline = 'alphabetic';
  context.fillText('Subsola', brandX + markSize + 5 * scale, markY + markSize - 0.5 * scale);
  context.font = BODY_FONT(500, 12.5 * scale);
  const site = 'subsola.com';
  const siteWidth = context.measureText(site).width;
  context.fillText(site, picture.width - pad - siteWidth, view.height + 48 * scale);

  // The title and records line shrink to fit a narrow phone rather than run off the edge, and
  // leave room for the brand beside them.
  const fit = (text: string, font: (size: number) => string, size: number, width: number) => {
    context.font = font(size * scale);
    const wide = context.measureText(text).width;
    if (wide > width) context.font = font((size * scale * width) / wide);
  };
  context.fillStyle = colors.ink;
  fit(caption.title, DISPLAY_FONT, 24, room - brandWidth - 16 * scale);
  context.fillText(caption.title, pad, view.height + 30 * scale);
  context.fillStyle = colors.muted;
  fit(records, (size) => BODY_FONT(500, size), 12.5, room - siteWidth - 16 * scale);
  context.fillText(records, pad, view.height + 48 * scale);

  const bandTop = view.height + head;
  context.fillStyle = HIVIS;
  context.fillRect(0, bandTop, picture.width, band);
  const iconSize = ICON_CSS_PX * scale;
  drawWarningIcon(context, pad, bandTop + (band - iconSize * 0.9) / 2, iconSize);
  context.fillStyle = ON_HIVIS;
  context.font = BODY_FONT(600, warningSize);
  context.textBaseline = 'middle';
  warningLines.forEach((line, i) =>
    context.fillText(line, pad + iconRoom, bandTop + bandPad + lineHeight * (i + 0.5)),
  );
  return picture;
};

export const pictureBlob = (picture: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    picture.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Empty picture'))),
      'image/png',
    ),
  );
