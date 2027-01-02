import type { LotReport, MainOutFront, StreetAcross } from '../report';
import { lotLineNote } from '../frontage';
import { CITY_CREDITS, linkCredit, NOT_ENDORSED, OSM_CREDIT } from '../attribution';
import { lotName, type Region } from '../regions';
import type { PermitRecord } from '../sources/permits';
import { WORK_LABELS, type WorkRecord } from '../sources/work';
import { shownHolder } from '../sources/holders';
import type { LotStreetWork } from '../streetWork';
import { permitDateText } from '../sources/permitDay';
import { houseSewerStatus } from '../sources/connections';
import { laHouseSewerText } from '../houseSewerText';
import {
  isPaused,
  PAUSED_SOURCES,
  pausedLookupText,
  SOURCES,
  type SourceKey,
} from '../sources/catalog';
import { CURB_VALVE_FROM_CURB_M } from '../scene/services';
import { ALONG_CURB_NOTE } from '../scene/curbLanes';
import { notOnRecordNote } from '../notOnRecord';
import {
  SD_JOINT_TRENCH_DRAWINGS,
  SDGE_RULE_15,
  SDMC_144_0240,
  SUBDIVISION_RULE_SHORT,
  subdivisionRuleNote,
} from '../scene/subdivisionRule';
import { depthStandards, FEET_TO_METERS, describeDepth, formatFeet } from '../depth';
import { RECYCLED_WATER, UTILITY_STYLES } from '../utilities';
import { isRecycled, isStormDrain, type SurveyedMain } from '../sources/mains';
import { escapeHtml, ownerName, titleCase } from './dom';
import { streetQr } from './streetQr';
import {
  CURB_VALVE_FAQ,
  houseSewerSummary,
  mainKind,
  permitSources,
  plural,
  sourceLink,
} from './cards';
import {
  DC_SERVICE_NOTE,
  DC_SERVICE_SUMMARY,
  CHI_NO_HOUSE_SEWER,
  CHI_NO_SERVICE,
  DAL_NO_HOUSE_SEWER,
  DAL_NO_SERVICE,
  SJ_NO_HOUSE_SEWER,
  MIA_NO_HOUSE_SEWER,
  MIA_NO_SERVICE,
  DEN_NO_SERVICE,
  denServiceText,
  serviceNeedsAction,
  SERVICE_MATERIAL_LABELS,
  dcServiceFacts,
  SD_SERVICE_NOTE,
  SD_SERVICE_SUMMARY,
  SEA_NO_SERVICE,
  seaSideSewerText,
  SERVICE_SUMMARY,
  serviceBasis,
  serviceLabel,
  sidedServiceText,
} from '../serviceText';

export interface ReportHeading {
  address: string;
  neighborhood: string;
  /** Long date the records were read, e.g. "October 25, 2026". */
  readOn: string;
  /** A shared link back to this street, printed so a paper copy leads to the live map. */
  link: string;
  region: Region;
}

const feet = (meters: number) => `${Math.round(meters / FEET_TO_METERS)} ft`;

const facts = (rows: [string, string][]) =>
  `<dl class="report-facts">${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>`;

const swatch = (color: string) =>
  `<span class="report-swatch" style="--accent:${color}" aria-hidden="true"></span>`;

/** A city's service line inventory held back for its terms (PAUSED_SOURCES), or null when shown. */
const pausedWaterBlock = (key: SourceKey) => {
  const paused = PAUSED_SOURCES[key];
  if (!paused) return null;
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict">Not shown</p>
      <p>${escapeHtml(paused.owner[0]!.toUpperCase() + paused.owner.slice(1))} publishes this lot's service line record, but its terms don't allow republishing it, so Subsola has paused it while asking for permission. Look the address up on <a href="${escapeHtml(paused.lookup)}" target="_blank" rel="noopener">${escapeHtml(paused.owner)}'s own map</a>.</p>
    </div>`;
};

const dcWaterBlock = (report: LotReport) => {
  const lot = report.water?.lot;
  if (!lot?.sides)
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3><p>DC Water's service line inventory has no entry for this lot.</p></div>`;
  const needsAction = lot.material === 'lead' || lot.material === 'galvanized';
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict${needsAction ? ' report-verdict-warn' : ''}">${escapeHtml(SERVICE_MATERIAL_LABELS[lot.material])}</p>
      <p>${DC_SERVICE_SUMMARY[lot.material]}</p>
      ${facts([...dcServiceFacts(lot.sides), ['Size and route', 'Not published']])}
      <p class="report-note">${DC_SERVICE_NOTE}</p>
    </div>`;
};

const sfWaterBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict">Not published by lot</p>
      <p>SFPUC publishes service line material only for the few hundred addresses where it still has lines to replace, not for every lot, so none is drawn here.</p>
    </div>`;

const sfSewerBlock = (report: LotReport) => {
  const paused = PAUSED_SOURCES.sfSideSewers;
  // Held back, so an empty record says nothing about the lot; "not on record" would be false.
  if (paused)
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3><p class="report-verdict">Not shown</p><p>${escapeHtml(paused.owner)} keeps its side sewer records private, so Subsola doesn't show them. <a href="${escapeHtml(paused.lookup)}" target="_blank" rel="noopener">${escapeHtml(pausedLookupText(paused)[0]!.toUpperCase() + pausedLookupText(paused).slice(1))}</a>. Nearly every building in the city drains to the public sewer.</p></div>`;
  const side = report.sideSewer;
  if (!side)
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3><p class="report-verdict">Not on record</p><p>San Francisco's side sewer records have no entry under this address. Nearly every building in the city drains to the public sewer.</p></div>`;
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">On record</p>
      <p>The city records this building's side sewer and its route to the sewer in the street, as drawn on the map. The property owner owns and maintains it.</p>
      ${facts([
        ['Size', side.diameterIn ? `${side.diameterIn} in` : 'Not recorded'],
        ['Material', side.material ?? 'Not recorded'],
        ['Depth', 'Not recorded'],
      ])}
    </div>`;
};

const laWaterBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict">Not published</p>
      <p>LADWP does not publish its service lines by lot. It reports finding no lead or galvanized service lines that need replacing.</p>
    </div>`;

const laSewerBlock = (report: LotReport) => {
  const { status, detail } = laHouseSewerText(report.nearbySideSewer);
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">${escapeHtml(status)}</p>
      <p>${escapeHtml(detail)}</p>
    </div>`;
};

const sdWaterBlock = (report: LotReport) => {
  const lot = report.water?.lot;
  if (!lot?.sides)
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3><p>The city's service line inventory has no entry for this address that Subsola could draw. It lists about 281,000 services with a location, and no lead ones.</p></div>`;
  const needsAction = lot.material === 'lead' || lot.material === 'galvanized';
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict${needsAction ? ' report-verdict-warn' : ''}">${escapeHtml(SERVICE_MATERIAL_LABELS[lot.material])}</p>
      <p>${SD_SERVICE_SUMMARY[lot.material]}</p>
      ${facts([...dcServiceFacts(lot.sides), ['Size and route', 'Not published']])}
      <p class="report-note">${SD_SERVICE_NOTE}</p>
    </div>`;
};

const sdSewerBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">Not published</p>
      <p>The city doesn't publish its house laterals. Its design guide puts them 5 to 7 ft below the top of the curb at the property line.</p>
    </div>`;

const seaWaterBlock = (report: LotReport) => {
  const lot = report.water?.lot;
  if (!lot?.sides)
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3><p>${SEA_NO_SERVICE}</p></div>`;
  const { summary, note, facts: rows } = sidedServiceText({ ...lot, sides: lot.sides });
  const needsAction = lot.material === 'lead' || lot.material === 'galvanized';
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict${needsAction ? ' report-verdict-warn' : ''}">${escapeHtml(serviceLabel(lot))}</p>
      <p>${summary}</p>
      ${facts(rows)}
      <p class="report-note">${note}</p>
    </div>`;
};

const seaSewerBlock = (report: LotReport) => {
  const { status, detail, facts: rows } = seaSideSewerText(report.sideSewer);
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}Side sewer</h3>
      <p class="report-verdict">${escapeHtml(status)}</p>
      <p>${escapeHtml(detail)}</p>
      ${rows.length ? facts(rows) : ''}
    </div>`;
};

const denWaterBlock = (report: LotReport) => {
  const lot = report.water?.lot;
  if (lot?.source !== 'denServiceLines')
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3><p>${DEN_NO_SERVICE}</p></div>`;
  const { summary, note, facts: rows } = denServiceText(lot);
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict${serviceNeedsAction(lot) ? ' report-verdict-warn' : ''}">${escapeHtml(serviceLabel(lot))}</p>
      <p>${summary}</p>
      ${facts([...rows, ['Size and route', 'Not published']])}
      <p class="report-note">${note}</p>
    </div>`;
};

const denSewerBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">Not published</p>
      <p>Denver doesn't publish its house sewers. The building's owner owns the line all the way to the main, and the city designs its sewers deep enough to take a house sewer from the basement.</p>
    </div>`;

// San Jose Water's inventory is paused for its terms; without the pause it still isn't built.
const sjWaterBlock = () =>
  pausedWaterBlock('sjServiceLines') ??
  `<div class="report-line"><h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3><p class="report-verdict">Not shown</p><p>Subsola doesn't draw San Jose Water's service line inventory yet.</p></div>`;

const sjSewerBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">Not published</p>
      <p>${SJ_NO_HOUSE_SEWER}</p>
    </div>`;

const chiWaterBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict">Not published</p>
      <p>${CHI_NO_SERVICE}</p>
    </div>`;

const chiSewerBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">Not published</p>
      <p>${CHI_NO_HOUSE_SEWER}</p>
    </div>`;

const dalWaterBlock = (report: LotReport) => {
  const lot = report.water?.lot;
  if (lot?.source !== 'dalServiceLines' || !lot.sides)
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3><p>${DAL_NO_SERVICE}</p></div>`;
  const { summary, note, facts: rows } = sidedServiceText({ ...lot, sides: lot.sides });
  const needsAction = lot.material === 'lead' || lot.material === 'galvanized';
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict${needsAction ? ' report-verdict-warn' : ''}">${escapeHtml(serviceLabel(lot))}</p>
      <p>${summary}</p>
      ${facts([...rows, ['Size and route', 'Not published']])}
      <p class="report-note">${note}</p>
    </div>`;
};

const dalSewerBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">Not published</p>
      <p>${DAL_NO_HOUSE_SEWER}</p>
    </div>`;

const miaWaterBlock = (report: LotReport) => {
  const lot = report.water?.lot;
  if (lot?.source !== 'miaServiceLines' || !lot.sides)
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3><p>${MIA_NO_SERVICE}</p></div>`;
  const { summary, note, facts: rows } = sidedServiceText({ ...lot, sides: lot.sides });
  const needsAction = lot.material === 'lead' || lot.material === 'galvanized';
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict${needsAction ? ' report-verdict-warn' : ''}">${escapeHtml(serviceLabel(lot))}</p>
      <p>${summary}</p>
      ${facts([...rows, ['Size and route', 'Not published']])}
      <p class="report-note">${note}</p>
    </div>`;
};

const miaSewerBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">Not published</p>
      <p>${MIA_NO_HOUSE_SEWER}</p>
    </div>`;

const dcSewerBlock = () => `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">Not published</p>
      <p>DC publishes no records of house sewer connections, so none is drawn. Nearly every DC building drains to the public sewer.</p>
    </div>`;

const waterBlock = (report: LotReport) => {
  const line = report.water;
  if (!line)
    return `<div class="report-line"><h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3><p>DEP's lead service line inventory has no entry for this lot. Vacant lots, parks and some city property are not included.</p></div>`;
  const { lot } = line;
  const needsAction = lot.material === 'lead' || lot.material === 'galvanized';
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.water.color)}Water service</h3>
      <p class="report-verdict${needsAction ? ' report-verdict-warn' : ''}">${escapeHtml(SERVICE_MATERIAL_LABELS[lot.material])}</p>
      <p>${SERVICE_SUMMARY[lot.material]}${needsAction ? ' DEP provides free lead test kits for tap water through 311.' : ''}</p>
      ${facts([
        ['How DEP knows', serviceBasis(lot.basis)],
        ['Size and route', 'Not published'],
        [
          'Curb valve',
          line.curbValve
            ? 'Required in the sidewalk 18 in from the curb'
            : 'Required 18 in from the curb; no mapped curb at this location',
        ],
        ...(lot.cityOwned ? [['Lot owner', 'City of New York'] as [string, string]] : []),
      ])}
    </div>`;
};

const sewerBlock = (report: LotReport) => {
  const status = houseSewerStatus(report.connectionPermits);
  const label =
    status.kind === 'assumed' ? 'Inferred' : status.kind === 'plugged' ? 'Plugged' : 'On record';
  return `
    <div class="report-line">
      <h3>${swatch(UTILITY_STYLES.sewer.color)}House sewer</h3>
      <p class="report-verdict">${label}</p>
      <p>${houseSewerSummary(report.connectionPermits).long}</p>
      ${facts([
        ['Size', "6 or 8 in under DEP's standard; this lot's is not published"],
        ['Route', 'Not published'],
      ])}
    </div>`;
};

const connectionTable = (report: LotReport) =>
  report.connectionPermits.length
    ? `<table class="report-table">
        <caption>DEP connection permits for this lot</caption>
        <thead><tr><th>Date</th><th>Work</th><th>Permit</th></tr></thead>
        <tbody>${report.connectionPermits
          .map(
            (p) =>
              `<tr><td>${escapeHtml(p.date)}</td><td>${escapeHtml(`${UTILITY_STYLES[p.utility].label} ${p.action.toLowerCase()}`)}</td><td>${escapeHtml(p.permitNumber)}</td></tr>`,
          )
          .join('')}</tbody>
      </table>`
    : '<p class="report-note">No DEP water or sewer connection permits for this lot since 2018, when published records begin.</p>';

/** Where the curb is from the lot line, measured back from the curb valve DEP's rule places. */
const curbDistanceM = (report: LotReport) => {
  const line = report.water;
  if (!line?.curbValve) return null;
  return (
    Math.hypot(line.curbValve[0] - line.b[0], line.curbValve[1] - line.b[1]) +
    CURB_VALVE_FROM_CURB_M
  );
};

// The drawing: a cut through the street in front of the lot, lot line at left.
/**
 * A caution triangle in the text color, so it holds on hi-vis yellow in both themes and on a
 * black and white printout. Named, so a screen reader announces the warning before the words.
 */
export const WARNING_ICON =
  '<svg class="warning-icon" viewBox="0 0 24 24" role="img" aria-label="Warning" focusable="false"><path d="M12 3.5 2.5 20.5h19Z"/><path d="M12 10v5"/><path d="M12 17.6v.1"/></svg>';

/** A hi-vis callout for the not-a-locate warnings: yellow is kept for 811 across the app. */
const warningCallout = (html: string, modifier: string) =>
  `<div class="report-warning ${modifier}" role="note">${WARNING_ICON}<p>${html}</p></div>`;

// The top leaves room for the lot, sidewalk and street bands and their names above them.
// The bottom holds the distance ticks and the axis's name under them.
interface SectionLayout {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const WIDE_SECTION: SectionLayout = {
  width: 680,
  height: 344,
  left: 70,
  right: 24,
  top: 52,
  bottom: 66,
};
// For a phone: the same drawing in fewer units across, so its type scales down less and stays
// readable at a phone's width.
const NARROW_SECTION: SectionLayout = {
  width: 420,
  height: 380,
  left: 46,
  right: 12,
  top: 52,
  bottom: 66,
};
const ZONE_BAND_PX = 18;
// How close two lines with no published depth can be before they share one callout: about the
// width of its "unknown" label.
const UNKNOWN_LABEL_PX = 48;
// The spacing of numbers side by side in one callout.
const CALLOUT_GAP_PX = 22;
// Average advance of the 11px depth labels beside each circle.
const DEPTH_CHAR_PX = 6.2;
// Average advance of the 12px semibold label face; generous, so estimates err toward a new row.
const LABEL_CHAR_PX = 6.6;

/**
 * A row for each centered label so none overlap: each takes the first row, top down, where it
 * clears the labels already there by `gap`. Rows come back in the labels' own order.
 */
export const labelRows = (labels: { x: number; width: number }[], gap = 10): number[] => {
  const rowEnds: number[] = [];
  const rows = new Array<number>(labels.length);
  const byLeft = labels
    .map((label, index) => ({
      left: label.x - label.width / 2,
      right: label.x + label.width / 2,
      index,
    }))
    .sort((a, b) => a.left - b.left);
  for (const { left, right, index } of byLeft) {
    let row = rowEnds.findIndex((end) => end + gap <= left);
    if (row === -1) row = rowEnds.push(right) - 1;
    else rowEnds[row] = right;
    rows[index] = row;
  }
  return rows;
};

/** Storm drains and recycled water are named apart from the sewer and water mains. */
const isOwnLine = (main: MainOutFront) => isStormDrain(main.surveyed) || isRecycled(main.surveyed);

/** What the report calls a line out front: its utility, a storm drain or recycled water. */
const mainLabel = (main: MainOutFront) =>
  main.surveyed && isOwnLine(main)
    ? mainKind(main.surveyed).replace(/ main$/, '')
    : UTILITY_STYLES[main.utility].label;

const mainColor = (main: MainOutFront) =>
  isRecycled(main.surveyed) ? RECYCLED_WATER.color : UTILITY_STYLES[main.utility].color;

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface DotLabel {
  /** The dot's center and the label's estimated width. */
  x: number;
  y: number;
  width: number;
  /** How far a label of more than one line runs below its first baseline. */
  below?: number;
}

export interface PlacedLabel {
  x: number;
  y: number;
  anchor: 'start' | 'end';
}

const overlapArea = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
  Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

// How much of a box falls outside the plot.
const outside = (box: Box, plot: Box) =>
  (box.x1 - box.x0) * (box.y1 - box.y0) - overlapArea(box, plot);

// Right of the dot first, then left, then nudged up or down a line at a time.
const LABEL_SPOTS = [0, -12, 12, -24, 24].flatMap((dy) =>
  (['start', 'end'] as const).map((anchor) => ({ dy, anchor })),
);

/**
 * Where each dot's label goes so it clears the plot's edges, the other dots and labels, anything in
 * `avoid`, and, where it can, the other pipes' lines down from the surface. Each label takes the first spot that clears all of
 * them; failing that, the one crossing the fewest bars; failing that, the one overlapping least.
 */
export const placeDotLabels = (
  dots: DotLabel[],
  bars: { x: number; y0: number; y1: number }[],
  plot: Box,
  // Other marks a label must not sit on, such as the lot's service lines.
  avoid: Box[] = [],
): PlacedLabel[] => {
  const placed: Box[] = [...avoid];
  const dotBoxes = dots.map((dot) => ({
    x0: dot.x - 8,
    x1: dot.x + 8,
    y0: dot.y - 8,
    y1: dot.y + 8,
  }));
  return dots.map((dot) => {
    const options = LABEL_SPOTS.map(({ dy, anchor }) => {
      const x = anchor === 'start' ? dot.x + 12 : dot.x - 12;
      const baseline = dot.y + 4 + dy;
      const box = {
        x0: anchor === 'start' ? x : x - dot.width,
        x1: anchor === 'start' ? x + dot.width : x,
        y0: baseline - 11,
        y1: baseline + 3 + (dot.below ?? 0),
      };
      const clash =
        outside(box, plot) +
        [...placed, ...dotBoxes].reduce((sum, other) => sum + overlapArea(box, other), 0);
      const blocked = clash > 0;
      const crossings = bars.filter(
        (bar) =>
          bar.x !== dot.x &&
          bar.x > box.x0 - 2 &&
          bar.x < box.x1 + 2 &&
          bar.y0 < box.y1 &&
          box.y0 < bar.y1,
      ).length;
      return { label: { x, y: baseline, anchor }, box, blocked, clash, crossings };
    });
    const open = options.filter((option) => !option.blocked);
    const best =
      open.find((option) => option.crossings === 0) ??
      [...open].sort((a, b) => a.crossings - b.crossings)[0] ??
      [...options].sort((a, b) => a.clash - b.clash)[0]!;
    placed.push(best.box);
    return best.label;
  });
};

/** Each line's number in the drawing and the table: 1 nearest the lot, counting out. */
const lineNumbers = (report: LotReport) =>
  new Map(
    [...report.mains]
      .sort((a, b) => a.distanceM - b.distanceM)
      .map((main, index) => [main, index + 1] as const),
  );

const numberMark = (main: MainOutFront, numbers: Map<MainOutFront, number>) =>
  `<span class="report-line-number" style="--accent:${mainColor(main)}">${numbers.get(main)}</span>`;

/**
 * The drawing's warning, read before the drawing: the one action first, in a line that reads at
 * a glance, then why it matters, then each way the drawing can be wrong as its own short point.
 */
const drawingWarning = (region: Region) =>
  `<div class="report-warning report-warning-drawing" role="note">${WARNING_ICON}
    <p class="report-warning-head">Stop! <a href="${region.markout.url}" target="_blank" rel="noopener">Call 811</a> before you dig.</p>
    <p class="report-warning-lead">Striking an underground utility line could result in death or serious injury. The call is free. Make it at least ${escapeHtml(region.markout.notice)} ahead, and wait for the utilities to mark their lines on the ground.</p>
    <ul class="report-warning-list">
      <li>This drawing is our best guess from public records. It does not replace having the utilities mark their lines.</li>
      <li>Some lines may be missing. Private lines, and lines whose owners keep their records private, are not shown.</li>
      <li>A line may be shallower, deeper or off to one side of where it is drawn.</li>
      <li>Pipe sizes are not drawn to scale. A large water main and a small gas line look the same.</li>
      <li>Before using machines, dig by hand or with a vacuum truck to find each line.</li>
    </ul>
  </div>`;

/** Which street the drawing cuts and which way it looks, so it can be matched to the ground. */
const figureTitle = (across: StreetAcross | undefined) => {
  if (!across?.street && !across?.looking) return '';
  const street = across.street
    ? `Section across ${escapeHtml(across.street)}`
    : 'Section across the street';
  const looking = across.looking ? `, looking ${across.looking}` : '';
  return `<p class="report-figure-title"><strong>${street}${looking}.</strong> This lot is on the left.</p>`;
};

/** A depth the way a drawing writes it: 3'5", or 5' on the foot. */
const shortFeet = (feet: number) => {
  const whole = Math.floor(feet);
  const inches = Math.round((feet - whole) * 12);
  return inches ? `${whole}'${inches}"` : `${whole}'`;
};

/**
 * The depth the drawing shows for a line: one its owner measured and published, else the
 * shallowest its owner's standard allows, else none, with how deep it could be.
 */
const shownDepth = (
  main: MainOutFront,
): { kind: 'measured' | 'min'; ft: number } | { kind: 'unknown'; deepestFt: number } | null => {
  if (main.surveyed?.depthFt) return { kind: 'measured', ft: main.surveyed.depthFt };
  const standard = depthStandards()[main.utility];
  if (!standard) return null;
  return standard.basis === 'unknown'
    ? { kind: 'unknown', deepestFt: standard.deepestFt }
    : { kind: 'min', ft: standard.shallowestFt };
};

/** Both curbs in feet from the lot line; the far one only when the near one is known too. */
const curbsFt = (report: LotReport) => {
  const curb = curbDistanceM(report);
  const curbFt = curb !== null ? curb / FEET_TO_METERS : null;
  const farCurbFt =
    curbFt !== null && report.across?.farCurbM ? report.across.farCurbM / FEET_TO_METERS : null;
  return { curbFt, farCurbFt };
};

/** A line past the middle of the street is measured from the far curb, the one nearer to it. */
const onFarSideOf = (report: LotReport, main: MainOutFront) => {
  const { curbFt, farCurbFt } = curbsFt(report);
  return (
    curbFt !== null &&
    farCurbFt !== null &&
    main.distanceM / FEET_TO_METERS > (curbFt + farCurbFt) / 2
  );
};

/**
 * Where a line runs across the street: under which strip, and how far from the nearer curb, the
 * edge a crew can see and tape from. Null where the curb isn't known.
 */
const placeOf = (report: LotReport, main: MainOutFront) => {
  const { curbFt, farCurbFt } = curbsFt(report);
  if (curbFt === null) return null;
  const far = onFarSideOf(report, main);
  const ft = main.distanceM / FEET_TO_METERS;
  const at = far ? farCurbFt! : curbFt;
  const off = Math.round(Math.abs(ft - at));
  // Behind a curb is its sidewalk side: toward this lot for the near curb, away for the far one.
  const behind = far ? ft > at : ft < at;
  return {
    under: off < 1 ? 'Curb line' : behind ? (far ? 'Far sidewalk' : 'Sidewalk') : 'Street',
    fromCurb: off < 1 ? 'At curb' : `${off} ft${far ? ' (far curb)' : ''}`,
  };
};

export const sectionDrawing = (report: LotReport, region: Region) => {
  const mains = report.mains;
  if (!mains.length) return '';
  const curb = curbDistanceM(report);
  const { curbFt, farCurbFt } = curbsFt(report);
  // Cities map curbs but not lot lines, so the far sidewalk is drawn as wide as the near one.
  const farLotFt = farCurbFt !== null ? farCurbFt + curbFt! : null;
  const reachFt = Math.max(
    Math.max(...mains.map((m) => m.distanceM), curb ?? 0) / FEET_TO_METERS + 6,
    farLotFt !== null ? farLotFt + 6 : 0,
  );
  // Deep enough for the deepest line drawn, so a measured 20 ft sewer isn't pinned to the
  // bottom: 10 ft for most streets, and past that in round steps with no more than six gridlines.
  const deepestFt = Math.max(
    0,
    ...mains.map((main) => {
      const depth = shownDepth(main);
      return !depth ? 0 : depth.kind === 'unknown' ? depth.deepestFt : depth.ft;
    }),
  );
  const depthSpanFt = Math.max(10, deepestFt + 1.5);
  const depthStepFt = [2, 4, 5, 10, 20].find((step) => Math.ceil(depthSpanFt / step) <= 6) ?? 50;
  const depthFt = Math.ceil(depthSpanFt / depthStepFt) * depthStepFt;
  // Each line is numbered from this lot out, on the drawing and in the table under it, so two of
  // one kind are told apart and no label has to sit beside a line it might be read against.
  const numbers = lineNumbers(report);
  // Drawn once per layout; ids carry the layout's name, since both copies sit in the page.
  const drawingSvg = (SECTION: SectionLayout, id: string) => {
    const plotWidth = SECTION.width - SECTION.left - SECTION.right;
    const plotHeight = SECTION.height - SECTION.top - SECTION.bottom;
    const x = (ft: number) => SECTION.left + (ft / reachFt) * plotWidth;
    const y = (ft: number) => SECTION.top + (Math.min(ft, depthFt) / depthFt) * plotHeight;
    const ftOf = (m: number) => m / FEET_TO_METERS;

    // No 0 ft label: the surface line and the lot sit there.
    const depthTicks = Array.from(
      { length: depthFt / depthStepFt },
      (_, index) => (index + 1) * depthStepFt,
    )
      .map(
        (ft) =>
          `<line class="grid" x1="${SECTION.left}" x2="${SECTION.width - SECTION.right}" y1="${y(ft)}" y2="${y(ft)}"/><text class="tick" x="${SECTION.left - 8}" y="${y(ft) + 4}" text-anchor="end">${ft} ft</text>`,
      )
      .join('');
    // Ordinate dimensions along the bottom, all from the lot line at 0: a tick and the distance in
    // feet at each curb and under each line, so each position is read off one scale.
    const baseY = SECTION.height - SECTION.bottom;
    const ordinates = [
      { at: 0, curb: false },
      ...(curbFt !== null ? [{ at: curbFt, curb: true }] : []),
      ...(farCurbFt !== null ? [{ at: farCurbFt, curb: true }] : []),
      ...mains.map((main) => ({ at: ftOf(main.distanceM), curb: false })),
    ].map((ordinate) => ({ ...ordinate, text: `${Math.round(ordinate.at)}` }));
    // Each distance is written once: a line that rounds to the same foot as a curb, or as another
    // line, keeps its tick but not a second copy of the number. Curbs come first, so theirs stays.
    const written = ordinates.filter(
      (ordinate, index) => ordinates.findIndex((other) => other.text === ordinate.text) === index,
    );
    const ordinateRows = labelRows(
      written.map((ordinate) => ({ x: x(ordinate.at), width: ordinate.text.length * 7 + 2 })),
      3,
    );
    const distanceTicks = ordinates
      .map((ordinate) => {
        const at = x(ordinate.at);
        const index = written.indexOf(ordinate);
        if (index === -1)
          return `<line class="ordinate" x1="${at}" x2="${at}" y1="${baseY}" y2="${baseY + 5}"/>`;
        const row = ordinateRows[index]!;
        const textY = baseY + 16 + row * 13;
        return `<line class="ordinate${ordinate.curb ? ' ordinate-curb' : ''}" x1="${at}" x2="${at}" y1="${baseY}" y2="${textY - 10}"/><text class="tick${ordinate.curb ? ' tick-curb' : ''}" x="${at}" y="${textY}" text-anchor="middle">${ordinate.text}</text>`;
      })
      .join('');
    const distanceAxis = `<line class="baseline" x1="${SECTION.left}" x2="${SECTION.width - SECTION.right}" y1="${baseY}" y2="${baseY}"/><text class="axis-name" x="${(SECTION.left + SECTION.width - SECTION.right) / 2}" y="${SECTION.height - 8}" text-anchor="middle">Feet from the lot line${curbFt !== null ? ' (curbs in bold)' : ''}</text>`;

    // Lot, sidewalk and street each get their own band above the surface line, told apart by fill
    // and pattern as well as their names, and never in a utility color.
    const bandTop = SECTION.top - ZONE_BAND_PX;
    const plotEnd = SECTION.width - SECTION.right;
    const curbX = curb !== null ? x(ftOf(curb)) : null;
    const farCurbX = farCurbFt !== null ? x(farCurbFt) : null;
    const farLotX = farLotFt !== null ? x(farLotFt) : null;
    const zoneLabel = (text: string, at: number, anchor: 'start' | 'middle') =>
      `<text class="place" x="${at}" y="${bandTop - 6}" text-anchor="${anchor}">${text}</text>`;
    const sidewalkWidth = 'Sidewalk'.length * LABEL_CHAR_PX;
    // A narrow sidewalk's name starts at the lot line and pushes the street's name along after it.
    const sidewalkFits = curbX !== null && curbX - SECTION.left >= sidewalkWidth + 8;
    const streetName = report.across?.street ?? 'Street';
    // The longest of the names that fits between two edges, or none.
    const fitted = (names: string[], from: number, to: number) => {
      const name = names.find((text) => text.length * LABEL_CHAR_PX + 8 <= to - from);
      return name ? zoneLabel(name, (from + to) / 2, 'middle') : '';
    };
    const zones =
      curbX !== null && farCurbX !== null && farLotX !== null
        ? `<rect class="zone-sidewalk" x="${SECTION.left}" y="${bandTop}" width="${curbX - SECTION.left}" height="${ZONE_BAND_PX}"/>
           <rect class="zone-street" x="${curbX}" y="${bandTop}" width="${farCurbX - curbX}" height="${ZONE_BAND_PX}"/>
           <rect class="zone-sidewalk" x="${farCurbX}" y="${bandTop}" width="${farLotX - farCurbX}" height="${ZONE_BAND_PX}"/>
           <rect class="zone-lot" x="${farLotX}" y="${bandTop}" width="${plotEnd - farLotX}" height="${ZONE_BAND_PX}"/>
           <rect x="${farLotX}" y="${bandTop}" width="${plotEnd - farLotX}" height="${ZONE_BAND_PX}" fill="url(#lot-hatch-${id})"/>
           <line class="curb" x1="${curbX}" x2="${curbX}" y1="${bandTop - 2}" y2="${SECTION.top}"/>
           <line class="curb" x1="${farCurbX}" x2="${farCurbX}" y1="${bandTop - 2}" y2="${SECTION.top}"/>
           ${sidewalkFits ? zoneLabel('Sidewalk', (SECTION.left + curbX) / 2, 'middle') : zoneLabel('Sidewalk', SECTION.left + 4, 'start')}
           ${fitted([`${streetName}, ${Math.round(farCurbFt! - curbFt!)} ft curb to curb`, `${Math.round(farCurbFt! - curbFt!)} ft curb to curb`, streetName], curbX, farCurbX)}
           ${fitted(['Sidewalk, width assumed', 'Sidewalk'], farCurbX, farLotX)}`
        : curbX !== null
          ? `<rect class="zone-sidewalk" x="${SECTION.left}" y="${bandTop}" width="${curbX - SECTION.left}" height="${ZONE_BAND_PX}"/>
           <rect class="zone-street" x="${curbX}" y="${bandTop}" width="${plotEnd - curbX}" height="${ZONE_BAND_PX}"/>
           <line class="curb" x1="${curbX}" x2="${curbX}" y1="${bandTop - 2}" y2="${SECTION.top}"/>
           ${sidewalkFits ? zoneLabel('Sidewalk', (SECTION.left + curbX) / 2, 'middle') : zoneLabel('Sidewalk', SECTION.left + 4, 'start')}
           ${zoneLabel('Street', sidewalkFits ? curbX + 6 : Math.max(curbX + 6, SECTION.left + 16 + sidewalkWidth), 'start')}`
          : `<rect class="zone-sidewalk" x="${SECTION.left}" y="${bandTop}" width="${plotEnd - SECTION.left}" height="${ZONE_BAND_PX}"/>
           ${zoneLabel('Sidewalk and street', SECTION.left + 4, 'start')}`;
    const surface = `
      <defs>
        <pattern id="lot-hatch-${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line class="hatch" x1="0" y1="0" x2="0" y2="6"/>
        </pattern>
        <marker id="depth-arrow-${id}" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path class="depth-arrow" d="M0 0 8 4 0 8Z"/>
        </marker>
      </defs>
      <rect class="zone-lot" x="0" y="${bandTop}" width="${SECTION.left}" height="${ZONE_BAND_PX}"/>
      <rect x="0" y="${bandTop}" width="${SECTION.left}" height="${ZONE_BAND_PX}" fill="url(#lot-hatch-${id})"/>
      ${zoneLabel('Lot', SECTION.left / 2, 'middle')}
      ${zones}
      <line class="surface" x1="0" x2="${plotEnd}" y1="${SECTION.top}" y2="${SECTION.top}"/>
      <line class="lot-line" x1="${SECTION.left}" x2="${SECTION.left}" y1="${bandTop - 2}" y2="${SECTION.height - SECTION.bottom}"/>`;

    // Each curb's face is carried down to the scale, so its distance is read off it like a line's.
    // The lot's own service lines are left out: drawn here they read as measuring lines.
    const face = (at: number | null) =>
      at !== null
        ? `<line class="curb-face" x1="${at}" x2="${at}" y1="${SECTION.top}" y2="${SECTION.height - SECTION.bottom}"/>`
        : '';
    // Cities map curbs but not lot lines, so the far lot line is only assumed: drawn lighter.
    const curbFace = `${face(curbX)}${face(farCurbX)}${farLotX !== null ? `<line class="lot-line lot-line-assumed" x1="${farLotX}" x2="${farLotX}" y1="${bandTop - 2}" y2="${SECTION.height - SECTION.bottom}"/>` : ''}`;

    const badge = (main: MainOutFront, cx: number, cy: number) =>
      `<circle class="pipe" cx="${cx}" cy="${cy}" r="9"/><text class="pipe-number" x="${cx}" y="${cy + 4}" text-anchor="middle">${numbers.get(main)}</text>`;
    // Each circle's depth is written beside it, short, so it stays next to the circle it belongs
    // to: a depth the owner measured, marked about, or else the shallowest its standard allows,
    // marked min. A band with no published depth says so right under its number, in two short
    // lines that can't drift off to a neighbor.
    const drawn = mains.filter((main) => shownDepth(main));
    const known = drawn.filter((main) => shownDepth(main)!.kind !== 'unknown');
    const depthY = (main: MainOutFront) => y((shownDepth(main) as { ft: number }).ft);
    const depthLabel = (main: MainOutFront) => {
      const depth = shownDepth(main) as { kind: 'measured' | 'min'; ft: number };
      return depth.kind === 'measured'
        ? `about ${shortFeet(depth.ft)}`
        : `${shortFeet(depth.ft)} min`;
    };
    // Lines with no published depth a few feet apart share one callout: their numbers sit side by
    // side under the bands, each joined to its own band by a short leader, over one label.
    const unknowns = drawn
      .filter((main) => shownDepth(main)!.kind === 'unknown')
      .sort((a, b) => a.distanceM - b.distanceM);
    const bandBottom = (main: MainOutFront) =>
      y((shownDepth(main) as { deepestFt: number }).deepestFt);
    const clusters: MainOutFront[][] = [];
    for (const main of unknowns) {
      const last = clusters.at(-1);
      const lastX = last ? x(ftOf(last.at(-1)!.distanceM)) : -Infinity;
      if (last && x(ftOf(main.distanceM)) - lastX < UNKNOWN_LABEL_PX) last.push(main);
      else clusters.push([main]);
    }
    const callouts = clusters.map((cluster) => {
      const xs = cluster.map((main) => x(ftOf(main.distanceM)));
      const span = (cluster.length - 1) * CALLOUT_GAP_PX;
      const middle = Math.min(
        Math.max((Math.min(...xs) + Math.max(...xs)) / 2, SECTION.left + span / 2 + 12),
        SECTION.width - SECTION.right - span / 2 - 12,
      );
      const numberY = Math.max(...cluster.map(bandBottom)) + 16;
      return {
        cluster,
        middle,
        numberY,
        numberX: cluster.map((_, index) => middle - span / 2 + index * CALLOUT_GAP_PX),
      };
    });
    const unknownBoxes = callouts.map(({ middle, numberY, cluster }) => {
      const half = Math.max(UNKNOWN_LABEL_PX, cluster.length * CALLOUT_GAP_PX) / 2;
      return { x0: middle - half, x1: middle + half, y0: numberY - 10, y1: numberY + 36 };
    });
    const depthPlaces = placeDotLabels(
      known.map((main) => ({
        x: x(ftOf(main.distanceM)),
        y: depthY(main),
        width: depthLabel(main).length * DEPTH_CHAR_PX,
      })),
      // Curb faces and lot lines count as lines to keep clear of, twice over: a label across a
      // curb reads as saying the line is on the other side of it.
      [
        ...drawn.map((main) => ({ x: x(ftOf(main.distanceM)), y0: SECTION.top, y1: baseY })),
        ...[SECTION.left, curbX, farCurbX, farLotX].flatMap((at) =>
          at !== null ? Array(2).fill({ x: at, y0: SECTION.top, y1: baseY }) : [],
        ),
      ],
      { x0: SECTION.left + 4, x1: SECTION.width - 2, y0: SECTION.top + 4, y1: baseY },
      unknownBoxes,
    );
    const pipes = drawn
      .map((main) => {
        const depth = shownDepth(main)!;
        const cx = x(ftOf(main.distanceM));
        // A mark on the street over each line; a dashed depth dimension down to it, ending in an
        // arrow; and a faint extension line on down to the distance scale.
        const mark = `<line class="street-mark" x1="${cx}" x2="${cx}" y1="${SECTION.top - 5}" y2="${SECTION.top + 5}"/>`;
        if (depth.kind === 'unknown') {
          // Unpublished depth: no pipe, only the ground it could be in, numbered under it.
          const bottom = y(depth.deepestFt);
          return `<g style="--accent:${mainColor(main)}">
            <rect class="depth-zone" x="${cx - 5}" y="${SECTION.top}" width="10" height="${bottom - SECTION.top}" rx="2"/>
            <line class="extension" x1="${cx}" x2="${cx}" y1="${bottom}" y2="${baseY}"/>
            ${mark}
          </g>`;
        }
        const cy = y(depth.ft);
        const place = depthPlaces[known.indexOf(main)]!;
        const label = `<text class="depth-label" x="${place.x}" y="${place.y}" text-anchor="${place.anchor}">${depthLabel(main)}</text>`;
        return `<g style="--accent:${mainColor(main)}">
          <line class="drop" x1="${cx}" x2="${cx}" y1="${SECTION.top + 5}" y2="${cy - 10}" marker-end="url(#depth-arrow-${id})"/>
          <line class="extension" x1="${cx}" x2="${cx}" y1="${cy + 9}" y2="${baseY}"/>
          ${mark}${badge(main, cx, cy)}${label}
        </g>`;
      })
      .join('');
    const calloutMarks = callouts
      .map(
        ({ cluster, middle, numberY, numberX }) =>
          cluster
            .map((main, index) => {
              const cx = x(ftOf(main.distanceM));
              return `<g style="--accent:${mainColor(main)}"><line class="leader" x1="${cx}" x2="${numberX[index]}" y1="${bandBottom(main)}" y2="${numberY - 9}"/>${badge(main, numberX[index]!, numberY)}</g>`;
            })
            .join('') +
          `<text class="depth-label depth-unknown" x="${middle}" y="${numberY + 22}" text-anchor="middle">depth<tspan x="${middle}" dy="11">unknown</tspan></text>`,
      )
      .join('');
    // Faint and behind everything, so it can't be cropped off or missed, and never covers a line.
    const plotMiddleX = (SECTION.left + SECTION.width - SECTION.right) / 2;
    const plotMiddleY = (SECTION.top + baseY) / 2;
    const watermark = `<text class="estimate-watermark" x="${plotMiddleX}" y="${plotMiddleY}" text-anchor="middle" dominant-baseline="middle" font-size="${Math.round(SECTION.width / 11)}" transform="rotate(-14 ${plotMiddleX} ${plotMiddleY})">ESTIMATE ONLY</text>`;
    return `<svg class="section-${id}" viewBox="0 0 ${SECTION.width} ${SECTION.height}" role="img" aria-labelledby="section-title-${id}">
        <title id="section-title-${id}">Cut through the street in front of the lot, showing each utility line by distance from the lot line and expected depth</title>
        ${watermark}${depthTicks}${distanceTicks}${distanceAxis}${surface}${curbFace}${pipes}${calloutMarks}
      </svg>`;
  };
  // The warning comes first, so it's read before the drawing it qualifies.
  return `
    ${drawingWarning(region)}
    <figure class="report-figure">
      ${figureTitle(report.across)}
      ${drawingSvg(WIDE_SECTION, 'wide')}${drawingSvg(NARROW_SECTION, 'narrow')}
      <figcaption>Each numbered circle is a line, at the depth its owner measured (marked about) or the shallowest depth its owner's standard allows (marked min). The numbers match the table below, which gives the full depth range. A shaded band marks a line with no published depth. Read distances off the scale along the bottom, in feet from the lot line.${farCurbFt !== null ? " The far sidewalk's width is assumed: cities don't map lot lines." : ''}</figcaption>
    </figure>`;
};

// "City of San Diego Public Utilities'" rather than "Utilities's".
const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`);

const mapOf = (main: SurveyedMain) =>
  isStormDrain(main)
    ? 'storm drains'
    : isRecycled(main)
      ? 'recycled water mains'
      : main.utility === 'sewer'
        ? 'sewers'
        : main.utility === 'electric'
          ? 'underground lines'
          : 'mains';

const placedBy = (main: MainOutFront) =>
  main.surveyed
    ? `${possessive(SOURCES[main.surveyed.source].publisher)} map of its ${mapOf(main.surveyed)}`
    : main.subdivision
      ? SUBDIVISION_RULE_SHORT
      : main.assumed
        ? 'Inferred, no permit on this block'
        : main.gasService
          ? 'Building permits naming gas service, standard offset'
          : main.digSpots
            ? `Permit location notes (${plural(main.digSpots, 'excavation')})`
            : main.alongCurb
              ? 'Inside the nearer curb'
              : 'Standard offset';

const notOnRecordParagraph = (report: LotReport, region: Region) => {
  const note = notOnRecordNote(
    report.mains.map((main) => main.utility),
    region,
  );
  return note ? `<p class="report-note">${escapeHtml(note)}</p>` : '';
};

/**
 * The drawing's table: one row per numbered line, in the drawing's order, with where it runs and
 * how deep, then where its position and history come from.
 */
export const mainsTable = (report: LotReport) => {
  const numbers = lineNumbers(report);
  const curbKnown = curbsFt(report).curbFt !== null;
  const rows = [...report.mains].sort((a, b) => numbers.get(a)! - numbers.get(b)!);
  const name = (main: MainOutFront) =>
    `<td class="report-nowrap"><span class="report-line-cell">${numberMark(main, numbers)}<span>${mainLabel(main)}</span></span></td>`;
  // Only owners that map their lines publish a size, so the column shows only where one does.
  const sized = rows.some((main) => main.surveyed?.diameterIn);
  // Where each line runs comes first, beside the drawing; where its position and history come
  // from is a second table, so neither is squeezed into narrow columns.
  const where = `<table class="report-table">
    <thead><tr><th>Utility</th>${sized ? '<th>Size</th>' : ''}${curbKnown ? '<th>Under</th>' : ''}<th>From lot line, approx.</th>${curbKnown ? '<th>From nearer curb, approx.</th>' : ''}<th>Expected depth</th></tr></thead>
    <tbody>${rows
      .map((main) => {
        const standard = depthStandards()[main.utility];
        const place = placeOf(report, main);
        return `<tr>${name(main)}
          ${sized ? `<td class="report-nowrap">${main.surveyed?.diameterIn ? `${main.surveyed.diameterIn} in` : 'Not published'}</td>` : ''}
          ${place ? `<td>${place.under}</td>` : ''}
          <td class="report-nowrap">${Math.round(main.distanceM / FEET_TO_METERS)} ft</td>
          ${place ? `<td class="report-nowrap">${place.fromCurb}</td>` : ''}
          <td>${main.surveyed?.depthFt ? `About ${formatFeet(main.surveyed.depthFt)} down, measured` : standard ? (standard.basis === 'unknown' ? 'Not published' : describeDepth(standard)) : ''}</td>
        </tr>`;
      })
      .join('')}</tbody>
  </table>`;
  const records = `<table class="report-table">
    <caption>Where each line's records come from</caption>
    <thead><tr><th>Utility</th><th>Positioned from</th><th>Permits on this block</th><th>Main permittees</th></tr></thead>
    <tbody>${rows
      .map((main) => {
        const owners = [...new Set(main.permittees.map(ownerName))].slice(0, 2).join(', ');
        return `<tr>${name(main)}
          <td>${placedBy(main)}</td>
          <td>${main.surveyed ? 'Not tracked separately' : main.assumed ? 'None on record' : main.digs}${main.firstYear ? ` (${main.firstYear === main.lastYear ? main.firstYear : `${main.firstYear} to ${main.lastYear}`})` : ''}</td>
          <td>${escapeHtml(main.surveyed ? SOURCES[main.surveyed.source].publisher : owners || 'Not recorded')}</td>
        </tr>`;
      })
      .join('')}</tbody>
  </table>`;
  return where + records;
};

const workRow = (record: PermitRecord) =>
  `<tr><td>${escapeHtml(permitDateText(record))}</td><td>${swatch(UTILITY_STYLES[record.utility].color)}${escapeHtml(record.purpose ?? titleCase(record.type))}</td><td>${escapeHtml(ownerName(record.permittee))}</td></tr>`;

const workSection = (report: LotReport) => {
  if (!report.recent.length && !report.live.length) return '';
  const live = report.live.length
    ? `<p class="report-live">Open now: ${report.live
        .map(
          (r) =>
            `${escapeHtml(ownerName(r.permittee))}, ${UTILITY_STYLES[r.utility].label.toLowerCase()} work permitted until ${escapeHtml(r.workEnd ?? 'an unlisted date')}`,
        )
        .join('; ')}.</p>`
    : '';
  return `
    <section class="report-section">
      <h2>Recent excavation permits</h2>
      ${live}
      <table class="report-table">
        <thead><tr><th>Date</th><th>Work</th><th>By</th></tr></thead>
        <tbody>${report.recent.map(workRow).join('')}</tbody>
      </table>
      ${
        report.digSpots.length
          ? `<p class="report-note">${plural(report.digSpots.length, 'permit location note')} place an excavation within 130 ft of the lot line. Most recent: “${escapeHtml(report.digSpots[0]!.note)}” (${escapeHtml(report.digSpots[0]!.issued ?? 'undated')}).</p>`
          : ''
      }
    </section>`;
};

const streetWorkRow = (record: WorkRecord) =>
  `<tr><td>${escapeHtml(permitDateText(record))}</td><td>${escapeHtml(WORK_LABELS[record.work])}</td><td>${escapeHtml(record.purpose ?? titleCase(record.type))}</td><td>${escapeHtml(shownHolder(record.permittee))}</td></tr>`;

/**
 * Borings, tree pits, poles, curbs and paving on the lot's street: they cut it too, but place no
 * line, so they're listed apart from the excavation permits above. New York only.
 */
const streetWorkSection = (work: LotStreetWork | undefined) => {
  if (!work?.recent.length && !work?.open.length) return '';
  // One holder's crew often holds a permit per block for the same job: said once.
  const jobs = new Map<string, WorkRecord>();
  for (const record of work.open)
    jobs.set(`${shownHolder(record.permittee)}|${record.work}|${record.workEnd}`, record);
  const open = jobs.size
    ? `<p class="report-live">Open now: ${[...jobs.values()]
        .map(
          (record) =>
            `${escapeHtml(shownHolder(record.permittee))}, ${escapeHtml(WORK_LABELS[record.work].toLowerCase())} permitted until ${escapeHtml(record.workEnd ?? 'an unlisted date')}`,
        )
        .join('; ')}.</p>`
    : '';
  return `
    <section class="report-section">
      <h2>Other street work</h2>
      <p class="report-note">Street openings on this lot's street that aren't utility work. They cut the street or sidewalk but are not evidence of a line, so none is drawn from them.</p>
      ${open}
      ${
        work.recent.length
          ? `<table class="report-table">
        <thead><tr><th>Date</th><th>Kind</th><th>Work</th><th>By</th></tr></thead>
        <tbody>${work.recent.map(streetWorkRow).join('')}</tbody>
      </table>`
          : ''
      }
    </section>`;
};

const FIXTURE_LABELS: Record<string, string> = {
  hydrant: 'Nearest fire hydrant',
  'catch-basin': 'Nearest catch basin',
  manhole: 'Nearest mapped manhole',
};

const nearbySection = (report: LotReport) =>
  report.fixtures.length
    ? `<section class="report-section">
        <h2>Nearby fixtures</h2>
        ${facts(report.fixtures.map((f) => [FIXTURE_LABELS[f.kind] ?? f.title, `${feet(f.distanceM)} from the lot line`]))}
      </section>`
    : '';

const nycSources = () =>
  `water service material from ${sourceLink(SOURCES.serviceLines.name, SOURCES.serviceLines.url)}, NYC DEP. Connection permits from ${permitSources()}, NYC DEP. Street opening permits from ${sourceLink(SOURCES.permitsCurrent.name, SOURCES.permitsCurrent.url)} and ${sourceLink(SOURCES.permitsHistoric.name, SOURCES.permitsHistoric.url)}, NYC DOT. Curb valve rule from ${sourceLink("DEP's curb valve FAQ", CURB_VALVE_FAQ)}.`;

const dcSources = () =>
  `${isPaused('dcServiceLines') ? '' : `water service material from ${sourceLink(SOURCES.dcServiceLines.name, SOURCES.dcServiceLines.url)}, DC Water. `}${isPaused('dcMains') ? '' : `Large water mains from ${sourceLink(SOURCES.dcMains.name, SOURCES.dcMains.url)}, DC Water. `}Lots from ${sourceLink(SOURCES.dcLots.name, SOURCES.dcLots.url)}. Excavation permits from ${sourceLink(SOURCES.dcPermits.name, SOURCES.dcPermits.url)}, DDOT. Blocks, curbs, hydrants and street assets from DC GIS (OCTO), CC BY 4.0.`;

const sfSources = () =>
  `excavation permits from ${sourceLink(SOURCES.sfPermits.name, SOURCES.sfPermits.url)}, SF Public Works. Streets, curbs and buildings from DataSF, PDDL.${isPaused('sfSewerMains') ? '' : ` Sewers, side sewers and sewer structures from ${sourceLink(SOURCES.sfSewerMains.name, SOURCES.sfSewerMains.url)}, ${sourceLink(SOURCES.sfSideSewers.name, SOURCES.sfSideSewers.url)} and ${sourceLink(SOURCES.sfSewerNodes.name, SOURCES.sfSewerNodes.url)}, SF Public Works.`}`;

const laSources = () =>
  `excavation permits from ${sourceLink(SOURCES.laPermitsArchived.name, SOURCES.laPermitsArchived.url)}, LA Bureau of Engineering, with the utility read from the contact's email domain. Sewers, house connections and storm drains from ${sourceLink(SOURCES.laSewers.name, SOURCES.laSewers.url)}, ${sourceLink(SOURCES.laSideSewers.name, SOURCES.laSideSewers.url)} and ${sourceLink(SOURCES.laStormDrains.name, SOURCES.laStormDrains.url)}, LA Sanitation. Sidewalks from StreetsLA's ${sourceLink(SOURCES.laSidewalks.name, SOURCES.laSidewalks.url)}. Streets, buildings and street assets from the City of Los Angeles GeoHub.`;

/** Each line drawn by the subdivision rule, with the rule and its sources in full. */
const ruleNotes = (report: LotReport) =>
  report.mains
    .flatMap((main) =>
      main.subdivision
        ? [
            `<p class="report-note">${escapeHtml(UTILITY_STYLES[main.utility].label)}: ${escapeHtml(subdivisionRuleNote(main.subdivision, main.utility))}</p>`,
          ]
        : [],
    )
    .join('');

const sdSources = () =>
  `right of way permits from ${sourceLink('Approvals for development projects', SOURCES.sdPermits.url)}, City of San Diego Development Services, with the utility read from the company named. Sewers, water mains and recycled water mains from ${sourceLink(SOURCES.sdSewers.name, SOURCES.sdSewers.url)}, ${sourceLink(SOURCES.sdWaterMains.name, SOURCES.sdWaterMains.url)} and ${sourceLink(SOURCES.sdRecycledMains.name, SOURCES.sdRecycledMains.url)}, City of San Diego Public Utilities, and storm drains from ${sourceLink(SOURCES.sdStormDrains.name, SOURCES.sdStormDrains.url)}, City of San Diego Stormwater, as published by SanGIS.${isPaused('sdServiceLines') ? '' : ` Water service material from the city's ${sourceLink(SOURCES.sdServiceLines.name, SOURCES.sdServiceLines.url)}.`} Streets, lots and buildings derived from SanGIS data. Lines drawn by rule on streets of newer subdivisions follow ${sourceLink(SDGE_RULE_15.name, SDGE_RULE_15.url)}, ${sourceLink(SDMC_144_0240.name, SDMC_144_0240.url)} and ${sourceLink(SD_JOINT_TRENCH_DRAWINGS.name, SD_JOINT_TRENCH_DRAWINGS.url)}.`;

const seaSources = () =>
  `Street Use utility permits from ${sourceLink(SOURCES.seaPermits.name, SOURCES.seaPermits.url)}, SDOT, with the utility read from the company that held each permit. Sewers, side sewers, water mains and water services from ${sourceLink(SOURCES.seaSewers.name, SOURCES.seaSewers.url)}, ${sourceLink(SOURCES.seaSideSewers.name, SOURCES.seaSideSewers.url)}, ${sourceLink(SOURCES.seaWaterMains.name, SOURCES.seaWaterMains.url)} and ${sourceLink(SOURCES.seaServiceLines.name, SOURCES.seaServiceLines.url)}, Seattle Public Utilities. Underground electric lines and structures from ${sourceLink(SOURCES.seaElectricLines.name, SOURCES.seaElectricLines.url)} and ${sourceLink(SOURCES.seaElectricStructures.name, SOURCES.seaElectricStructures.url)}, Seattle City Light, generalized for public use. Streets, buildings and street assets from the City of Seattle's open data.`;

const denSources = () =>
  `street occupancy permits from ${sourceLink(SOURCES.denPermits.name, SOURCES.denPermits.url)}, Denver Department of Transportation and Infrastructure, with the utility read from the purpose and the company named. Sanitary sewers and storm drains from ${sourceLink(SOURCES.denSewers.name, SOURCES.denSewers.url)} and ${sourceLink(SOURCES.denStormDrains.name, SOURCES.denStormDrains.url)}, Denver Wastewater Management.${isPaused('denServiceLines') ? '' : ` Water service category from Denver Water's ${sourceLink(SOURCES.denServiceLines.name, SOURCES.denServiceLines.url)}.`} Streets, buildings and street assets from the City and County of Denver's open data, CC BY 3.0.`;

const chiSources = () =>
  `public way opening permits from ${sourceLink(SOURCES.chiPermits.name, SOURCES.chiPermits.url)}, Chicago Department of Transportation, with the utility read from the company named and words in the permit's description. Chicago publishes no map of its water mains, sewers or street assets, so every line here comes from permits. Streets and buildings from the City of Chicago data portal.`;

const dalSources = () =>
  `right of way permits from ${sourceLink(SOURCES.dalPermits.name, SOURCES.dalPermits.url)}, City of Dallas Transportation and Public Works, with the utility from the city's own list and the owner from the company named. Dallas publishes no map of its water mains, sewers, storm drains or street assets, so every line here comes from permits. Water service material from Dallas Water Utilities' ${sourceLink(SOURCES.dalServiceLines.name, SOURCES.dalServiceLines.url)}. Streets from ${sourceLink(SOURCES.dalStreets.name, SOURCES.dalStreets.url)}, Dallas Open Data; buildings from FEMA's ${sourceLink(SOURCES.dalBuildings.name, SOURCES.dalBuildings.url)}, CC BY 4.0.`;

const sjSources = () =>
  `utility permits from ${sourceLink(SOURCES.sjPermits.name, SOURCES.sjPermits.url)}, City of San Jose Public Works, with the utility read from the permit number's letter and the permit's description. Sanitary sewers and storm drains from ${sourceLink(SOURCES.sjSewers.name, SOURCES.sjSewers.url)} and ${sourceLink(SOURCES.sjStormDrains.name, SOURCES.sjStormDrains.url)}, City of San Jose open data, Creative Commons Attribution. San Jose Water and Great Oaks Water publish no map of their mains, so water, gas, electric and telecom lines here come from permits. Streets and street assets from the city's open data; buildings from the ${sourceLink(SOURCES.sjBuildings.name, SOURCES.sjBuildings.url)}, County of Santa Clara.`;

const miaSources = () =>
  `Public Works permits from ${sourceLink(SOURCES.miaPermits.name, SOURCES.miaPermits.url)}, City of Miami Department of Resilience and Public Works, with the utility from the company the permit names and the kinds of work it lists; since September 2026 the city publishes only where a permit is, so newer permits are shown as street work. Storm drains from Miami-Dade County's ${sourceLink(SOURCES.miaStormDrains.name, SOURCES.miaStormDrains.url)} and inlets and manholes from the city's ${sourceLink(SOURCES.miaInlets.name, SOURCES.miaInlets.url)}. Miami-Dade Water and Sewer publishes no map of its mains, so water, sewer, gas, electric and telecom lines here come from permits. Water service material from WASD's ${sourceLink(SOURCES.miaServiceLines.name, SOURCES.miaServiceLines.url)}. Streets, buildings, street lights and signals from Miami-Dade County, provided as is.`;

export const lotReportHtml = (
  report: LotReport,
  heading: ReportHeading,
  streetWork?: LotStreetWork,
) => {
  const lot = lotName(report.bbl, heading.region);
  const city = heading.region.id;
  return `
    <div class="report-bar">
      <button class="pill" data-action="close-report">Back to the map</button>
      <button class="pill" data-action="save-image">Save image</button>
      <button class="pill pill-ink" data-action="print-report">Print or save as PDF</button>
    </div>
    <article class="report-page">
      <div class="report-watermark" aria-hidden="true"><span class="mark"></span><span>Subsola</span></div>
      <header class="report-head">
        <p class="report-kicker">Utility records for</p>
        <h1>${escapeHtml(heading.address)}</h1>
        <p class="report-meta">${escapeHtml([heading.neighborhood, lot].filter(Boolean).join('. '))}. Public records as of ${escapeHtml(heading.readOn)}.</p>
      </header>
      ${warningCallout(
        `Built from public records. This is not a utility locate. <a href="${heading.region.markout.url}" target="_blank" rel="noopener">Call 811</a> at least ${escapeHtml(heading.region.markout.notice)} before you dig.`,
        'report-notice',
      )}

      <section class="report-section">
        <h2>Service lines to this lot</h2>
        ${
          city === 'dc'
            ? `<div class="report-lines">${pausedWaterBlock('dcServiceLines') ?? dcWaterBlock(report)}${dcSewerBlock()}</div>`
            : city === 'sf'
              ? `<div class="report-lines">${sfWaterBlock()}${sfSewerBlock(report)}</div>`
              : city === 'la'
                ? `<div class="report-lines">${laWaterBlock()}${laSewerBlock(report)}</div>`
                : city === 'sd'
                  ? `<div class="report-lines">${pausedWaterBlock('sdServiceLines') ?? sdWaterBlock(report)}${sdSewerBlock()}</div>`
                  : city === 'sea'
                    ? `<div class="report-lines">${seaWaterBlock(report)}${seaSewerBlock(report)}</div>`
                    : city === 'den'
                      ? `<div class="report-lines">${pausedWaterBlock('denServiceLines') ?? denWaterBlock(report)}${denSewerBlock()}</div>`
                      : city === 'chi'
                        ? `<div class="report-lines">${chiWaterBlock()}${chiSewerBlock()}</div>`
                        : city === 'dal'
                          ? `<div class="report-lines">${dalWaterBlock(report)}${dalSewerBlock()}</div>`
                          : city === 'sj'
                            ? `<div class="report-lines">${sjWaterBlock()}${sjSewerBlock()}</div>`
                            : city === 'mia'
                              ? `<div class="report-lines">${miaWaterBlock(report)}${miaSewerBlock()}</div>`
                              : `<div class="report-lines">${waterBlock(report)}${sewerBlock(report)}</div>${connectionTable(report)}`
        }
      </section>

      <section class="report-section">
        <h2>Utilities in the adjacent street</h2>
        ${lotLineNote(report.lotLine) ? `<p class="report-note">${escapeHtml(lotLineNote(report.lotLine)!)}</p>` : ''}
        ${
          report.mains.length
            ? `${sectionDrawing(report, heading.region)}${mainsTable(report)}${streetQr(heading.link)}${report.mains.some((main) => main.alongCurb) ? `<p class="report-note">${escapeHtml(ALONG_CURB_NOTE)}</p>` : ''}${ruleNotes(report)}${notOnRecordParagraph(report, heading.region)}`
            : '<p>No utility excavation permits on record within 80 ft of this lot line. This does not mean the street is empty: a line that has not been excavated since records begin will not appear here.</p>'
        }
      </section>

      ${workSection(report)}
      ${streetWorkSection(streetWork)}
      ${nearbySection(report)}

      <section class="report-section">
        <h2>Limitations</h2>
        <ul class="report-list">
          <li>The exact position and size of each line. Utilities do not publish either.</li>
          <li>The actual depth of any line. Depths are based on installation standards; older lines may be shallower.</li>
          <li>Gas and electric service lines to the building. ${escapeHtml(heading.region.privateOwners)} do not publish them.</li>
          <li>Work performed without a street permit, or before the city's published permit records begin.</li>
        </ul>
      </section>

      <section class="report-section report-811">
        <h2>${WARNING_ICON}Before you dig</h2>
        <p>${escapeHtml(heading.region.markout.law)} requires a free locate request to ${escapeHtml(heading.region.markout.center)} at least ${escapeHtml(heading.region.markout.notice)} before any excavation, including on private property. Utilities then mark their lines on the ground. Private lines beyond the meter, such as yard lighting or irrigation, are the property owner's responsibility to locate.</p>
        <a class="call-811" href="${heading.region.markout.url}" target="_blank" rel="noopener">Request a free locate (${escapeHtml(heading.region.markout.center)})</a>
        <p class="report-print-only">Dial 811 or request a locate at ${escapeHtml(new URL(heading.region.markout.url).host.replace(/^www\./, ''))}.</p>
      </section>

      <footer class="report-sources">
        <p>Sources: ${city === 'dc' ? dcSources() : city === 'sf' ? sfSources() : city === 'la' ? laSources() : city === 'sd' ? sdSources() : city === 'sea' ? seaSources() : city === 'den' ? denSources() : city === 'chi' ? chiSources() : city === 'dal' ? dalSources() : city === 'sj' ? sjSources() : city === 'mia' ? miaSources() : nycSources()} Prepared by Subsola from public data only. This is not a utility locate. Call 811 before you dig.</p>
        <p>${linkCredit(CITY_CREDITS[city], escapeHtml)} ${linkCredit(OSM_CREDIT, escapeHtml)} ${escapeHtml(NOT_ENDORSED)} <a href="/credits#credits-${city}">All data credits</a></p>
        <p class="report-print-only">Live map of this street: <a href="${escapeHtml(heading.link)}">${escapeHtml(heading.link)}</a></p>
      </footer>
    </article>`;
};
