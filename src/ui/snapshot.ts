/**
 * Save image: the 3D view as it is on screen, with a strip under it naming the address, the
 * records date and the 811 line, so the picture still says what it is once it leaves the site.
 */

export interface PictureCaption {
  /** "1 Market St, San Francisco" */
  title: string;
  /** "Dec 5, 2026", or null when the records were read live. */
  recordsAsOf: string | null;
}

/** The strip's two small lines, under the title. */
export const captionLines = ({ recordsAsOf }: PictureCaption) => [
  recordsAsOf
    ? `From public records as of ${recordsAsOf}. Lines are drawn where records place them.`
    : 'From public records read today. Lines are drawn where records place them.',
  'Research, not a utility locate. Call 811 before you dig. subsola.com',
];

const STRIP_CSS_PX = 76;
const PAD_CSS_PX = 16;
// The site's mark: a strip of locator paint, electric, gas, telecom, water, sewer (style.css .mark).
const MARK_COLORS = ['#e3262b', '#f2c200', '#f47c20', '#1f6fd1', '#2e9a48'];

/**
 * Draws `view` (a canvas just redrawn, so its pixels are still there) above the strip. Must run
 * in the same task as the redraw: WebGL clears a frame once the browser has shown it.
 */
export const framePicture = (
  view: HTMLCanvasElement,
  caption: PictureCaption,
  colors: { ground: string; panel: string; ink: string; muted: string; line: string },
) => {
  // The canvas is drawn at up to 2x the CSS size; the strip follows the same scale.
  const scale = view.width / Math.max(1, view.clientWidth || view.width);
  const strip = Math.round(STRIP_CSS_PX * scale);
  const pad = PAD_CSS_PX * scale;
  const picture = document.createElement('canvas');
  picture.width = view.width;
  picture.height = view.height + strip;
  const context = picture.getContext('2d');
  if (!context) throw new Error('No 2D canvas');

  context.fillStyle = colors.ground;
  context.fillRect(0, 0, picture.width, view.height);
  context.drawImage(view, 0, 0);

  context.fillStyle = colors.panel;
  context.fillRect(0, view.height, picture.width, strip);
  context.fillStyle = colors.line;
  context.fillRect(0, view.height, picture.width, Math.max(1, scale));

  // The mark and wordmark sit small at the strip's top right, as the site's header has them.
  const markSize = 13 * scale;
  context.font = `800 ${16 * scale}px "Barlow Condensed", sans-serif`;
  const wordWidth = context.measureText('Subsola').width;
  const brandWidth = markSize + 5 * scale + wordWidth;
  const brandX = picture.width - pad - brandWidth;
  const markY = view.height + 18 * scale;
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

  // Lines shrink to fit a narrow phone rather than run off the edge; the two small lines share
  // one size, set by the wider, so they read as a pair. The title leaves room for the brand.
  const room = picture.width - pad * 2;
  const write = (
    lines: [string, number][],
    font: (size: number) => string,
    size: number,
    width = room,
  ) => {
    context.font = font(size * scale);
    const widest = Math.max(...lines.map(([text]) => context.measureText(text).width));
    if (widest > width) context.font = font((size * scale * width) / widest);
    for (const [text, y] of lines) context.fillText(text, pad, view.height + y * scale);
  };
  context.fillStyle = colors.ink;
  write(
    [[caption.title, 30]],
    (size) => `800 ${size}px "Barlow Condensed", sans-serif`,
    24,
    room - brandWidth - 16 * scale,
  );
  context.fillStyle = colors.muted;
  const [records, notice] = captionLines(caption);
  write(
    [
      [records!, 50],
      [notice!, 66],
    ],
    (size) => `500 ${size}px Barlow, sans-serif`,
    12.5,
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
