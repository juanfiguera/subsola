import { formatFeet } from '../../src/depth';
import { UTILITY_STYLES, type UtilityKind } from '../../src/utilities';
import type { WhatsUnder } from '../mcp/answers';
import { escapeXml, fitStreet, HEIGHT, WIDTH } from './draw';

/**
 * The saved street picture: the layers under one address lifted apart, each labeled with its
 * expected depth, beside the address. The map's Save image button asks /og/layers for it
 * (functions/og/layers.ts). An SVG string, made a PNG by resvg; pure, so it's tested without
 * the renderer.
 */

export interface StreetLayer {
  utility: UtilityKind;
  label: string;
  depth: string;
}

export interface LayersPicture {
  street: string;
  city: string;
  /** "Dec 5, 2026": when the records were built. */
  recordsAsOf: string;
  /** Under the street, shallowest first. */
  layers: StreetLayer[];
}

const INK = '#1b2230';
const INK_2 = '#3a4352';
const INK_3 = '#525c6b';
const GROUND = '#e6e9ee';
const EDGE = '#c5cbd5';
const HIVIS = '#f2c200';
const MARK_COLORS = (['electric', 'gas', 'telecom', 'water', 'sewer'] as const).map(
  (kind) => UTILITY_STYLES[kind].color,
);

// The link preview's title sizes (draw.ts fitStreet): characters that fit one line at each.
const TITLE_SIZES = [
  [72, 11],
  [60, 14],
  [50, 17],
  [42, 20],
] as const;
const oneLineSize = (text: string) =>
  TITLE_SIZES.find(([, max]) => text.length <= max)?.[0] ?? null;

// Whole and half feet read as numbers, so a range is "1.5–4 ft" rather than "1 ft 6 in to 4 ft".
const short = (feet: number) => Number.isInteger(feet * 2);

/** A depth as the picture's labels say it, always marked as an estimate unless measured. */
export const depthLabel = (depth: WhatsUnder['utilities'][number]['depth']) => {
  if (depth.measuredFt !== null) return `about ${formatFeet(depth.measuredFt)}, measured`;
  if (depth.shallowestFt === null) return 'depth not published';
  const deepest = depth.deepestFt ?? depth.shallowestFt;
  if (deepest === depth.shallowestFt) return `about ${formatFeet(deepest)} est.`;
  return short(depth.shallowestFt) && short(deepest)
    ? `${depth.shallowestFt}–${deepest} ft est.`
    : `${formatFeet(depth.shallowestFt)} to ${formatFeet(deepest)} est.`;
};

const sortDepth = (depth: WhatsUnder['utilities'][number]['depth']) =>
  depth.measuredFt ?? depth.shallowestFt ?? Number.POSITIVE_INFINITY;

/** One layer per kind of line out front (two water mains are one layer), shallowest on top. */
export const layersFromUtilities = (utilities: WhatsUnder['utilities']): StreetLayer[] => {
  const seen = new Map<string, WhatsUnder['utilities'][number]>();
  for (const utility of [...utilities].sort((a, b) => sortDepth(a.depth) - sortDepth(b.depth)))
    if (!seen.has(utility.label)) seen.set(utility.label, utility);
  return [...seen.values()].map((utility) => ({
    utility: utility.utility,
    label: utility.label,
    depth: depthLabel(utility.depth),
  }));
};

/** "2026-12-05T03:10:00Z" as "Dec 5, 2026". */
export const recordsDate = (builtAt: string) =>
  new Date(builtAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

// Dark text on the light paint colors, white on the rest.
const inkOn = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b! > 160 ? INK : '#ffffff';
};

// The stack is drawn in its own units, one plate a street block seen at an angle, then scaled
// into the picture's right side. A plate's corners, from its top corner at y.
const plate = (y: number) => `560,${y} 1010.3,${y + 260} 837.1,${y + 360} 386.8,${y + 100}`;
const PLATE_H = 360;
// The street's width across a plate, in the plate's own units; its front edge is at this lane.
const PLATE_DEPTH = 200;
const MAX_GAP = 110;
const STACK_LEFT = 386.8;
const STACK_W = 623.5;
const BOX = { x: 560, y: 18, w: 420, h: 594 };

const lineOn = (y: number, lane: number) =>
  `x1="${(560 - 0.866 * lane).toFixed(1)}" y1="${(y + 0.5 * lane).toFixed(1)}" x2="${(1010.3 - 0.866 * lane).toFixed(1)}" y2="${(y + 260 + 0.5 * lane).toFixed(1)}"`;

const stackLayer = (layers: StreetLayer[]) => {
  const plates = layers.length + 1;
  const gap = plates > 1 ? Math.min(MAX_GAP, (900 - PLATE_H) / (plates - 1)) : 0;
  const height = PLATE_H + (plates - 1) * gap;
  const scale = Math.min(BOX.w / STACK_W, BOX.h / height);
  const tx = BOX.x - STACK_LEFT * scale + (BOX.w - STACK_W * scale) / 2;
  const ty = BOX.y + (BOX.h - height * scale) / 2;
  const top = (i: number) => i * gap;
  // Each plate shows only the strip along its front edge that the plate above doesn't cover, as
  // deep as the gap; the line runs down the middle of that strip so every layer's line shows.
  const lane = PLATE_DEPTH - gap * 0.45;
  // Deepest first, so each layer lies over the ones below it.
  const under = layers
    .map((layer, i) => {
      const y = top(i + 1);
      const color = UTILITY_STYLES[layer.utility].color;
      return `<polygon points="${plate(y)}" fill="#ffffff" fill-opacity="0.3" stroke="${EDGE}" stroke-width="2"/><line ${lineOn(y, lane)} stroke="${color}" stroke-width="12" stroke-linecap="round"/>`;
    })
    .reverse()
    .join('');
  const street = `<polygon points="${plate(0)}" fill="#f4f6f8" stroke="${EDGE}" stroke-width="2"/><polygon points="525.4,20 975.7,280 871.7,340 421.4,80" fill="#9aa1ac"/><line x1="473.4" y1="50" x2="923.7" y2="310" stroke="#ffffff" stroke-width="3"/>`;
  const posts = [
    [STACK_LEFT, 100],
    [1010.3, 260],
    [837.1, 360],
  ]
    .map(
      ([x, y]) =>
        `<line x1="${x}" y1="${y}" x2="${x}" y2="${y! + top(plates - 1)}" stroke="#d3d8e0" stroke-width="1.5"/>`,
    )
    .join('');
  const stack = `<g transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${scale.toFixed(4)})">${posts}${under}${street}</g>`;

  // Each label sits off the plate's right corner, where nothing else is drawn.
  const labelX = tx + 1010.3 * scale + 14;
  const labels = [
    { number: 1, name: 'Street', detail: 'Surface and curbs', color: '#6b7380' },
    ...layers.map((layer, i) => ({
      number: i + 2,
      name: layer.label,
      detail: layer.depth,
      color: UTILITY_STYLES[layer.utility].color,
    })),
  ]
    .map((label, i) => {
      const y = ty + (top(i) + 260) * scale;
      return `<rect x="${labelX.toFixed(1)}" y="${(y - 11).toFixed(1)}" width="26" height="20" rx="10" fill="${label.color}"/><text x="${(labelX + 13).toFixed(1)}" y="${(y + 4).toFixed(1)}" font-size="12" fill="${inkOn(label.color)}" text-anchor="middle">${String(label.number).padStart(2, '0')}</text><text x="${(labelX + 34).toFixed(1)}" y="${(y - 1).toFixed(1)}" font-size="15" fill="${INK}">${escapeXml(label.name)}</text><text x="${(labelX + 34).toFixed(1)}" y="${(y + 15).toFixed(1)}" font-size="12" fill="${INK_3}">${escapeXml(label.detail)}</text>`;
    })
    .join('');
  return stack + labels;
};

export const streetLayersSvg = ({ street, city, recordsAsOf, layers }: LayersPicture): string => {
  const streetSize = oneLineSize(`${street},`);
  const citySize = oneLineSize(city);
  // "1 Market St," over "San Francisco" in one size when each fits a line; else the street
  // wraps as the link preview's does and the city goes small underneath.
  const cityBig = streetSize !== null && citySize !== null;
  const fitted = fitStreet(street);
  const size = cityBig ? Math.min(streetSize, citySize) : fitted.size;
  const lineHeight = Math.round(size * 0.96);
  const titleTop = 196;
  const titleLines = cityBig ? [`${street},`, city] : fitted.lines;
  const title = titleLines
    .map(
      (line, i) =>
        `<text x="72" y="${titleTop + size * 0.8 + i * lineHeight}" font-family="Barlow Condensed" font-weight="800" font-size="${size}" fill="${INK}">${escapeXml(line)}</text>`,
    )
    .join('');
  let below = titleTop + size * 0.8 + (titleLines.length - 1) * lineHeight;
  const cityLine = cityBig
    ? ''
    : `<text x="72" y="${(below += 40)}" font-size="26" fill="${INK_2}">${escapeXml(city)}</text>`;
  const notes = [
    `From public records as of ${recordsAsOf}.`,
    'Depths are estimates unless marked measured.',
    'Layers spaced apart to read.',
  ]
    .map(
      (line, i) =>
        `<text x="72" y="${below + 44 + i * 24}" font-size="17" fill="${INK_2}">${escapeXml(line)}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="Barlow" font-weight="600">
  <defs><clipPath id="mark"><rect x="72" y="58" width="34" height="34" rx="8"/></clipPath></defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${GROUND}"/>
  ${stackLayer(layers)}
  <g clip-path="url(#mark)">${MARK_COLORS.map(
    (color, i) => `<rect x="${72 + i * 6.8}" y="58" width="6.8" height="34" fill="${color}"/>`,
  ).join('')}</g>
  <text x="118" y="86" font-family="Barlow Condensed" font-weight="800" font-size="36" fill="${INK}">Subsola</text>
  <text x="72" y="170" font-size="22" fill="${INK_3}">What's under</text>
  ${title}
  ${cityLine}
  ${notes}
  <rect x="72" y="${HEIGHT - 92}" width="5" height="50" fill="${HIVIS}"/>
  <text x="90" y="${HEIGHT - 72}" font-size="17" fill="${INK_3}">Research, not a utility locate.</text>
  <text x="90" y="${HEIGHT - 49}" font-size="17" fill="${INK_3}">Call 811 before you dig. · subsola.com</text>
</svg>`;
};
