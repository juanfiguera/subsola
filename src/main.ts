import './style.css';
import { z } from 'zod';

// Zod otherwise tries new Function once to check for it, which the page's security policy
// blocks and reports.
z.config({ jitless: true });
import { isNetworkFailure, reloadOnStaleChunks, startErrorReporting } from './errors';
import { markStage, watchForCrashes } from './crashes';
import { markUrlWritten, watchForReloads } from './reloads';
import {
  depthBasis,
  lineKindOf,
  searchSource,
  startAnalytics,
  track as trackEvent,
  type AnalyticsProperties,
  type SearchSource,
} from './analytics';
import { recordsFreshness } from './ui/freshness';
import { DIAL_DRAG_PX, dialAngle, dialTurn, showCompass } from './ui/compass';
import {
  type DragMode,
  HINT_MS,
  hintDue,
  markHintSeen,
  readDragMode,
  saveDragMode,
} from './ui/dragMode';
import type { Feature, Geometry } from 'geojson';
import type { GeocodedAddress } from './sources/geocode';
import { blockLocator, fetchStreets, type StreetSegment } from './sources/streets';
import type { PermitGroupProperties } from './sources/permits';
import {
  fetchCatchBasins,
  fetchHydrants,
  fetchLinkNyc,
  fetchStreetGeometry,
  type AssetFeature,
  type AssetKind,
  type Bbox,
} from './sources/assets';
import { CONFIDENCE_LABELS, SOURCES, type Confidence, type SourceKey } from './sources/catalog';
import { fetchSignalRows, signalsFromRows } from './sources/signals';
import type { Spot } from './sources/elevations';
import { fetchOutfalls } from './sources/outfalls';
import { CORNER_TURN } from './scene/exploded';
import { gridBearing } from './scene/orientation';
import { summarize, type UtilitySummary } from './brief';
import { depthStandards, describeDepth, formatFeet, useDepthStandards } from './depth';
import { assessDig } from './dig';
import { activeWork, isOpenOn, todayIn, type ActiveWork } from './work';
import { WORK_LABELS, type WorkGroupProperties, type WorkRecord } from './sources/work';
import { shownHolder } from './sources/holders';
import { lotStreetWork } from './streetWork';
import { RECYCLED_WATER, UTILITY_KINDS, UTILITY_STYLES, type UtilityKind } from './utilities';
import {
  createFrame,
  linesOf,
  distance2,
  midpoint,
  pointsOf,
  type LocalFrame,
  type Vec2,
} from './scene/local';
import { buildAssets, emptyScene, piecesOf, type SceneData } from './scene/build';
import {
  addGround,
  emptyGround,
  streetLabels,
  type GroundGeometry,
  type GroundStore,
} from './scene/ground';
import { LANE_RULES } from './scene/laneRule';
import { linkAssets } from './scene/assetLinks';
import { networkOf } from './scene/assetStyle';
import { CONTEXT_RADIUS_M, lotReportAt, placeStreetSteps } from './street';
import { groupKey, lotKey, mainKey, mergeAssets, spotKey, streetKey } from './sources/merge';
import { CELL_REACH_M, cellAt, cellsAround, mergeBy, type Cell } from './tiles';
import {
  builtCellsAround,
  gridCellBounds,
  gridCellOf,
  gridCellsAround,
  type GridCell,
} from './grid';
import {
  fetchCell,
  fetchCellIfBuilt,
  fetchCellIndex,
  type CellData,
  type CellIndex,
} from './sources/cells';
import { builtFromReads, outcomeOf } from './addressCells';
import { createOrderedMerge } from './orderedMerge';
import {
  fetchCellDetail,
  pendingDetail,
  withDetail,
  withoutDetail,
  type DetailRef,
} from './sources/cellDetail';
import { createDataFetch } from './sources/dataFallback';
import type { Continuation, Junction } from './scene/continuations';
import { createCityMap } from './city/cityMap';
import { mapZoomFor, sceneZoomFor } from './city/zoom';
import { createSheet } from './ui/sheet';
import { mountThemeToggle } from './ui/themeToggle';
import { mapCredit, siteLinks } from './ui/siteLinks';
import { fetchServiceLots, type ServiceLot } from './sources/services';
import { isRecycled, type SurveyedMain } from './sources/mains';
import {
  fetchConnectionPermits,
  houseSewerStatus,
  splitBbl,
  type ConnectionPermit,
} from './sources/connections';
import type {
  CameraPose,
  createScene,
  Ground,
  Preset,
  ProbeView,
  SceneHandlers,
  WorkZone,
} from './scene/scene';
import {
  assetCard,
  homeCard,
  houseSewerSummary,
  serviceCard,
  digSpotCard,
  probeCard,
  cityCard,
  continuationCard,
  junctionCard,
  mainCard,
  mainCallout,
  plural,
  probePromptCard,
  runCard,
  backButton,
  utilityCard,
  workCard,
  type LiveWork,
} from './ui/cards';
import type { SourceStatus } from './ui/sources';
import type { YearRange } from './ui/history';
import { escapeHtml, ownerName, prettyAddress } from './ui/dom';
import { serviceBasis, serviceLabel, waterServicesRow } from './serviceText';
import { layersPanel, type LayerKey, type LayerRow } from './ui/layers';
import { explainerHtml } from './ui/explainer';
import { coverageCard, type CoverageMiss } from './ui/coverage';
import { mountLeadForm, pdfBox, streetPictureUrl } from './ui/leadForms';
import { createLeadSender } from './leads';
import { aboutCard, aboutSources } from './ui/about';
import { keyDismissed, phoneKeyHtml, rememberKeyDismissed } from './ui/phoneKey';
import { hiddenLayers, readLayerChoices, saveLayerChoices, withChoice } from './ui/layerPrefs';
import { distanceMeters, feetFromMeters } from './geo';
import { parseGlbMeshes } from './scene/glb';
import {
  CHI,
  DAL,
  SJ,
  MIA,
  DEN,
  LA,
  NYC,
  REGIONS,
  SD,
  SEA,
  SF,
  geocodeAnywhere,
  geocodeIn,
  regionAt,
  type Region,
} from './regions';
import {
  suggestAddresses,
  suggestClosest,
  suggestInstant,
  type CitySuggestion,
} from './sources/suggest';
import { sampleStreets } from './sources/sampleStreets';
import { createAddressIndex } from './sources/addressIndex';
import { cornerAddress, searchCorners, type FoundCorner } from './sources/cornerSearch';
import { looksLikeCorner } from './sources/corners';
import { attachSuggestions } from './ui/searchBox';
import { browserStorage, createRecentSearches } from './ui/recentSearches';
import { latencyBucket, missShape, sampledSession } from './ui/searchStats';
import { framePicture, pictureBlob } from './ui/snapshot';
import { FOLLOW_STEP_M, pictureTitle } from './ui/inView';
import { addressTooFar, locate, locationAllowed, OPENING_WAIT_MS } from './ui/myLocation';
import { explodedNoticeHtml, explodedNoticeShown } from './ui/explodedNotice';
import { fetchConEdStructures } from './sources/conEd';
import type { MeshData } from './scene/meshes';
import { canDrawWebGL2, gpuName, isInAppBrowser } from './device';
import { gpuClass } from './scene/frameSample';
import {
  findPicked,
  readSharedView,
  refFamily,
  sharedViewSearch,
  type SharedCamera,
  type SharedPick,
  type SharedView,
} from './share';

startErrorReporting({
  dsn: import.meta.env.VITE_SENTRY_DSN as string | undefined,
  release: import.meta.env.VITE_SENTRY_RELEASE as string | undefined,
});
reloadOnStaleChunks();
// PostHog's library is about 115 KB compressed, so it waits for the first street to be built
// rather than share the network and main thread with it. Events before then are queued.
let firstStreetBuilt: () => void = () => undefined;
const firstStreet = new Promise<void>((resolve) => (firstStreetBuilt = resolve));
startAnalytics(
  import.meta.env.VITE_POSTHOG_KEY as string | undefined,
  { page: 'map' },
  { after: firstStreet },
);

const byId = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id} in index.html`);
  return element as T;
};

const crash = watchForCrashes();
if (crash) trackEvent('load_crashed', { seconds: crash.seconds, stage: crash.stage });
const quickReload = watchForReloads();
if (quickReload)
  trackEvent('load_repeated', {
    seconds_open: quickReload.secondsOpen,
    navigation: quickReload.navigation,
    url_write_before_close_ms: quickReload.urlWriteBeforeCloseMs,
  });
// The Google app and other in-app browsers on iPhone take a rewritten URL as a navigation and
// open the page again about 3 s in (load_repeated, src/reloads.ts). There the address bar keeps
// the URL the page opened with, and links are built when someone asks for one.
const writesUrl = !isInAppBrowser(navigator.userAgent);

// Without WebGL 2 the card still answers for the address; the map's place explains why it's
// empty (index.html). Counted here rather than left to Sentry, where crawlers without a GPU
// would bury real errors.
const canDraw = canDrawWebGL2();
if (!canDraw) {
  document.body.classList.add('no-3d');
  trackEvent('map_unavailable');
}

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
// subsola.com's hosted forms (the block PDF, the waitlist; docs/biz-api.md) show only in a build
// that sets VITE_BIZ. Cleared for the rest of the visit if the service answers that it isn't there.
let bizOn = ['1', 'true'].includes(String(import.meta.env.VITE_BIZ ?? '').toLowerCase());
const bizOff = () => {
  bizOn = false;
  renderNoMapAction();
};
// Through a wrapper: fetch called off `window` throws "Illegal invocation" in some browsers.
const sendLead = createLeadSender((input, init) => fetch(input, init));

const DEFAULT_ADDRESS = '1 Times Square, New York, NY 10036';
// About 500 ft: the block plus both intersections.
const SEARCH_RADIUS_M = 150;
const STRETCH_STEPS = [1, 2, 4, 6, 8, 10];
const CURRENT_YEAR = new Date().getFullYear();

const ui = {
  form: byId<HTMLFormElement>('search'),
  input: byId<HTMLInputElement>('search-input'),
  card: byId('card'),
  layers: byId('layers'),
  groundPhoto: byId<HTMLButtonElement>('ground-photo'),
  stretch: byId<HTMLButtonElement>('stretch'),
  stretchValue: byId('stretch-value'),
  compass: byId<HTMLButtonElement>('compass'),
  tooltip: byId('tooltip'),
  report: byId('report'),
  city: byId('city'),
  streetLoading: byId('street-loading'),
  call811: byId<HTMLAnchorElement>('call-811'),
  locate: byId<HTMLButtonElement>('locate'),
  explodedNotice: byId<HTMLParagraphElement>('exploded-notice'),
  sheet: byId('sheet'),
  sheetHandle: byId<HTMLButtonElement>('sheet-handle'),
  layersToggle: byId<HTMLButtonElement>('layers-toggle'),
  layersFold: byId<HTMLButtonElement>('layers-fold'),
  cardFold: byId<HTMLButtonElement>('card-fold'),
  scene: byId('scene'),
  help: byId<HTMLButtonElement>('help'),
  explainer: byId('explainer'),
  phoneKey: byId('phone-key'),
};

mountThemeToggle(byId('theme-toggle'));
const siteLinksCorner = byId('site-links');
siteLinksCorner.innerHTML = siteLinks('corner') + mapCredit('corner');
siteLinksCorner.addEventListener('click', (event) => {
  const target = event.target as Element;
  const mcpLink = target.closest<HTMLElement>('[data-mcp-link]');
  if (mcpLink) return trackEvent('mcp_link_clicked', { city: state.region.id, from: 'site links' });
  if (target.closest('[data-action="about"]')) open({ kind: 'about' });
});

// Phones, upright or on their side: the layout in style.css switches at the same sizes.
const phone = window.matchMedia('(max-width: 900px), (max-height: 520px)');
const sheet = createSheet(ui.sheet, ui.sheetHandle, ui.card, phone);

const setLayersOpen = (open: boolean) => {
  if (open) document.body.dataset.layers = 'open';
  else delete document.body.dataset.layers;
  ui.layersToggle.setAttribute('aria-expanded', String(open));
};
ui.layersToggle.addEventListener('click', () =>
  setLayersOpen(document.body.dataset.layers !== 'open'),
);
// Touching the map puts the layer list away, the way a menu closes.
ui.scene.addEventListener('pointerdown', () => setLayersOpen(false));

/* Panel folds (wide screens): the layer list and the card each fold to a pill in their corner. */

type Fold = 'layers' | 'card';
// Which panels are folded, so a reader who wants the map clear keeps it that way.
const FOLD_STORAGE = 'subsola:folded';
const FOLD_LABELS: Record<Fold, { show: string; hide: string }> = {
  layers: { show: 'Show layers', hide: 'Hide layers' },
  card: { show: 'Show details', hide: 'Hide details' },
};

const folded = new Set<Fold>(
  (() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(FOLD_STORAGE) ?? '[]');
      return Array.isArray(saved)
        ? saved.filter((panel): panel is Fold => panel === 'layers' || panel === 'card')
        : [];
    } catch {
      return [];
    }
  })(),
);

const showFold = (panel: Fold) => {
  const fold = folded.has(panel);
  document.body.classList.toggle(`${panel}-folded`, fold);
  const button = panel === 'layers' ? ui.layersFold : ui.cardFold;
  const label = FOLD_LABELS[panel][fold ? 'show' : 'hide'];
  button.setAttribute('aria-expanded', String(!fold));
  button.setAttribute('aria-label', label);
  button.title = label;
};

const setFolded = (panel: Fold, fold: boolean) => {
  if (folded.has(panel) === fold) return;
  if (fold) folded.add(panel);
  else folded.delete(panel);
  showFold(panel);
  try {
    localStorage.setItem(FOLD_STORAGE, JSON.stringify([...folded]));
  } catch (error) {
    console.warn('[subsola] could not remember the folded panels', error);
  }
  // The exploded stack fits the open space between the panels, which just changed.
  if (sceneLoaded && arrivalPreset === 'exploded' && !inCity()) scene.goTo('exploded');
};

showFold('layers');
showFold('card');
ui.layersFold.addEventListener('click', () => setFolded('layers', !folded.has('layers')));
ui.cardFold.addEventListener('click', () => setFolded('card', !folded.has('card')));

type CardView =
  | { kind: 'home' }
  | { kind: 'utility'; utility: UtilityKind }
  | { kind: 'ref'; ref: string }
  | { kind: 'about' }
  | { kind: 'feedback' }
  | { kind: 'probe' }
  | { kind: 'city' };

interface Inspectable {
  card: () => string;
  callout: { title: string; detail: string };
  confidence: Confidence;
  center: Vec2;
  utility: UtilityKind | null;
}

interface AppState {
  address: GeocodedAddress | null;
  /** What the card and report are about: the searched address, then the one nearest the view. */
  place: GeocodedAddress | null;
  frame: LocalFrame | null;
  permitGroups: Feature<Geometry, PermitGroupProperties>[];
  /** NYC's non-utility street openings by block (work.ts): borings, tree pits, poles. */
  workGroups: Feature<Geometry, WorkGroupProperties>[];
  /** Street work permitted today, by index into `workGroups`, the soonest-ending first. */
  openWork: { groupIndex: number; record: WorkRecord }[];
  assets: AssetFeature[];
  /** Street spot elevations from the citywide build, for which way sewers drain. */
  spots: Spot[];
  serviceLots: ServiceLot[];
  /** Water mains on their surveyed routes, where the utility publishes them (DC only). */
  mains: SurveyedMain[];
  /** DEP water and sewer connection permits, by BBL. */
  connectionPermits: Map<string, ConnectionPermit[]>;
  streets: StreetSegment[];
  summaries: UtilitySummary[];
  scene: SceneData;
  statuses: Map<SourceKey, SourceStatus>;
  inspectables: Map<string, Inspectable>;
  view: CardView;
  permitsLoaded: boolean;
  permitsFailed: boolean;
  /** Every corner a corner search named equally well, this one included; the card offers the
   * others. */
  cornerChoices: FoundCorner[];
  /** When the citywide build these records came from was made; null for a live load. */
  recordsBuiltAt: string | null;
  ground: Ground;
  stretch: number;
  hidden: Set<LayerKey>;
  /** Permits whose work window includes today. */
  active: ActiveWork[];
  workZones: WorkZone[];
  /** Waiting for a tap on the map to place the dig check. */
  probing: boolean;
  probe: Vec2 | null;
  digDepthFt: number;
  /** Aerial tiles for the area; images fill in as they arrive. */
  photo: PhotoTile[] | null;
  /** Curbs, roadbed, sidewalks and buildings as loaded, so cells loaded later merge in. */
  /** The ground built so far, cell by cell; see scene/ground.ts. */
  groundBuilt: GroundStore;
  /** Comparing digs from this year on; kept from street to street, like the layer switches. */
  since: number | null;
  /** The city the loaded street is in, which decides geocoder, photo, depth rules and wording. */
  region: Region;
}

/** Layer switches this browser flipped away from the defaults; see layerPrefs.ts. */
let layerChoices = readLayerChoices();

const state: AppState = {
  address: null,
  place: null,
  frame: null,
  permitGroups: [],
  workGroups: [],
  openWork: [],
  assets: [],
  spots: [],
  serviceLots: [],
  mains: [],
  connectionPermits: new Map(),
  streets: [],
  summaries: [],
  scene: emptyScene(),
  statuses: new Map(),
  inspectables: new Map(),
  view: { kind: 'home' },
  permitsLoaded: false,
  permitsFailed: false,
  cornerChoices: [],
  recordsBuiltAt: null,
  ground: 'plan',
  stretch: 6,
  hidden: hiddenLayers(layerChoices),
  active: [],
  workZones: [],
  probing: false,
  probe: null,
  digDepthFt: 3,
  photo: null,
  groundBuilt: emptyGround(),
  since: null,
  region: NYC,
};

/** The card a shared link asked for, until the records it's about have loaded. */
let pendingPick: SharedPick | null = null;
/** A link's `report=1`, waiting for the street's permits before the lot report opens. */
let pendingReport = false;
/** False between a new address and its first camera move, when the camera is still the old street's. */
let cameraPlaced = false;
// Declared before the scene, whose camera callback writes the link from its first frame.
let urlTimer: ReturnType<typeof setTimeout> | undefined;

/** Whether the street on screen is the one the map opens on, before any search of the visitor's. */
let onStart = false;
const START_PLACEHOLDER = 'Address or corner';
// Where the box beside the name and tagline is too narrow for the whole prompt.
const narrowPhone = window.matchMedia('(max-width: 480px)');

const GUIDE_KEY = 'subsola:guide-seen';
// Storage can be blocked (private windows, strict settings); then the guide shows each visit.
let guideSeen = (() => {
  try {
    return localStorage.getItem(GUIDE_KEY) === '1';
  } catch {
    return false;
  }
})();

const dismissGuide = ({ focus = true } = {}) => {
  guideSeen = true;
  try {
    localStorage.setItem(GUIDE_KEY, '1');
  } catch (error) {
    console.warn('[subsola] could not remember the guide was read', error);
  }
  renderCard();
  // The pressed button is gone; keep keyboard focus in the card rather than dropping to the page.
  if (focus) ui.card.querySelector<HTMLElement>('button')?.focus();
};

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* The explainer: what the colors, lines, labels and pins mean (ui/explainer.ts). */

let explainerOpener: HTMLElement | null = null;

function openExplainer(from: 'button' | 'card' | 'phone key' | 'keyboard') {
  ui.explainer.innerHTML = explainerHtml({
    region: state.region,
    utilities: presentUtilities(),
    recycled: state.mains.some(isRecycled),
    stretch: state.stretch,
  });
  explainerOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  ui.explainer.hidden = false;
  ui.help.setAttribute('aria-expanded', 'true');
  ui.explainer.focus();
  trackEvent('explainer_opened', { city: state.region.id, from });
  // Whoever has read it doesn't need the first-visit note any more.
  if (!guideSeen) dismissGuide({ focus: false });
}

function closeExplainer() {
  if (ui.explainer.hidden) return;
  ui.explainer.hidden = true;
  ui.help.setAttribute('aria-expanded', 'false');
  (explainerOpener?.isConnected ? explainerOpener : ui.help).focus();
  explainerOpener = null;
}

ui.help.addEventListener('click', () =>
  ui.explainer.hidden ? openExplainer('button') : closeExplainer(),
);
ui.explainer.addEventListener('click', (event) => {
  if ((event.target as Element).closest('[data-action="close-explainer"]')) closeExplainer();
});
// Tab stays inside while it's open, the way a dialog keeps focus.
ui.explainer.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  const stops = Array.from(ui.explainer.querySelectorAll<HTMLElement>('button, a[href]'));
  const [first, last] = [stops[0], stops.at(-1)];
  if (!first || !last) return;
  if (
    event.shiftKey &&
    (document.activeElement === first || document.activeElement === ui.explainer)
  ) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
document.addEventListener('pointerdown', (event) => {
  const target = event.target as Node;
  if (!ui.explainer.hidden && !ui.explainer.contains(target) && !ui.help.contains(target))
    closeExplainer();
});

type Scene = ReturnType<typeof createScene>;

// Long enough to take in the dive onto the street and the first labels.
const FRAME_SAMPLE_MS = 8000;
let gpuKind: string | undefined;

/** How drawing went on this device just after a street loaded (scene/frameSample.ts). */
const sampleFrames = async (city: string) => {
  const sample = await scene.sampleFrames(FRAME_SAMPLE_MS);
  if (!sample?.draws) return;
  gpuKind ??= gpuClass(gpuName());
  trackEvent('frames_sampled', {
    city,
    draws: sample.draws,
    draw_ms_median: sample.drawMsMedian,
    draw_ms_p90: sample.drawMsP90,
    stall_pct: sample.stallPct,
    gpu: gpuKind,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    phone: phone.matches,
  });
};

// deck.gl and the scene are over half the app's code. They download while the address is looked
// up and the first cells arrive, rather than before any of that starts; until then the card
// shows and the controls that move the camera wait.
let scene!: Scene;
let sceneLoaded = false;
const sceneReady: Promise<Scene> = import('./scene/scene').then(({ createScene }) => {
  scene = createScene(byId<HTMLDivElement>('scene'), sceneHandlers);
  sceneLoaded = true;
  if (dragMode !== 'pan') scene.setDragMode(dragMode);
  return scene;
});

/** A control's action on the 3D scene, ignored until the scene has loaded. */
const withScene = (act: (scene: Scene) => void) => () => {
  if (sceneLoaded) act(scene);
};

const sceneHandlers: SceneHandlers = {
  onSelect: (ref) => (ref && state.inspectables.has(ref) ? open({ kind: 'ref', ref }) : undefined),
  onHover: (ref, x, y) => {
    const item = ref ? state.inspectables.get(ref) : undefined;
    ui.tooltip.hidden = !item;
    if (!item) return;
    const color = item.utility ? UTILITY_STYLES[item.utility].color : 'var(--feature)';
    ui.tooltip.innerHTML = `<strong style="--accent:${color}">${escapeHtml(item.callout.title)}</strong>${
      item.callout.detail ? `<span>${escapeHtml(item.callout.detail)}</span>` : ''
    }<em class="confidence confidence-${item.confidence}">${CONFIDENCE_LABELS[item.confidence].label}</em>`;
    ui.tooltip.style.left = `${x + 16}px`;
    ui.tooltip.style.top = `${y - 34}px`;
  },
  onCamera: ({ north, east, below }) => {
    scheduleExtend();
    scheduleUrl();
    showCompass(ui.compass, { north, east });
    if (document.body.dataset.side === (below ? 'below' : 'above')) return;
    document.body.dataset.side = below ? 'below' : 'above';
  },
  obstacles: () =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '.topbar, .views, .layers, .card, .toolbar, .phone-key, .city-button, .share-button, .help-button, .toolbar > button',
      ),
      (element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { x0: left, y0: top, x1: right, y1: bottom };
      },
    ),
  onZoomOutPastLimit: () => void enterCity(),
  onProbe: (point) => {
    trackEvent('dig_checked', { city: state.region.id, depth_ft: state.digDepthFt });
    state.probing = false;
    state.probe = point;
    sheet.set('half');
    renderCard();
    renderScene();
    scene.lookAtDig(point);
  },
};

/** A Blender model from public/models, by the names of the meshes it must have. */
const fetchModel = async <Part extends string>(
  name: string,
  parts: Part[],
): Promise<Record<Part, MeshData>> => {
  const response = await fetch(`${import.meta.env.BASE_URL}models/${name}.glb`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const meshes = parseGlbMeshes(await response.arrayBuffer());
  const missing = parts.filter((part) => !meshes.has(part));
  if (missing.length) throw new Error(`${name}.glb has no ${missing.join(', ')} mesh`);
  return Object.fromEntries(parts.map((part) => [part, meshes.get(part)!])) as Record<
    Part,
    MeshData
  >;
};

// The models load beside the data without holding anything up. Until the hydrant arrives, or if
// it fails, the code-built one stands in; signals keep their pins.
Promise.all([fetchModel('hydrant', ['body', 'trim']), sceneReady])
  .then(([hydrant, loaded]) => loaded.setHydrant(hydrant))
  .catch((error: unknown) => console.error('[subsola] hydrant model failed', error));
Promise.all([fetchModel('signal', ['pole', 'heads', 'lenses']), sceneReady])
  .then(([signal, loaded]) => loaded.setSignal(signal))
  .catch((error: unknown) => console.error('[subsola] signal model failed', error));

/* Rendering */

const selectedRef = () => (state.view.kind === 'ref' ? state.view.ref : null);
const emphasizedUtility = () =>
  state.view.kind === 'utility'
    ? state.view.utility
    : state.view.kind === 'ref'
      ? (state.inspectables.get(state.view.ref)?.utility ?? null)
      : null;

const assessment = () =>
  state.probe ? assessDig(state.probe, state.digDepthFt, state.scene.runs) : null;

const probeView = (): ProbeView | null => {
  const result = assessment();
  if (!result || !state.probe) return null;
  return {
    position: state.probe,
    depthFt: result.depthFt,
    hits: result.hits.map((hit) => ({
      utility: hit.utility,
      depthFt: hit.standard.shallowestFt,
      reach: hit.reach,
    })),
  };
};

const renderScene = () => {
  // Everything drawn comes from state, so the first update after the scene loads catches up.
  if (!sceneLoaded) return;
  scene.update({
    data: state.scene,
    stretch: state.stretch,
    ground: state.ground,
    photo: (state.photo ?? []).flatMap((tile) =>
      tile.image ? [{ image: tile.image, bounds: tile.bounds }] : [],
    ),
    hidden: state.hidden,
    workZones: state.workZones,
    probe: probeView(),
    probing: state.probing,
    motion: !reduceMotion(),
    selectedRef: selectedRef(),
    emphasizedUtility: emphasizedUtility(),
    since: state.since,
    address:
      state.place && state.frame
        ? {
            label: firstLine(state.place.label),
            position: state.frame.toLocal(state.place.lngLat),
          }
        : null,
  });
};

const yearRange = (): YearRange => {
  const firsts = state.summaries.map((s) => s.firstYear).filter((y): y is number => y !== null);
  return { start: firsts.length ? Math.min(...firsts) : CURRENT_YEAR - 30, end: CURRENT_YEAR };
};

/** The blocks whose permits a card lists, so their detail is read before it's shown. */
const groupsListedBy = (view: CardView): { properties: { detailIn?: DetailRef } }[] => {
  if (view.kind === 'utility')
    return state.permitGroups.filter(
      (group) => group.properties.utility === view.utility && nearPlace(group.geometry),
    );
  if (view.kind !== 'ref') return [];
  const [, list, index] = view.ref.match(/^(permit|work)-(\d+)$/) ?? [];
  const group = (list === 'permit' ? state.permitGroups : state.workGroups)[Number(index)];
  return list && group ? [group] : [];
};

const renderCard = ({ missed = false } = {}) => {
  const view = state.view;
  void readDetail(groupsListedBy(view));
  const dig = assessment();
  if (view.kind === 'city')
    ui.card.innerHTML = cityCard(
      state.address ? firstLine(state.address.label) : null,
      cityMap.region(),
      REGIONS.filter((other) => other !== cityMap.region()),
      missed,
    );
  else if (view.kind === 'probe')
    ui.card.innerHTML = dig ? probeCard(dig, state.region) : probePromptCard();
  else if (view.kind === 'about') ui.card.innerHTML = aboutCard(state.statuses, state.region);
  else if (view.kind === 'feedback') {
    // Cards redraw as records arrive; a half-written note mustn't be wiped.
    if (ui.card.querySelector('#feedback-form')) return;
    void showFeedback();
  } else if (view.kind === 'ref')
    ui.card.innerHTML = state.inspectables.get(view.ref)?.card() ?? '';
  else if (view.kind === 'utility') {
    const summary = state.summaries.find((s) => s.utility === view.utility);
    ui.card.innerHTML = summary ? utilityCard(summary, yearRange(), state.since) : '';
  } else {
    const address = state.place;
    const [, hood] = address ? address.label.split(',').map((s) => s.trim()) : ['', ''];
    ui.card.innerHTML = homeCard({
      title: address ? firstLine(address.label) : 'Finding the street…',
      neighborhood: hood || address?.borough || 'New York City',
      otherCorners: otherCorners().map((corner) => cornerAddress(corner).label),
      summaries: state.summaries,
      loading: !state.permitsLoaded,
      failed: state.permitsFailed,
      hydrants:
        state.region === CHI || state.region === DAL || state.region === SJ || state.region === MIA
          ? null
          : state.assets.filter((a) => a.properties.kind === 'hydrant' && nearPlace(a.geometry))
              .length,
      catchBasins:
        state.region === CHI || state.region === DAL
          ? null
          : state.assets.filter((a) => a.properties.kind === 'catch-basin' && nearPlace(a.geometry))
              .length,
      active: [
        ...state.active
          .filter(({ groupIndex }) => nearPlace(state.permitGroups[groupIndex]!.geometry))
          .map(liveWork),
        ...state.openWork
          .filter(({ groupIndex }) => nearPlace(state.workGroups[groupIndex]!.geometry))
          .map(liveStreetWork),
      ],
      records: state.recordsBuiltAt ? recordsFreshness(state.recordsBuiltAt, new Date()) : null,
      // The tip says to tap a line, and none are drawn without the map.
      guide: !guideSeen && canDraw,
      start: onStart,
      startCity: onStart && state.region.id !== 'nyc' ? state.region.name : undefined,
      cityCount: REGIONS.length,
      pdfOffer: bizOn && state.region.id === 'nyc' && Boolean(address) && !onStart,
      beta: state.region.beta,
      region: state.region,
      since: state.since,
      currentYear: CURRENT_YEAR,
    });
  }
  ui.card.scrollTop = 0;
  const place = state.place?.label.split(',')[0];
  ui.cardFold.querySelector('.panel-fold-label')!.textContent = place
    ? prettyAddress(place)
    : 'Details';
  // The visual tests wait on this before taking their pictures.
  document.body.dataset.records = state.permitsLoaded ? 'loaded' : 'loading';
  renderLayers();
  if (!canDraw) renderNoMapPicture();
};

/* Without WebGL 2: a still of the block where the map would be (index.html, .no-3d-note). */

const noMapPicture = byId<HTMLImageElement>('no-3d-picture');
const noMapPdf = byId<HTMLButtonElement>('no-3d-pdf');
const FALLBACK_PICTURE = '/og.png';
noMapPicture.addEventListener('error', () => {
  if (!noMapPicture.src.endsWith(FALLBACK_PICTURE)) noMapPicture.src = FALLBACK_PICTURE;
});

function renderNoMapPicture() {
  const address = state.place;
  const wanted = address
    ? streetPictureUrl(address.lngLat, address.label.split(',')[0]!)
    : FALLBACK_PICTURE;
  renderNoMapAction();
  if (noMapPicture.dataset.wanted === wanted) return;
  noMapPicture.dataset.wanted = wanted;
  noMapPicture.src = wanted;
}

/** The note's button leads to the block PDF form, where there is one to offer. */
function renderNoMapAction() {
  noMapPdf.hidden = canDraw || !bizOn || state.region.id !== 'nyc' || !state.place;
}

if (!canDraw) {
  // In-app browsers are most of these visits (map_unavailable), and the way out is their menu.
  if (isInAppBrowser(navigator.userAgent)) {
    byId('no-3d-title').textContent = 'Open in your browser to see the map';
    byId('no-3d-hint').textContent =
      "This app's built-in browser can't draw the map. Tap the menu (••• or the share icon) and pick Open in browser.";
  }
  noMapPdf.addEventListener('click', () => void openReport({ toPdf: true, from: 'no map' }));
}

/** The feedback form, whose code loads the first time someone opens it. */
const showFeedback = async () => {
  const { feedbackCard, mountFeedback } = await import('./ui/feedback');
  // Another card may have opened while the form loaded, or a redraw already mounted it.
  if (state.view.kind !== 'feedback' || ui.card.querySelector('#feedback-form')) return;
  ui.card.innerHTML = feedbackCard(backButton);
  mountFeedback(
    ui.card,
    TURNSTILE_SITE_KEY,
    () => `${location.pathname}${sharedSearch()}`,
    () => trackEvent('feedback_sent', { city: state.region.id }),
  );
};

const ASSET_LAYERS: { kind: AssetKind; label: string }[] = [
  { kind: 'hydrant', label: 'Hydrants' },
  { kind: 'catch-basin', label: 'Catch basins' },
  { kind: 'manhole', label: 'Manholes' },
  { kind: 'linknyc', label: 'LinkNYC kiosks' },
  { kind: 'street-lamp', label: 'Street lamps' },
  { kind: 'traffic-signal', label: 'Traffic signals' },
  { kind: 'outfall', label: 'Outfalls' },
  { kind: 'electric-structure', label: 'Con Edison structures' },
];

const shortDate = (isoDate: string | undefined) =>
  isoDate
    ? new Date(`${isoDate}T12:00:00`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : 'soon';

const liveWork = ({ groupIndex, record }: ActiveWork): LiveWork => ({
  ref: `permit-${groupIndex}`,
  title: `${UTILITY_STYLES[record.utility].label} work, ${ownerName(record.permittee)}`,
  detail: `${prettyAddress(record.street.split(' between ')[0] ?? record.street)}, until ${shortDate(record.workEnd)}`,
});

const liveStreetWork = ({ groupIndex, record }: AppState['openWork'][number]): LiveWork => ({
  ref: `work-${groupIndex}`,
  title: `${WORK_LABELS[record.work]}, ${shownHolder(record.permittee)}`,
  detail: `${prettyAddress(record.street.split(' between ')[0] ?? record.street)}, until ${shortDate(record.workEnd)}`,
});

/** A utility with permits here, or a mapped main of its own (LA's sewers file no permits). */
const presentUtilities = (): UtilityKind[] => {
  const present = new Set([
    ...state.summaries
      .filter((s) => depthStandards()[s.utility] && s.permitCount)
      .map((s) => s.utility),
    ...state.mains.map((main) => main.utility),
  ]);
  return UTILITY_KINDS.filter((utility) => present.has(utility));
};

function renderLayers() {
  const underground: LayerRow[] = presentUtilities().map((utility) => ({
    key: utility,
    label: UTILITY_STYLES[utility].label,
    color: UTILITY_STYLES[utility].color,
  }));
  // The folded pill keeps the street's colors, so it still reads as the layer list.
  ui.layersFold.querySelector('.layers-fold-colors')!.innerHTML = underground
    .map((row) => `<span style="--accent:${row.color}"></span>`)
    .join('');
  const onStreet: LayerRow[] = ASSET_LAYERS.flatMap(({ kind, label }) => {
    const matching = state.assets.filter((a) => a.properties.kind === kind);
    if (!matching.length) return [];
    // Manholes carry whichever utility their cover says; the row rings only when they agree.
    const rings = new Set(matching.map((a) => networkOf(kind, a.properties.utility)));
    const ring = rings.size === 1 ? [...rings][0] : null;
    return [
      {
        key: kind,
        label:
          kind === 'electric-structure' && state.region.id === 'sea'
            ? 'City Light structures'
            : label,
        color: 'var(--feature)',
        feature: { ring: ring ? UTILITY_STYLES[ring].color : null },
        detail: String(matching.length),
      },
    ];
  });
  const waterServices = state.scene.services.filter((s) => s.utility === 'water');
  const lead = waterServices.filter((s) => s.lot.material === 'lead').length;
  if (waterServices.length && underground.some((row) => row.key === 'water')) {
    const { detail, note, title } = waterServicesRow(waterServices.length, lead);
    underground.push({
      key: 'services',
      label: 'Water services',
      color: UTILITY_STYLES.water.color,
      detail,
      ...(note ? { note } : {}),
      detailTitle: title,
    });
  }
  if (state.mains.some(isRecycled) && underground.some((row) => row.key === 'water'))
    underground.push({ key: 'recycled', label: RECYCLED_WATER.label, color: RECYCLED_WATER.color });
  const houseSewers = state.scene.services.filter((s) => s.utility === 'sewer');
  if (houseSewers.length && underground.some((row) => row.key === 'sewer')) {
    underground.push({
      key: 'house-sewers',
      label: 'House sewers',
      color: UTILITY_STYLES.sewer.color,
      detail: String(houseSewers.length),
    });
  }
  const anyFlow =
    waterServices.length || houseSewers.length || state.scene.pieces.some((piece) => piece.flow);
  if (anyFlow && !reduceMotion())
    underground.push({ key: 'flow', label: 'Flow direction', color: '#7c8796' });
  const digSpots: LayerRow[] = state.scene.digSpots.length
    ? [
        {
          key: 'dig-spots',
          label: 'Excavation locations',
          color: 'var(--ink)',
          detail: String(state.scene.digSpots.length),
        },
      ]
    : [];
  const activeCount = state.active.length + state.openWork.length;
  const work: LayerRow[] = activeCount
    ? [
        {
          key: 'work',
          label: 'Active work',
          color: 'var(--ink)',
          detail: String(activeCount),
        },
      ]
    : [];
  // Over the aerial photo the map draws no massing, so there is nothing for the switch to hide.
  // Not tied to the buildings loaded: the ground can land after the last time this list drew.
  const buildings: LayerRow[] =
    state.ground !== 'photo'
      ? [{ key: 'buildings', label: 'Buildings', color: 'var(--ink)', massing: true }]
      : [];
  ui.layers.innerHTML = layersPanel(
    underground,
    [...work, ...buildings, ...digSpots, ...onStreet],
    state.hidden,
    !state.permitsLoaded,
  );
  renderPhoneKey();
}

/* The phone's color key (ui/phoneKey.ts) */

let phoneKeyClosed = keyDismissed();
let phoneKeyShown = '';

function renderPhoneKey() {
  const show = phone.matches && !phoneKeyClosed && state.permitsLoaded;
  ui.phoneKey.hidden = !show;
  if (!show) return;
  const html = phoneKeyHtml(presentUtilities(), state.mains.some(isRecycled));
  // Cards redraw often as records arrive; the key only when what it lists has changed.
  if (phoneKeyShown === html) return;
  ui.phoneKey.innerHTML = html;
  phoneKeyShown = html;
}

phone.addEventListener('change', renderPhoneKey);
ui.phoneKey.addEventListener('click', (event) => {
  const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
  if (action === 'explainer') return openExplainer('phone key');
  if (action !== 'close-key') return;
  phoneKeyClosed = true;
  rememberKeyDismissed();
  ui.phoneKey.hidden = true;
  // The ? among the round buttons is where the full explainer lives from now on.
  ui.help.focus();
});

ui.layers.addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-layer]');
  if (!target) return;
  const key = target.dataset.layer as LayerKey;
  // A new set, so the scene can tell by identity that visibility changed.
  const hidden = new Set(state.hidden);
  if (hidden.has(key)) hidden.delete(key);
  else hidden.add(key);
  state.hidden = hidden;
  layerChoices = withChoice(layerChoices, key, !hidden.has(key));
  saveLayerChoices(layerChoices);
  trackEvent('layer_toggled', { layer: key, on: !hidden.has(key), city: state.region.id });
  renderLayers();
  ui.layers.querySelector<HTMLElement>(`[data-layer="${key}"]`)?.focus();
  renderScene();
});

function open(view: CardView, options: { focus: boolean } = { focus: true }) {
  // Whatever the user opens wins over a shared card still waiting for its records.
  pendingPick = null;
  const opening =
    view.kind !== state.view.kind ||
    (view.kind === 'ref' && state.view.kind === 'ref' && view.ref !== state.view.ref);
  if (view.kind !== 'home' && opening)
    trackEvent('card_opened', { ...cardProperties(view), city: state.region.id });
  state.view = view;
  // Something new for the card to show, like a picked pipe or a dig check, brings it back.
  if (view.kind !== 'home' && view.kind !== 'city') setFolded('card', false);
  if (view.kind !== 'probe') {
    state.probing = false;
    state.probe = null;
  }
  // On a phone: a picked feature or a dig result needs room; picking the spot needs the map.
  if (view.kind === 'probe') sheet.set(state.probe ? 'half' : 'peek');
  else if (view.kind !== 'home' && view.kind !== 'city') sheet.set('half');
  renderCard();
  renderScene();
  if (view.kind === 'ref' && options.focus) {
    const item = state.inspectables.get(view.ref);
    if (item) scene.focusOn(item.center);
  }
  writeUrl();
}

/**
 * What an opened card is about, for analytics. A line's card also says which utility and whether
 * the depth it gives was measured there or estimated, which is what most taps on the map are for.
 */
function cardProperties(view: CardView): AnalyticsProperties {
  if (view.kind !== 'ref') return { card: view.kind };
  const utility = state.inspectables.get(view.ref)?.utility ?? null;
  const line = lineKindOf(view.ref);
  if (!line) return { card: refFamily(view.ref), utility };
  const main = line === 'main' ? state.mains[Number(view.ref.slice('main-'.length))] : undefined;
  return {
    card: refFamily(view.ref),
    utility,
    line,
    depth: depthBasis(line, main?.depthFt ?? null),
  };
}

/* Shared links */

const pickOf = (view: CardView): SharedPick | null => {
  if (view.kind === 'about') return { kind: 'about' };
  if (view.kind === 'utility') return { kind: 'utility', utility: view.utility };
  if (view.kind !== 'ref' || !state.frame) return null;
  const item = state.inspectables.get(view.ref);
  if (!item) return null;
  const [lng, lat] = state.frame.toLngLat(item.center);
  return { kind: 'item', family: refFamily(view.ref), lngLat: [lng!, lat!] };
};

const cameraOf = (): SharedCamera | null => {
  if (!cameraPlaced || !state.frame) return null;
  const { target, zoom, tilt, bearing } = scene.pose();
  const [lng, lat] = state.frame.toLngLat(target);
  return { lngLat: [lng!, lat!], zoom, tilt, bearing };
};

/** The query that brings back what's on screen: the address, camera, open card and years. */
function sharedSearch() {
  if (!state.address || inCity()) return location.search;
  return sharedViewSearch({
    address: state.address.label,
    camera: cameraOf(),
    pick: pendingPick ?? pickOf(state.view),
    since: state.since,
    report: pendingReport,
  });
}

const sharedUrl = () => `${location.origin}${location.pathname}${sharedSearch()}`;

function writeUrl() {
  if (!writesUrl) return;
  const search = sharedSearch();
  if (search === location.search) return;
  history.replaceState(null, '', search);
  markUrlWritten();
}

// Safari stops honoring replaceState past about 100 calls in 30 seconds; camera moves fire per frame.
function scheduleUrl() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(writeUrl, 500);
}

/** Opens the shared card once its feature has loaded. True when it opened one. */
function openPendingPick(): boolean {
  const pick = pendingPick;
  if (!pick || !state.frame) return false;
  if (pick.kind === 'about') {
    open({ kind: 'about' });
    return true;
  }
  if (pick.kind === 'feedback') {
    open({ kind: 'feedback' });
    return true;
  }
  if (pick.kind === 'utility') {
    if (!state.summaries.some((summary) => summary.utility === pick.utility)) return false;
    open({ kind: 'utility', utility: pick.utility });
    return true;
  }
  const ref = findPicked(pick.family, state.frame.toLocal(pick.lngLat), state.inspectables);
  if (!ref) return false;
  // The link's camera already frames it.
  open({ kind: 'ref', ref }, { focus: false });
  return true;
}

/** Says how the copy went, in the card button's own label. */
type CopyFeedback = (text: string, ms: number) => void;

/** Where a card action's words are, beside its icon; the button itself if it has no icon. */
const labelOf = (button: HTMLElement) => button.querySelector<HTMLElement>('.cta-label') ?? button;

const inLabel =
  (button: HTMLElement): CopyFeedback =>
  (text, ms) => {
    const words = labelOf(button);
    const label = words.textContent;
    words.textContent = text;
    setTimeout(() => (words.textContent = label), ms);
  };

const copyLink = async (feedback: CopyFeedback, from: string) => {
  trackEvent('link_copied', {
    from,
    city: state.region.id,
    view:
      document.querySelector<HTMLElement>('[data-preset][aria-pressed="true"]')?.dataset.preset ??
      'moved',
    side: document.body.dataset.side ?? 'above',
    card: state.view.kind,
    method: phone.matches && 'share' in navigator ? 'share sheet' : 'clipboard',
  });
  clearTimeout(urlTimer);
  writeUrl();
  const url = sharedUrl();
  try {
    // Phones get their share sheet, which is how people send a link there.
    if (phone.matches && navigator.share) {
      await navigator.share({ title: document.title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    feedback('Link copied', 1800);
  } catch (error) {
    // Closing the share sheet rejects too; that one isn't a failure.
    if (error instanceof DOMException && error.name === 'AbortError') return;
    console.error('[subsola] copy link failed', error);
    feedback('Copy the link from the address bar', 3000);
  }
};

// A picture the share sheet refused because the tap's permission ran out while it was made;
// the next tap shares it as it was rather than making another.
let pendingImage: File | null = null;

/**
 * The 3D view as it is on screen, with the address strip (ui/snapshot.ts), into the phone's
 * share sheet or downloaded. Drawn in the browser, so nothing is sent anywhere.
 */
const saveImage = async (button: HTMLElement) => {
  const frame = state.frame;
  if (!state.address || !frame || !sceneLoaded || button.getAttribute('aria-busy') === 'true')
    return;
  const center = scene.center();
  const place = state.place;
  // Named for what is in the middle of the view now, not what was searched; see ui/inView.ts.
  const title = pictureTitle({
    center,
    place: place && {
      line: firstLine(place.label),
      point: frame.toLocal(place.lngLat),
      anchor: placeAnchor?.place === place ? placeAnchor.at : null,
    },
    streets: state.scene.labels,
    city: state.region.name,
  });
  const street = title.split(',')[0]!;
  // Kept from the first tap, so the button reads the same once it's done.
  const label = (button.dataset.label ??= labelOf(button).textContent ?? '');
  const share = phone.matches && typeof navigator.canShare === 'function';
  try {
    let file = pendingImage;
    pendingImage = null;
    if (!file) {
      button.setAttribute('aria-busy', 'true');
      const view = scene.snapshot();
      if (!view) throw new Error('No scene canvas');
      const css = getComputedStyle(document.documentElement);
      const token = (name: string) => css.getPropertyValue(name).trim();
      const picture = framePicture(
        view,
        {
          title,
          recordsAsOf: recordsAsOf(),
          notice: state.region.markout.notice,
          // The same test that puts the exploded view on screen after a resize.
          exploded: arrivalPreset === 'exploded' && !inCity(),
        },
        {
          ground: getComputedStyle(view.parentElement ?? view).backgroundColor,
          panel: token('--panel'),
          ink: token('--ink'),
          muted: token('--ink-2'),
          line: token('--line'),
        },
      );
      const name = `subsola-${street
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}.png`;
      file = new File([await pictureBlob(picture)], name, { type: 'image/png' });
    }
    if (share && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `What's under ${street}` });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'NotAllowedError') pendingImage = file;
        throw error;
      }
      trackEvent('image_saved', { city: state.region.id, how: 'share sheet' });
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      trackEvent('image_saved', { city: state.region.id, how: 'download' });
    }
    labelOf(button).textContent = label;
  } catch (error) {
    // Closing the share sheet rejects too; that one isn't a failure.
    if (error instanceof DOMException && error.name === 'AbortError') {
      labelOf(button).textContent = label;
    } else if (error instanceof DOMException && error.name === 'NotAllowedError') {
      labelOf(button).textContent = 'Image ready. Tap to share';
    } else {
      console.error('[subsola] save image failed', error);
      labelOf(button).textContent = "Couldn't make the image. Try again";
    }
  } finally {
    button.removeAttribute('aria-busy');
  }
};

const startProbing = () => {
  // The dig check drills to real depths, which the exploded view doesn't draw.
  if (arrivalPreset === 'exploded') goTo('angled');
  state.probing = true;
  state.probe = null;
  open({ kind: 'probe' });
};

const setDigDepth = (feet: number) => {
  state.digDepthFt = feet;
  renderCard();
  renderScene();
};

// The slider redraws the shaft while it moves and rebuilds the card only on release, so the
// slider keeps focus mid-drag.
ui.card.addEventListener('input', (event) => {
  const slider = event.target;
  if (!(slider instanceof HTMLInputElement) || slider.id !== 'dig-depth') return;
  state.digDepthFt = Number(slider.value);
  const output = slider.nextElementSibling;
  if (output) output.textContent = formatFeet(state.digDepthFt);
  renderScene();
});
ui.card.addEventListener('change', (event) => {
  if (event.target instanceof HTMLSelectElement && event.target.matches('[data-since]')) {
    state.since = event.target.value ? Number(event.target.value) : null;
    // The picker sits mid-card; jumping back to the top would lose the table it just changed.
    const scroll = ui.card.scrollTop;
    renderCard();
    ui.card.scrollTop = scroll;
    renderScene();
    writeUrl();
    ui.card.querySelector<HTMLSelectElement>('[data-since]')?.focus();
    return;
  }
  const slider = event.target;
  if (!(slider instanceof HTMLInputElement) || slider.id !== 'dig-depth') return;
  renderCard();
  ui.card.querySelector<HTMLInputElement>('#dig-depth')?.focus();
});

ui.card.addEventListener('click', (event) => {
  // A plain link that navigates away: counted here, and the browser follows it as usual.
  const mcpLink = (event.target as Element).closest<HTMLElement>('[data-mcp-link]');
  if (mcpLink)
    return trackEvent('mcp_link_clicked', {
      city: state.region.id,
      from: mcpLink.dataset.mcpLink ?? null,
    });
  const target = (event.target as Element).closest<HTMLElement>(
    '[data-action], [data-utility], [data-ref], [data-dig-depth]',
  );
  if (!target) return;
  if (target.dataset.digDepth) return setDigDepth(Number(target.dataset.digDepth));
  if (target.dataset.ref) return open({ kind: 'ref', ref: target.dataset.ref });
  if (target.dataset.action === 'probe') return startProbing();
  if (target.dataset.utility)
    return open({ kind: 'utility', utility: target.dataset.utility as UtilityKind });
  if (target.dataset.action === 'back') return open({ kind: 'home' });
  if (target.dataset.action === 'about') return open({ kind: 'about' });
  if (target.dataset.action === 'feedback') return open({ kind: 'feedback' });
  if (target.dataset.action === 'guide-done') return dismissGuide();
  if (target.dataset.action === 'share-street') return void copyLink(inLabel(target), 'card');
  if (target.dataset.action === 'look-up') {
    trackEvent('look_up_clicked');
    ui.input.focus();
    return;
  }
  if (target.dataset.action === 'explainer') return openExplainer('card');
  if (target.dataset.action === 'open-city') return void enterCity();
  if (target.dataset.action === 'save-image') return void saveImage(target);
  if (target.dataset.action === 'beta') {
    const reason = ui.card.querySelector<HTMLElement>('#beta-reason');
    if (!reason) return;
    reason.hidden = !reason.hidden;
    target.setAttribute('aria-expanded', String(!reason.hidden));
    return;
  }
  if (target.dataset.action === 'report') return void openReport();
  if (target.dataset.action === 'pdf') return void openReport({ toPdf: true, from: 'card' });
  if (target.dataset.action === 'street') return backToStreet();
  if (target.dataset.action === 'other-city') {
    const city = REGIONS.find((candidate) => candidate.id === target.dataset.region);
    if (city) trackEvent('city_switched', { from: cityMap.region().id, to: city.id });
    return city && cityMap.switchTo(city);
  }
  if (target.dataset.action === 'retry' && state.address) void loadAddress(state.address.label);
  if (target.dataset.action === 'other-corner') {
    const corner = otherCorners()[Number(target.dataset.index)];
    if (corner)
      void loadAddress({
        line: '',
        place: corner.place,
        query: cornerAddress(corner).label,
        region: corner.region,
        corner,
        cornerChoices: state.cornerChoices,
      });
    return;
  }
});

/* Lot report */

const renderReport = async () => {
  const address = state.place;
  if (!address) return;
  // Most visits never open a report, so its layout code loads when one is first asked for. The
  // report lists what the permits say, so it opens once their detail is in.
  const [{ lotReportHtml }] = await Promise.all([
    import('./ui/report'),
    readDetail(nearbyGroups()),
  ]);
  const [, hood] = address.label.split(',').map((part) => part.trim());
  // Outer rings of the loaded buildings, for an address set far back from its street.
  const localBuildings = state.groundBuilt.buildings.flatMap((building) =>
    building.polygon[0] ? [building.polygon[0]] : [],
  );
  const report = lotReportAt(
    state.frame!,
    address,
    { ...state, localBuildings, curbs: state.scene.curbs },
    state.scene,
    state.active,
  );
  ui.report.innerHTML = lotReportHtml(
    report,
    {
      address: firstLine(address.label),
      // DC files every address under one "borough", the city itself, which the label already names.
      neighborhood: [hood, address.borough]
        .filter(
          (part, index, parts) =>
            part && parts.findIndex((p) => p?.toLowerCase() === part.toLowerCase()) === index,
        )
        .join(', '),
      readOn: recordsFreshness(state.recordsBuiltAt ?? new Date().toISOString(), new Date())!.date,
      link: sharedUrl(),
      region: state.region,
    },
    lotStreetWork(address.lngLat, state.workGroups, todayIn(state.region.timeZone)),
  );
  renderPdfBox(address);
};

/** "Queens tax block 653", for a New York City lot the geocoder gave a BBL. */
const taxBlockName = (address: GeocodedAddress) => {
  if (!address.bbl || !/^\d{10}$/.test(address.bbl)) return null;
  return `${address.borough} tax block ${Number(splitBbl(address.bbl).block)}`;
};

/**
 * "Email me the block PDF" at the foot of a New York City report. The report redraws as records
 * arrive, so a box already there for the same address is moved into the new report rather than
 * redrawn, keeping what was typed and a sent confirmation.
 */
let pdfBoxKept: HTMLElement | null = null;
function renderPdfBox(address: GeocodedAddress) {
  if (!bizOn || state.region.id !== 'nyc') return;
  const article = ui.report.querySelector('article') ?? ui.report;
  if (pdfBoxKept?.dataset.place === address.label) {
    article.append(pdfBoxKept);
    return;
  }
  article.insertAdjacentHTML('beforeend', pdfBox(address.label, taxBlockName(address)));
  const box = article.querySelector<HTMLElement>('#pdf-box')!;
  pdfBoxKept = box;
  mountLeadForm(box, {
    siteKey: TURNSTILE_SITE_KEY,
    send: sendLead,
    context: () => ({
      place: address.label,
      city: 'nyc',
      page: `${location.pathname}${sharedSearch()}`,
    }),
    onSent: (lead) => trackEvent('pdf_requested', { role: lead.role, map_drawn: canDraw }),
    onUnavailable: bizOff,
  });
}

/** `from` says which button asked for the PDF, so the funnel shows which offer works. */
const openReport = async ({
  toPdf = false,
  from,
}: { toPdf?: boolean; from?: 'card' | 'no map' } = {}) => {
  trackEvent('report_opened', { city: state.region.id, ...(toPdf ? { to_pdf: from } : {}) });
  // The printed link should be this view, not one from half a second ago.
  clearTimeout(urlTimer);
  writeUrl();
  try {
    await renderReport();
  } catch (error) {
    console.error('[subsola] the lot report failed to load', error);
    return;
  }
  ui.report.hidden = false;
  ui.report.scrollTop = 0;
  ui.report.focus();
  const box = toPdf ? ui.report.querySelector<HTMLElement>('#pdf-box') : null;
  if (box) {
    box.scrollIntoView({ block: 'start' });
    box.querySelector<HTMLInputElement>('input[name="email"]')?.focus({ preventScroll: true });
  }
  // Browsers name a saved PDF after the page title, so it says which address the report is for.
  const address = ui.report.querySelector('h1')?.textContent?.trim();
  if (address) document.title = `Subsola: ${address}`;
};

const MAP_TITLE = document.title;

const closeReport = () => {
  ui.report.hidden = true;
  document.title = MAP_TITLE;
  ui.card.querySelector<HTMLElement>('[data-action="report"]')?.focus();
};

ui.report.addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-action]');
  if (target?.dataset.action === 'close-report') closeReport();
  if (target?.dataset.action === 'save-image') void saveImage(target);
  if (target?.dataset.action === 'print-report') {
    trackEvent('report_printed', { city: state.region.id });
    window.print();
  }
});

/* Data to scene */

const centerOf = (frame: LocalFrame, geometry: Geometry): Vec2 => {
  const coords = [...linesOf(geometry).flat(), ...pointsOf(geometry)];
  if (!coords.length) return [0, 0];
  const local = coords.map(frame.toLocal);
  return [
    local.reduce((s, p) => s + p[0], 0) / local.length,
    local.reduce((s, p) => s + p[1], 0) / local.length,
  ];
};

/** How current the loaded records are, for the cards: the build's date, or null when read live. */
const recordsAsOf = () =>
  state.recordsBuiltAt ? (recordsFreshness(state.recordsBuiltAt, new Date())?.date ?? null) : null;

/** The permit datasets behind a utility's lines here, for lines inferred from them. */
const permitSourcesFor = (utility: UtilityKind): SourceKey[] => [
  ...new Set(
    state.permitGroups
      .filter((group) => group.properties.utility === utility)
      .flatMap((group) => group.properties.permits.map((permit) => permit.dataset)),
  ),
];

const indexPermits = (frame: LocalFrame) => {
  state.permitGroups.forEach((group, index) => {
    const utility = group.properties.utility;
    const standard = depthStandards()[utility];
    const live = state.active.find((work) => work.groupIndex === index);
    state.inspectables.set(`permit-${index}`, {
      card: () =>
        runCard(
          // Read when shown: the group may have had its detail filled in since (readDetail).
          (state.permitGroups[index] ?? group).properties,
          state.scene.runs.find((run) => run.ref === `permit-${index}`)?.digSpots ?? 0,
          live ? shortDate(live.record.workEnd) : undefined,
          state.scene.runs.find((run) => run.ref === `permit-${index}`)?.flow,
          recordsAsOf(),
          state.scene.runs.some((run) => run.ref === `permit-${index}` && run.alongCurb),
          state.scene.runs.some((run) => run.ref === `permit-${index}` && run.outsideRule)
            ? undefined
            : LANE_RULES[state.region.id],
        ),
      callout: live
        ? {
            title: liveWork(live).title,
            detail: `Permitted until ${shortDate(live.record.workEnd)}. Select for permit details.`,
          }
        : {
            title: `${UTILITY_STYLES[utility].label}${standard ? `, ${describeDepth(standard).toLowerCase()}` : ''}`,
            detail: `${group.properties.count ? plural(group.properties.count, 'permit') : 'Manhole permits only'} on this block. Select for records.`,
          },
      confidence: 'block-level',
      center: centerOf(frame, group.geometry),
      utility,
    });
  });
};

const indexWork = (frame: LocalFrame) => {
  for (const { groupIndex, record } of state.openWork) {
    const group = state.workGroups[groupIndex]!;
    state.inspectables.set(`work-${groupIndex}`, {
      card: () =>
        workCard(
          (state.workGroups[groupIndex] ?? group).properties,
          shortDate(record.workEnd),
          recordsAsOf(),
        ),
      callout: {
        title: liveStreetWork({ groupIndex, record }).title,
        detail: `Permitted until ${shortDate(record.workEnd)}. Select for permit details.`,
      },
      confidence: 'block-level',
      center: centerOf(frame, group.geometry),
      utility: null,
    });
  }
};

const indexMains = (frame: LocalFrame) => {
  state.mains.forEach((main, index) => {
    state.inspectables.set(`main-${index}`, {
      card: () => mainCard(main, recordsAsOf()),
      callout: mainCallout(main),
      confidence: SOURCES[main.source].confidence,
      center: centerOf(frame, main.line),
      utility: main.utility,
    });
  });
};

const indexAssets = (frame: LocalFrame) => {
  const origin = state.address!.lngLat;
  // Same rule the scene uses to draw them, so the card agrees with the picture. Worked out when a
  // card first opens, not on every rebuild.
  const { points, runs } = state.scene;
  let linked: Set<string> | null = null;
  const isLinked = (ref: string) => {
    linked ??= new Set(linkAssets(points, runs).map((link) => link.ref));
    return linked.has(ref);
  };
  state.assets.forEach((asset, index) => {
    const feet = feetFromMeters(distanceMeters(origin, asset.geometry));
    const ref = `asset-${index}`;
    state.inspectables.set(ref, {
      card: () => assetCard(asset.properties, feet, isLinked(ref), state.region),
      callout: { title: asset.properties.title, detail: `${Math.round(feet)} ft from the address` },
      confidence: SOURCES[asset.properties.sourceKey].confidence,
      center: frame.toLocal(asset.geometry.coordinates),
      // A lamp draws power but isn't an electric line: selecting it shouldn't light up the grid.
      utility: networkOf(asset.properties.kind, asset.properties.utility),
    });
  });
};

const indexServices = () => {
  for (const line of state.scene.services) {
    const permits = state.connectionPermits.get(line.lot.bbl) ?? [];
    const address = prettyAddress(line.lot.address);
    state.inspectables.set(line.ref, {
      card: () => serviceCard(line, permits, recordsAsOf()),
      callout:
        line.utility === 'water'
          ? {
              title: `Water service, ${serviceLabel(line.lot).toLowerCase()}`,
              detail: `${address}. ${serviceBasis(line.lot.basis)}.`,
            }
          : { title: `House sewer, ${houseSewerSummary(permits).short}`, detail: address },
      confidence:
        line.utility === 'sewer' && houseSewerStatus(permits).kind === 'assumed'
          ? 'inferred'
          : 'lot-level',
      center: [(line.a[0] + line.b[0]) / 2, (line.a[1] + line.b[1]) / 2],
      utility: line.utility,
    });
  }
};

const indexContinuations = (continuations: Continuation[]) => {
  for (const run of continuations) {
    const style = UTILITY_STYLES[run.utility];
    state.inspectables.set(run.ref, {
      card: () =>
        continuationCard(
          run,
          state.scene.runs.find((other) => other.ref === run.ref)?.flow,
          recordsAsOf(),
          run.subdivision ? ['sdLots', 'sdStreets'] : permitSourcesFor(run.utility),
        ),
      callout: {
        title: style.label,
        detail: run.subdivision
          ? `No ${style.label.toLowerCase()} permit on this block; inferred from when the subdivision was recorded.`
          : `No ${style.label.toLowerCase()} permit on this block; continued from adjacent blocks.`,
      },
      confidence: 'inferred',
      center: midpoint(run.path),
      utility: run.utility,
    });
  }
};

const indexJunctions = (junctions: Junction[]) => {
  for (const run of junctions) {
    const style = UTILITY_STYLES[run.utility];
    state.inspectables.set(run.ref, {
      card: () => junctionCard(run, recordsAsOf(), permitSourcesFor(run.utility)),
      callout: {
        title: `${style.label}, intersection connection`,
        detail: 'Main connections are not in public records.',
      },
      confidence: 'inferred',
      center: run.path[1]!,
      utility: run.utility,
    });
  }
};

const indexDigSpots = () => {
  for (const spot of state.scene.digSpots) {
    const group = state.permitGroups[Number(spot.permitRef.slice('permit-'.length))];
    const year = spot.issued?.slice(0, 4);
    state.inspectables.set(spot.ref, {
      card: () => digSpotCard(spot),
      callout: {
        title: `${UTILITY_STYLES[spot.utility].label} excavation${year ? `, ${year}` : ''}`,
        detail: spot.note.length > 90 ? `${spot.note.slice(0, 88)}…` : spot.note,
      },
      confidence: 'block-level',
      center: spot.position,
      utility: group?.properties.utility ?? spot.utility,
    });
  }
};

// The overview counts what's around the place, however far the camera has loaded.
const summarizePlace = () => {
  state.summaries = summarize(
    state.permitGroups.filter((group) => nearPlace(group.geometry)),
    state.assets.filter((asset) => nearPlace(asset.geometry)),
  );
};

// The rebuild's steps each take tens of milliseconds; run back to back they froze the page for a
// third of a second on a laptop and over a second on a phone. Between steps it hands the browser
// a turn, so scrolling and taps get through. Each rebuild has a number, and one that a newer
// rebuild (or a new address) has overtaken stops at its next pause without writing anything.
let rebuildNumber = 0;
let latestRebuild: Promise<void> = Promise.resolve();
const browserTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const refresh = (): Promise<void> => {
  const number = ++rebuildNumber;
  latestRebuild = rebuild(number).catch((error: unknown) =>
    console.error('[subsola] rebuilding the scene failed', error),
  );
  return latestRebuild;
};

/** A lot report a link asked for (`report=1`), opened once the permits are in so it isn't empty. */
const openPendingReport = () => {
  if (!pendingReport || !state.permitsLoaded) return;
  pendingReport = false;
  void openReport();
};

const rebuild = async (number: number): Promise<void> => {
  const frame = state.frame;
  if (!frame) return;
  const overtaken = async () => {
    await browserTurn();
    return number !== rebuildNumber || state.frame !== frame;
  };
  // A newer rebuild's callers and this one's both want the finished scene, so wait for that one.
  const handOff = () => (number === rebuildNumber ? undefined : latestRebuild);
  summarizePlace();
  const steps = placeStreetSteps(frame, { ...state, curbs: state.scene.curbs }, state.region.id);
  let step = steps.next();
  for (; !step.done; step = steps.next()) if (await overtaken()) return handOff();
  if (await overtaken()) return handOff();
  const { runs, points, continuations, junctions, services, digSpots } = step.value;
  state.scene = {
    ...state.scene,
    runs,
    pieces: runs.flatMap(piecesOf),
    points: [...points, ...buildAssets(frame, state.assets)],
    services,
    digSpots,
  };
  indexPermits(frame);
  indexWork(frame);
  indexContinuations(continuations);
  indexJunctions(junctions);
  indexAssets(frame);
  indexServices();
  indexMains(frame);
  indexDigSpots();
  openPendingReport();
  if (openPendingPick()) return;
  if (state.view.kind !== 'ref') renderCard();
  // Records keep arriving after the report opens; it fills in rather than going stale.
  if (!ui.report.hidden) void renderReport();
  await browserTurn();
  renderScene();
};

let refreshQueued = false;
/** Cells loading while the view moves can land several per frame; they share one rebuild. */
const requestRefresh = () => {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    void refresh();
  });
};

/** The street point in front of the address: the nearest piece of pipe. */
const frontageOf = (data: SceneData): { point: Vec2 } | null => {
  let best: { piece: (typeof data.pieces)[number]; distance: number } | null = null;
  for (const piece of data.pieces) {
    const distance = Math.hypot(...piece.a);
    if (!best || distance < best.distance) best = { piece, distance };
  }
  return best ? { point: best.piece.a } : null;
};

interface PhotoTile {
  url: string;
  bounds: [number, number, number, number];
  image: HTMLImageElement | null;
}

// Export servers render on demand; small tiles come back fast and in parallel.
const PHOTO_GRID = 4;
const EXPORT_PIXELS = 512;
// Both tile servers in use go at least this deep; past it a tile's pixels outrun the street.
const PHOTO_TILE_MAX_ZOOM = 19;

/** More photo tiles for the loaded street. A tile server's tiles span cells, so none twice. */
const withPhoto = (tiles: PhotoTile[]) => {
  const known = new Set((state.photo ?? []).map((tile) => tile.url));
  return [...(state.photo ?? []), ...tiles.filter((tile) => !known.has(tile.url))];
};

/** The city's aerial photo for the area as a grid of tiles positioned in local meters. */
const photoFor = (
  frame: LocalFrame,
  [west, south, east, north]: [number, number, number, number] = [
    -CONTEXT_RADIUS_M,
    -CONTEXT_RADIUS_M,
    CONTEXT_RADIUS_M,
    CONTEXT_RADIUS_M,
  ],
  grid = PHOTO_GRID,
): PhotoTile[] => {
  const R = 6378137;
  const tileTemplate = state.region.photoTiles;
  const toMercator = ([lng, lat]: number[]) => [
    (R * lng! * Math.PI) / 180,
    R * Math.log(Math.tan(Math.PI / 4 + (lat! * Math.PI) / 360)),
  ];
  const fromMercator = ([x, y]: number[]) => [
    (x! / R) * (180 / Math.PI),
    (2 * Math.atan(Math.exp(y! / R)) - Math.PI / 2) * (180 / Math.PI),
  ];
  const [x0, y0] = toMercator(frame.toLngLat([west, south]));
  const [x1, y1] = toMercator(frame.toLngLat([east, north]));
  if (tileTemplate) {
    // A tile server's own grid, at about the detail of the export tiles: every tile the box
    // touches, whole. That's zoom 19 around the address (about 25 cm a pixel) and 18 for the
    // cells further out.
    const half = Math.PI * R;
    const exportMetersPerPixel = (x1! - x0!) / grid / EXPORT_PIXELS;
    const zoom = Math.min(
      PHOTO_TILE_MAX_ZOOM,
      Math.round(Math.log2((2 * half) / (256 * exportMetersPerPixel))),
    );
    const size = (2 * half) / 2 ** zoom;
    const tiles: PhotoTile[] = [];
    for (let x = Math.floor((x0! + half) / size); x <= Math.floor((x1! + half) / size); x++) {
      for (let y = Math.floor((half - y1!) / size); y <= Math.floor((half - y0!) / size); y++) {
        const [tx0, ty1] = [x * size - half, half - y * size];
        const [left, bottom] = frame.toLocal(fromMercator([tx0, ty1 - size]));
        const [right, top] = frame.toLocal(fromMercator([tx0 + size, ty1]));
        tiles.push({
          url: tileTemplate
            .replace('{z}', String(zoom))
            .replace('{x}', String(x))
            .replace('{y}', String(y)),
          bounds: [left!, bottom!, right!, top!],
          image: null,
        });
      }
    }
    return tiles;
  }
  const step = [(x1! - x0!) / grid, (y1! - y0!) / grid];
  const tiles: PhotoTile[] = [];
  for (let col = 0; col < grid; col++) {
    for (let row = 0; row < grid; row++) {
      const [tx0, ty0] = [x0! + col * step[0]!, y0! + row * step[1]!];
      const [tx1, ty1] = [tx0 + step[0]!, ty0 + step[1]!];
      const [left, bottom] = frame.toLocal(fromMercator([tx0, ty0]));
      const [right, top] = frame.toLocal(fromMercator([tx1, ty1]));
      tiles.push({
        url: `${state.region.photoServer}?bbox=${tx0},${ty0},${tx1},${ty1}&bboxSR=3857&imageSR=3857&size=${EXPORT_PIXELS},${EXPORT_PIXELS}&format=jpg&f=image`,
        bounds: [left!, bottom!, right!, top!],
        image: null,
      });
    }
  }
  return tiles;
};

/* Loading */

const setStatus = (key: SourceKey, status: SourceStatus) => {
  state.statuses.set(key, status);
  if (state.view.kind !== 'about') return;
  // Only the list changes, so a reader's open disclosures and scroll survive each answer.
  const list = ui.card.querySelector('#about-sources');
  if (list)
    list.outerHTML = aboutSources(state.statuses, list.querySelector('details')?.open ?? false);
  else renderCard();
};

/**
 * Runs one data source, records its status, and never lets one failure blank the scene.
 * `optional` sources fill in extras; their failure is a warning, not an error, in the console.
 */
const track = async <T>(
  keys: SourceKey[],
  task: () => Promise<T>,
  count: (result: T) => number[],
  { optional = false }: { optional?: boolean } = {},
) => {
  keys.forEach((key) => setStatus(key, { state: 'loading' }));
  try {
    const result = await task();
    const counts = count(result);
    keys.forEach((key, i) => setStatus(key, { state: 'ok', count: counts[i] ?? 0 }));
    return result;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    (optional ? console.warn : console.error)(`[subsola] ${keys.join(', ')} failed`, error);
    const message = error instanceof Error ? error.message : String(error);
    keys.forEach((key) => setStatus(key, { state: 'error', message }));
    return null;
  }
};

const bboxAround = (frame: LocalFrame, meters: number): Bbox => {
  const [west, south] = frame.toLngLat([-meters, -meters]);
  const [east, north] = frame.toLngLat([meters, meters]);
  return [west!, south!, east!, north!];
};

let controller: AbortController | null = null;

// How the type-ahead fared on the text last searched with Enter, read when the search misses.
let typedFound = { instantRows: false, typoRows: false };

/** A typed search found nothing: its shape, never the text (docs/analytics.md). */
const trackMissShape = (text: string) =>
  trackEvent('search_miss_shape', { ...missShape(text, typedFound) });

// The live permit query parses DOT's State Plane geometry with proj4, so it loads only for a
// street outside the citywide build.
const livePermits = () => import('./sources/permits');

/** The block a live permit covers, as a band along the street with its marker in the middle. */
const workZoneOf = (frame: LocalFrame, geometry: Geometry, ref: string): WorkZone => {
  const line = linesOf(geometry)[0];
  const path = line ? line.map(frame.toLocal) : pointsOf(geometry).map(frame.toLocal);
  return { ref, path, position: path.length > 1 ? midpoint(path) : (path[0] ?? [0, 0]) };
};

// The long dive plays once per visit; later searches get a quicker one.
let firstDive = true;
// A search lands in the 3D view above the street until the user picks another view; later
// searches then land in the one they picked.
let arrivalPreset: Preset = 'angled';

const DIVE_WAIT_MS = 5000;
// The longest the dive waits for the staged first draw to finish.
const SETTLE_WAIT_MS = 3000;
// The camera is held high over the photo until the street has loaded and drawn once.
let pendingDive: { to: CameraPose | undefined; timer: ReturnType<typeof setTimeout> } | null = null;

// Past the longest dive, with a margin for the dive's own wait.
const CITY_MAP_DELAY_MS = 6000;

/**
 * Readies the city map out of sight, so zooming out to it later doesn't wait on tiles. Its
 * setup compiles shaders too, which would stall a dive, so it waits until the dive is over.
 */
const prepareCityMapLater = (lngLat: [number, number]) => {
  // A second WebGL context and its tile workers are too much memory to hold ahead of time on a
  // touch device; there the map builds when it's first opened.
  if (!canDraw || window.matchMedia('(pointer: coarse)').matches) return;
  setTimeout(() => cityMap.prepare(lngLat), CITY_MAP_DELAY_MS);
};

/** Resolves after the browser has painted a frame with whatever was just handed to the scene. */
const nextPaint = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

/**
 * Dives from the hold to the street in front of the address (`frontage`), or to a shared link's
 * camera. False when the dive already went: the wait ran out, or the user took the camera.
 */
async function landDive(frontage: Vec2 | null): Promise<boolean> {
  const dive = pendingDive;
  if (!dive) return false;
  pendingDive = null;
  clearTimeout(dive.timer);
  // Let the first full draw, and its shader compiling, happen while the camera is still. It's
  // staged over several frames (scene/staging.ts), so wait for the last of them.
  markStage('first draw');
  // Never held up for long, though: a tab in the background draws no frames at all.
  await Promise.race([
    scene.whenSettled(),
    new Promise((resolve) => setTimeout(resolve, SETTLE_WAIT_MS)),
  ]);
  await nextPaint();
  markStage('diving');
  ui.streetLoading.hidden = true;
  const target = dive.to?.target ?? frontage ?? [0, 0];
  // The camera lands on the street out front, which can be well off the address point (one set
  // back on a big lot); the card keeps to the searched address until the user moves on.
  askedAt = target;
  placeAnchor = state.place && { place: state.place, at: target };
  const landed = scene.descend(target, {
    motion: !reduceMotion(),
    to: dive.to,
    preset: arrivalPreset,
  });
  if (landed && !dive.to) markPreset(arrivalPreset);
  cameraPlaced = true;
  writeUrl();
  return landed;
}

/**
 * Waits for the 3D code on the first load. False when it failed to download, which leaves the
 * card saying so, or when a newer search took over meanwhile.
 */
const sceneArrived = async (signal: AbortSignal): Promise<boolean> => {
  try {
    await sceneReady;
  } catch (error) {
    console.error('[subsola] the 3D view failed to load', error);
    ui.card.innerHTML = `<h1 class="card-title">The 3D view didn't load</h1><p class="hero-line">Check the connection and reload the page.</p>`;
    return false;
  }
  if (signal.aborted) return false;
  renderScene();
  return true;
};

/**
 * Says plainly that a search landed nowhere Subsola can show (ui/coverage.ts), instead of an
 * empty street that could pass for a clear one.
 */
function showCoverageMiss(miss: CoverageMiss, backTo: string | null, from: SearchSource) {
  trackEvent('coverage_missed', {
    reason: miss.kind,
    from,
    city: miss.kind === 'no-records' ? miss.region.id : null,
  });
  ui.card.innerHTML = coverageCard(miss, backTo, { waitlist: bizOn });
  if (bizOn && miss.kind !== 'no-records')
    mountLeadForm(ui.card, {
      siteKey: TURNSTILE_SITE_KEY,
      send: sendLead,
      context: () => ({ reason: miss.kind }),
      onSent: () => trackEvent('waitlist_joined', { reason: miss.kind }),
      onUnavailable: bizOff,
    });
  ui.card.scrollTop = 0;
  // On a phone the message needs more than the sheet's peek.
  sheet.set('half');
}

/** Loads the street around an address, or around the address nearest a point on the city map. */
/**
 * `loadStreet`, with the loading indicator up until the camera heads down to the street (landDive,
 * revealStreet) or the load ends without a dive (a failed search, a miss outside coverage).
 */
const loadAddress = async (...args: Parameters<typeof loadStreet>) => {
  ui.streetLoading.hidden = false;
  const run = loadStreet(...args);
  // Set before the load's first wait, so a newer search can tell this one apart.
  const mine = controller;
  try {
    await run;
  } finally {
    if (controller === mine && !pendingDive) ui.streetLoading.hidden = true;
  }
};

/**
 * A label's first line as people write it: "233 Broadway" for "233 BROADWAY". A corner's label
 * is written that way already, and the address rules would undo it ("Ave Of The Americas").
 */
const firstLine = (label: string) => {
  const line = label.split(',')[0]!.trim();
  return looksLikeCorner(line) ? line : prettyAddress(line);
};

/** The corners on offer besides the one on screen. */
const otherCorners = () =>
  state.cornerChoices.filter((corner) => corner.lngLat.join() !== state.address?.lngLat.join());

/**
 * The corners typed text names, best first: the cities it names, then the city on the map, then
 * New York, then the rest, and among equally good ones the nearest to the street on screen.
 */
const findCorners = async (text: string): Promise<FoundCorner[]> => {
  if (!addressIndex) return [];
  const here = inCity() ? cityMap.region() : state.region;
  const named = REGIONS.filter((region) => region.says?.test(text));
  const regions = [...new Set([...named, ...(here ? [here] : []), NYC, ...REGIONS])];
  return searchCorners(addressIndex, text, regions, {
    partial: false,
    near: state.address?.lngLat,
  });
};

const loadStreet = async (
  // Typed text, a point on the city map, or a row picked from the search box's suggestions,
  // whose city is already known.
  query: string | [number, number] | CitySuggestion,
  // Where the city map was when it was zoomed in to load this, so the street takes over from it.
  arrival?: { lngLat: [number, number]; zoom: number; bearing: number },
  // From a shared link: where to put the camera and which card to open. Also passed, without an
  // address, for the street the map opens on.
  shared?: Pick<SharedView, 'camera' | 'pick' | 'report'> & { address?: string | null },
  // From "Use my location": a point the phone gave, counted apart from the city map's.
  located = false,
) => {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  if (pendingDive) clearTimeout(pendingDive.timer);
  pendingDive = null;
  if (inCity() && !arrival) revealStreet();

  // Only a typed search is checked against the places Subsola covers; the city map and shared
  // links already point inside a city. The check's place lists load while the geocoders work.
  const typed = typeof query === 'string' && !arrival && !shared ? query : null;
  const coverageCheck = typed ? import('./ui/outsideCoverage') : null;
  const backTo = state.address ? firstLine(state.address.label) : null;

  let address: GeocodedAddress;
  let region: Region;
  // Every corner the search named equally well, this one included, so switching between them
  // keeps the rest on offer.
  let cornerChoices: FoundCorner[] = [];
  // Whether this is a corner search: counted, never which corner.
  const isCorner =
    typeof query === 'string' ? looksLikeCorner(query) : !Array.isArray(query) && !!query.corner;
  try {
    if (typeof query === 'string' && looksLikeCorner(query)) {
      const corners = await findCorners(query);
      if (signal.aborted) return;
      const [best, ...rest] = corners;
      // A corner goes nowhere near the house-number geocoders, which answer "9th and 35th" with
      // 9 35th Avenue in Douglaston.
      if (!best) throw new Error(`No corner found for "${query}"`);
      ({ address, region } = { address: cornerAddress(best), region: best.region });
      // Another corner named as well, such as 9 St & 35 Ave in Queens for "9th and 35th",
      // is offered on the card instead of passed over in silence.
      cornerChoices = [best, ...rest.filter((corner) => corner.score === best.score).slice(0, 3)];
    } else if (typeof query === 'string')
      ({ address, region } = await geocodeAnywhere(query, signal));
    else if (!Array.isArray(query) && query.corner) {
      ({ address, region } = { address: cornerAddress(query.corner), region: query.corner.region });
      cornerChoices = query.cornerChoices ?? [];
    } else if (!Array.isArray(query))
      ({ address, region } = await geocodeIn(query.region, query.query, signal, query.magicKey));
    else {
      region = regionAt(query) ?? NYC;
      address = await region.reverseGeocode(query, signal);
    }
  } catch (error) {
    if (signal.aborted) return;
    // Usually a typo or a place outside the cities; address_not_found counts these.
    console.warn('[subsola] geocode failed', error);
    const from = searchSource(Boolean(arrival), shared, located);
    // A city-map miss names the city it happened in (never the spot), so a run of them can be
    // traced to one city's holes, like Santa Monica inside Los Angeles's frame.
    const city = arrival ? regionAt(arrival.lngLat)?.id : undefined;
    trackEvent('address_searched', {
      from,
      found: false,
      ...(city && { city }),
      ...(isCorner && { corner: true }),
    });
    trackEvent('address_not_found', {
      from,
      ...(city && { city }),
      ...(isCorner && { corner: true }),
    });
    if (typed) trackMissShape(typed);
    if (arrival) {
      // Zoomed in on the city map where no address is near: a park, water, a freeway, or just
      // past the city line, such as Jersey City inside New York's box. The map stays up for the
      // next try.
      renderCard({ missed: true });
      cityMap.resume();
      return;
    }
    if (located) return showCoverageMiss({ kind: 'here-no-address' }, backTo, from);
    const text = typeof query === 'string' ? query : Array.isArray(query) ? '' : query.query;
    const outside = coverageCheck && (await coverageCheck).outsideCoverage(text, null);
    if (signal.aborted) return;
    const miss = looksLikeCorner(text) ? 'no-corner' : 'not-found';
    showCoverageMiss(outside ?? { kind: miss, typed: text }, backTo, from);
    return;
  }

  if (located && Array.isArray(query) && addressTooFar(query, address.lngLat)) {
    const from = searchSource(false, shared, located);
    trackEvent('address_searched', { from, found: false });
    trackEvent('address_not_found', { from });
    return showCoverageMiss({ kind: 'here-no-address' }, backTo, from);
  }

  if (typed && coverageCheck) {
    const outside = (await coverageCheck).outsideCoverage(typed, { address, region });
    if (signal.aborted) return;
    if (outside) {
      const from = searchSource(false, shared, located);
      trackEvent('address_searched', { from, found: false });
      trackEvent('address_not_found', { from });
      trackMissShape(typed);
      return showCoverageMiss(outside, backTo, from);
    }
  }

  onStart = searchSource(Boolean(arrival), shared, located) === 'default';
  trackEvent('address_searched', {
    from: searchSource(Boolean(arrival), shared, located),
    found: true,
    city: region.id,
    ...(isCorner && { corner: true }),
  });
  const frame = createFrame(address.lngLat);
  // Asked for before anything else, all at once: the street waits on these files and nothing
  // else of the build's. With the index already in, only the cells it lists are asked for.
  const addressCells = cellIndex
    ? builtCellsAround(frame, [0, 0], CONTEXT_RADIUS_M, cellIndex.cells)
    : gridCellsAround(frame, [0, 0], CONTEXT_RADIUS_M);
  const reads = readAddressCells(addressCells, signal);
  addressFromBuild = false;
  state.region = region;
  useDepthStandards(region.depths);
  ui.call811.href = region.markout.url;
  ui.call811.title = `${region.markout.law} requires a free ${region.markout.center} request at least ${region.markout.notice} before digging`;
  Object.assign(state, {
    address,
    place: address,
    frame,
    permitGroups: [],
    workGroups: [],
    openWork: [],
    assets: [],
    spots: [],
    serviceLots: [],
    mains: [],
    connectionPermits: new Map(),
    streets: [],
    summaries: [],
    scene: emptyScene(),
    statuses: new Map(),
    view: { kind: 'home' },
    permitsLoaded: false,
    permitsFailed: false,
    cornerChoices,
    recordsBuiltAt: null,
    active: [],
    workZones: [],
    probing: false,
    probe: null,
    photo: photoFor(frame),
    groundBuilt: emptyGround(),
  });
  detailReads = new Map();
  mergeInOrder = createOrderedMerge(MERGE_PATIENCE_MS);
  // The address loads the middle cell itself; the rest load as the camera reaches them.
  loadedCells = new Set([cellAt(0, 0).key]);
  placeController?.abort();
  askedAt = [0, 0];
  placeAnchor = { place: address, at: [0, 0] };
  state.inspectables.clear();
  ui.report.hidden = true;
  // A search blurs the box before it lands, so this clears what was searched. Someone still in
  // the box is typing over a load they didn't ask for, like the default street on first open,
  // and keeps their text.
  if (document.activeElement !== ui.input) ui.input.value = '';
  // On a narrow phone the name and tagline leave the box little room, so its prompt stays short.
  ui.input.placeholder = onStart
    ? narrowPhone.matches
      ? 'Address'
      : START_PLACEHOLDER
    : firstLine(address.label);
  pendingPick = shared?.pick ?? null;
  pendingReport = shared?.report ?? false;
  cameraPlaced = false;
  writeUrl();
  renderCard();
  renderScene();
  if (arrival) {
    if (!(await sceneArrived(signal))) return;
    // Under the city map, at exactly its view; the map stays up until there's ground to show.
    scene.holdAbove(
      frame.toLocal(arrival.lngLat),
      sceneZoomFor(arrival.zoom, arrival.lngLat[1]),
      arrival.bearing,
    );
    cameraPlaced = true;
    setTimeout(() => {
      if (!signal.aborted && inCity()) revealStreet();
    }, ARRIVAL_WAIT_MS);
  } else {
    // Always fetched now: the dive starts over the aerial photo.
    loadPhoto();
    const bearing = await streetGridBearing(address, frame, signal, reads);
    if (!(await sceneArrived(signal))) return;
    const camera = shared?.camera;
    const to = camera
      ? {
          target: frame.toLocal(camera.lngLat),
          zoom: camera.zoom,
          tilt: camera.tilt,
          bearing: camera.bearing,
        }
      : undefined;
    // A new street opens at the exploded view's corner angle, so switching to it keeps the view.
    scene.poise(to ? to.target : [0, 0], {
      first: firstDive,
      bearing: to?.bearing ?? bearing + CORNER_TURN,
    });
    firstDive = false;
    pendingDive = {
      to,
      // Records that take this long shouldn't keep the camera waiting; it slides over later.
      timer: setTimeout(() => void landDive(null), DIVE_WAIT_MS),
    };
  }

  const built = await builtAround(frame, addressCells, reads);
  if (signal.aborted) return;
  // Outside the build (or with no build) the address loads live, as before.
  if (built.length) {
    addressFromBuild = true;
    if (cellIndex) state.recordsBuiltAt = cellIndex.builtAt;
    return loadAddressFromBuild(
      address,
      built,
      signal,
      arrival,
      Boolean(shared?.camera),
      searchSource(Boolean(arrival), shared, located),
    );
  }
  // The live sources are NYC's; anywhere else the street comes from the build or not at all.
  if (region !== NYC) {
    showCoverageMiss(
      { kind: 'no-records', address: firstLine(address.label), region },
      null,
      searchSource(Boolean(arrival), shared, located),
    );
    void landDive(null);
    return;
  }

  const center = address.lngLat;
  const contextBox = bboxAround(frame, CONTEXT_RADIUS_M);
  const addAssets = (assets: AssetFeature[] | null) => {
    if (!assets || signal.aborted) return;
    state.assets = mergeAssets(state.assets, assets);
    void refresh();
  };

  const streetsTask = track(
    ['centerline'],
    () => fetchStreets(contextBox, signal),
    (r) => [r.length],
  );

  await Promise.all([
    Promise.all([
      streetsTask,
      track(
        ['curbs', 'roadbed', 'sidewalks', 'buildings'],
        () => fetchStreetGeometry(contextBox, signal),
        (g) => [
          g.curbs.features.length,
          g.roadbed.features.length,
          g.sidewalks.features.length,
          g.buildings.features.length,
        ],
      ),
    ]).then(([streets, geometry]) => {
      if (signal.aborted) return;
      state.streets = mergeBy(state.streets, streets ?? [], streetKey);
      if (geometry) {
        addToGround(frame, geometry);
        // Curb valves are placed on the curbs, so the service lines are redone with them.
        void refresh();
      }
      if (arrival && inCity()) revealStreet();
      prepareCityMapLater(address.lngLat);
    }),
    track(
      ['permitsCurrent', 'permitsHistoric'],
      async () => {
        const streets = await streetsTask;
        // Without street names the permit query would quietly match nothing and look like a clean street.
        if (!streets)
          throw new Error('Street names did not load, so permits could not be looked up');
        // Permits are filed by street name, so ask for the streets inside the search area.
        const nearby = streets.filter((s) =>
          s.geometry.coordinates.some((line) =>
            line.some((p) => Math.hypot(...frame.toLocal(p)) <= SEARCH_RADIUS_M * 1.4),
          ),
        );
        const names = [...new Set(nearby.map((s) => s.permitName))];
        const { fetchUtilityPermits } = await livePermits();
        return fetchUtilityPermits(
          center,
          address.borough,
          names,
          CELL_REACH_M,
          blockLocator(streets),
          signal,
        );
      },
      (groups) => {
        const records = groups.flatMap((g) => g.properties.permits);
        return [
          records.filter((r) => r.dataset === 'permitsCurrent').length,
          records.filter((r) => r.dataset === 'permitsHistoric').length,
        ];
      },
    ).then(async (groups) => {
      if (signal.aborted) return;
      state.permitsLoaded = true;
      state.permitsFailed = groups === null;
      addPermitGroups(frame, groups ?? []);
      await refresh();
      // The geocoded point is the middle of the lot; the interesting part is the street out front.
      const frontage = frontageOf(state.scene);
      // Arriving from the city map, the camera stays where the user zoomed in, and a shared link
      // keeps its own camera. A search dives to the street, or slides over if it already dove.
      const landed = await landDive(frontage?.point ?? null);
      // After the dive starts, so the cells beyond wait for it to land.
      extendView();
      if (frontage && !landed && !arrival && !shared?.camera)
        landOn(frontage.point, reduceMotion() ? 0 : 1600);
    }),
    track(
      ['serviceLines'],
      () => fetchServiceLots(bboxAround(frame, SEARCH_RADIUS_M), signal),
      (r) => [r.length],
    ).then(async (lots) => {
      if (!lots || signal.aborted) return;
      state.serviceLots = mergeBy(state.serviceLots, lots, lotKey);
      await refresh();
      const permits = await track(
        ['connectionPermits', 'connectionPermitsHistoric'],
        () =>
          fetchConnectionPermits(
            lots.map((lot) => lot.bbl),
            signal,
          ),
        (byLot) => {
          const all = [...byLot.values()].flat();
          return [
            all.filter((p) => p.dataset === 'current').length,
            all.filter((p) => p.dataset === 'historic').length,
          ];
        },
      );
      if (!permits || signal.aborted) return;
      state.connectionPermits = new Map([...state.connectionPermits, ...permits]);
      await refresh();
    }),
    track(
      ['hydrants'],
      () => fetchHydrants(center, CELL_REACH_M, signal),
      (r) => [r.length],
    ).then(addAssets),
    track(
      ['catchBasins'],
      () => fetchCatchBasins(center, CELL_REACH_M, signal),
      (r) => [r.length],
    ).then(addAssets),
    track(
      ['linkNyc'],
      () => fetchLinkNyc(center, CELL_REACH_M, signal),
      (r) => [r.length],
    ).then(addAssets),
    track(
      ['outfalls'],
      () => fetchOutfalls(center, SEARCH_RADIUS_M * 3, signal),
      (r) => [r.length],
    ).then(addAssets),
    track(
      ['conEdStructures'],
      () => fetchConEdStructures(center, CELL_REACH_M, signal),
      (r) => [r.length],
    ).then(addAssets),
    track(
      ['signalsLpi', 'signalsAccessible', 'signalsExclusive'],
      () => fetchSignalRows(center, CELL_REACH_M, signal),
      (r) => [r.signalsLpi.length, r.signalsAccessible.length, r.signalsExclusive.length],
    ).then((rows) => addAssets(rows && signalsFromRows(rows))),
  ]);
};

/** Slides the camera over the street out front, keeping the card on the searched address. */
function landOn(point: Vec2, duration: number) {
  askedAt = point;
  placeAnchor = state.place && { place: state.place, at: point };
  scene.focusOn(point, duration);
}

/* Loading more as the camera moves */

// Cells already loaded or loading for this address, by key.
let loadedCells = new Set<string>();
// Two at a time: each cell is a dozen requests to NYC Open Data.
const CELLS_AT_ONCE = 2;
// Past this the scene gets heavy to rebuild on every arrival; a new search starts afresh.
const MAX_CELLS = 48;
// However zoomed out, cells farther than this from the middle of the view wait until it's nearer.
const MAX_REACH_M = 450;
let cellsLoading = 0;
let extendTimer: ReturnType<typeof setTimeout> | undefined;

/** Builds the new features of a load into the ground, and the street labels again. */
const addToGround = (frame: LocalFrame, geometry: GroundGeometry) => {
  state.groundBuilt = addGround(state.groundBuilt, frame, geometry);
  const { roads, sidewalks, curbs, buildings } = state.groundBuilt;
  state.scene = {
    ...state.scene,
    roads,
    sidewalks,
    curbs,
    buildings,
    labels: streetLabels(frame, state.streets),
  };
};

const nearPlace = (geometry: Geometry) =>
  state.place ? distanceMeters(state.place.lngLat, geometry) <= SEARCH_RADIUS_M : false;

/** New permit blocks join the end of the list, so earlier blocks keep their `permit-N` refs. */
const addPermitGroups = (frame: LocalFrame, groups: Feature<Geometry, PermitGroupProperties>[]) => {
  state.permitGroups = mergeBy(state.permitGroups, groups, groupKey);
  state.active = activeWork(state.permitGroups, todayIn(state.region.timeZone));
  placeWorkZones(frame);
};

/** New street work blocks join the end of the list, so earlier blocks keep their `work-N` refs. */
const addWorkGroups = (frame: LocalFrame, groups: Feature<Geometry, WorkGroupProperties>[]) => {
  if (!groups.length) return;
  state.workGroups = mergeBy(state.workGroups, groups, groupKey);
  const today = todayIn(state.region.timeZone);
  state.openWork = state.workGroups
    .flatMap((group, groupIndex) => {
      const record = group.properties.permits.find((permit) => isOpenOn(permit, today));
      return record ? [{ groupIndex, record }] : [];
    })
    .sort((a, b) => (a.record.workEnd ?? '').localeCompare(b.record.workEnd ?? ''));
  placeWorkZones(frame);
};

// Utility work and other street work share the white zones: APWA white is proposed excavation,
// whoever is digging.
const placeWorkZones = (frame: LocalFrame) => {
  state.workZones = [
    ...state.active.map(({ groupIndex }) =>
      workZoneOf(frame, state.permitGroups[groupIndex]!.geometry, `permit-${groupIndex}`),
    ),
    ...state.openWork.map(({ groupIndex }) =>
      workZoneOf(frame, state.workGroups[groupIndex]!.geometry, `work-${groupIndex}`),
    ),
  ];
};

/** One run of a loader for a cell; a failure is logged and leaves the rest of the cell going. */
const forCell = async <T>(
  cell: { key: string },
  what: string,
  signal: AbortSignal,
  task: () => Promise<T>,
): Promise<T | null> => {
  try {
    return await task();
  } catch (error) {
    if (signal.aborted) return null;
    // A dropped connection leaves that part of the cell empty and is the signal, not a fault;
    // anything else is worth reporting.
    (isNetworkFailure(error) ? console.warn : console.error)(
      `[subsola] ${what} for cell ${cell.key} failed`,
      error,
    );
    return null;
  }
};

/** Loads everything for one cell and merges it in, the same sources the address loads. */
const loadCell = async (cell: Cell, signal: AbortSignal) => {
  const frame = state.frame;
  const address = state.address;
  if (!frame || !address) return;
  const [west, south] = frame.toLngLat([cell.bounds[0], cell.bounds[1]]);
  const [east, north] = frame.toLngLat([cell.bounds[2], cell.bounds[3]]);
  const bbox: Bbox = [west!, south!, east!, north!];
  const center = frame.toLngLat(cell.center);

  const [streets, geometry] = await Promise.all([
    forCell(cell, 'streets', signal, () => fetchStreets(bbox, signal)),
    forCell(cell, 'street geometry', signal, () => fetchStreetGeometry(bbox, signal)),
  ]);
  if (signal.aborted) return;
  state.streets = mergeBy(state.streets, streets ?? [], streetKey);
  if (geometry) {
    addToGround(frame, geometry);
  }
  state.photo = withPhoto(photoFor(frame, cell.bounds, 1));
  if (state.ground === 'photo') loadPhoto();
  await refresh();

  const names = [...new Set((streets ?? []).map((street) => street.permitName))];
  const [groups, lots, ...assets] = await Promise.all([
    names.length
      ? forCell(cell, 'permits', signal, async () =>
          (await livePermits()).fetchUtilityPermits(
            center,
            address.borough,
            names,
            CELL_REACH_M,
            blockLocator(state.streets),
            signal,
          ),
        )
      : null,
    forCell(cell, 'service lines', signal, () => fetchServiceLots(bbox, signal)),
    forCell(cell, 'hydrants', signal, () => fetchHydrants(center, CELL_REACH_M, signal)),
    forCell(cell, 'catch basins', signal, () => fetchCatchBasins(center, CELL_REACH_M, signal)),
    forCell(cell, 'LinkNYC', signal, () => fetchLinkNyc(center, CELL_REACH_M, signal)),
    forCell(cell, 'Con Edison structures', signal, () =>
      fetchConEdStructures(center, CELL_REACH_M, signal),
    ),
    forCell(cell, 'traffic signals', signal, async () =>
      signalsFromRows(await fetchSignalRows(center, CELL_REACH_M, signal)),
    ),
  ]);
  if (signal.aborted) return;
  addPermitGroups(frame, groups ?? []);
  state.assets = mergeAssets(
    state.assets,
    assets.flatMap((list) => list ?? []),
  );
  const known = new Set(state.serviceLots.map((lot) => lot.bbl));
  const newLots = (lots ?? []).filter((lot) => !known.has(lot.bbl));
  state.serviceLots = [...state.serviceLots, ...newLots];
  await refresh();

  if (!newLots.length) return;
  const permits = await forCell(cell, 'connection permits', signal, () =>
    fetchConnectionPermits(
      newLots.map((lot) => lot.bbl),
      signal,
    ),
  );
  if (!permits || signal.aborted) return;
  state.connectionPermits = new Map([...state.connectionPermits, ...permits]);
  await refresh();
};

/* Loading from the citywide build */

// Where the citywide build's cells are served. Without it everything loads live from NYC Open Data.
const CELLS_URL = (import.meta.env.VITE_CELLS_URL as string | undefined)?.replace(/\/$/, '');
// A built cell is one small file, so more can load at once and more can be kept. Phones get
// fewer: an iPhone kills the tab past its memory budget, which reloads the page mid-visit.
// Subsola's own type-ahead index, beside the cells unless pointed elsewhere for testing.
const ADDRESSES_URL =
  (import.meta.env.VITE_ADDRESSES_URL as string | undefined)?.replace(/\/$/, '') ?? CELLS_URL;
// The site serves the build's files at /data too (server/dataProxy.ts), for networks that drop the
// page's requests to data.subsola.com. Requests anywhere else pass straight through.
const dataFetch = createDataFetch('https://data.subsola.com', `${location.origin}/data`, {
  onSwitch: () => trackEvent('data_rerouted'),
});
const addressIndex = ADDRESSES_URL ? createAddressIndex(ADDRESSES_URL, dataFetch.fetch) : null;
const inApp = isInAppBrowser(navigator.userAgent);
const builtCellsAtOnce = () => (phone.matches ? 3 : 6);
const maxBuiltCells = () => (phone.matches ? 48 : 120);
let cellIndexTask: Promise<CellIndex | null> | null = null;
// Null until the index arrives, and for good if it fails or there's no build.
let cellIndex: CellIndex | null = null;
let cellIndexKnown = !CELLS_URL;
// Whether this search's street came from the build, so the cells beyond it do too.
let addressFromBuild = false;
// Started as the page opens, but nothing on the way to the first street waits for it: the
// address's cells are read directly (`readAddressCells`). It's about half a megabyte, so it goes
// at low priority, behind those cells on the same connection.
const indexDownload = CELLS_URL
  ? fetchCellIndex(CELLS_URL, undefined, (url, init) =>
      dataFetch.fetch(url, { ...init, priority: 'low' }),
    )
  : null;
indexDownload?.catch(() => undefined);
// Where this visit's city data comes from, for ?debug.
let dataSource = CELLS_URL ? 'citywide build (loading)' : 'live (no build configured)';

/**
 * The list of built cells, fetched once; null when there is no build to read. Without it the map
 * loads live from the city's open data, which leaves out layers only the build has (street lamps,
 * excavation locations), so a network that blocks the build's host gets a thinner map. Counted,
 * because it fails quietly: work networks are a likely cause.
 */
const builtCells = () =>
  (cellIndexTask ??=
    CELLS_URL && indexDownload
      ? indexDownload
          .then((index) => {
            cellIndex = index;
            cellIndexKnown = true;
            const base = new URL(
              CELLS_URL.replace('https://data.subsola.com', dataFetch.base()),
              location.href,
            );
            dataSource = `citywide build (${base.host}${base.pathname.replace(/\/$/, '')})`;
            return index;
          })
          .catch((error: unknown) => {
            cellIndexKnown = true;
            console.warn('[subsola] citywide build index failed, loading live instead', error);
            const reason = isNetworkFailure(error) ? 'network' : String(error).slice(0, 80);
            dataSource = `live: the build failed to load (${reason})`;
            trackEvent('data_fallback', { reason });
            return null;
          })
      : Promise.resolve(null));
// Read as soon as it arrives rather than when something first asks, so later searches and the
// cells beyond the first street find it there.
void builtCells();

// The cells around the address, asked for as its search starts and kept for its full load, so each
// is fetched and parsed once. Only that search's load takes them.
let addressReads: { signal: AbortSignal; reads: Map<string, Promise<CellData | null>> } | null =
  null;

/** Starts reading the cells around an address, all at once; null without a build. */
const readAddressCells = (cells: GridCell[], signal: AbortSignal) => {
  const cellsUrl = CELLS_URL;
  if (!cellsUrl) return null;
  const reads = new Map(
    cells.map((cell) => [cell.key, fetchCellIfBuilt(cellsUrl, cell, signal, dataFetch.fetch)]),
  );
  // A failure is read where the cell is used (`builtAround`, `fetchBuiltCell`), not reported here.
  for (const read of reads.values()) read.catch(() => undefined);
  addressReads = { signal, reads };
  return reads;
};

/**
 * Which cells around the address the build has, from the reads themselves. The index decides
 * only when none came back and some failed (addressCells.ts).
 */
const builtAround = async (
  frame: LocalFrame,
  cells: GridCell[],
  reads: Map<string, Promise<CellData | null>> | null,
): Promise<GridCell[]> => {
  if (!reads) return [];
  const outcomes = await Promise.all(
    cells.map(async (cell) => ({
      cell,
      outcome: await outcomeOf(reads.get(cell.key) ?? Promise.resolve(null)),
    })),
  );
  const known = builtFromReads(outcomes);
  if (known) return known;
  const index = await builtCells();
  return index ? builtCellsAround(frame, [0, 0], CONTEXT_RADIUS_M, index.cells) : [];
};

/** A built cell, the one already read around the address if this is that search's. */
const fetchBuiltCell = (
  cellsUrl: string,
  cell: GridCell,
  signal: AbortSignal,
): Promise<CellData | null> => {
  const kept = addressReads;
  // Reads left from an earlier search are dropped.
  if (kept && kept.signal !== signal) addressReads = null;
  const read = kept?.signal === signal ? kept.reads.get(cell.key) : undefined;
  if (!kept || !read) return fetchCell(cellsUrl, cell, signal, dataFetch.fetch);
  // Taken once.
  kept.reads.delete(cell.key);
  // A failed read gets a second try here, as it did when each cell fetched its own.
  return read.catch(() => fetchCellIfBuilt(cellsUrl, cell, signal, dataFetch.fetch));
};

/**
 * Which way to turn the map so the streets at the address run straight up and across, from the
 * built cell under it, as read for the full load. North up without a build, or if the cell can't
 * be read.
 */
const streetGridBearing = async (
  address: GeocodedAddress,
  frame: LocalFrame,
  signal: AbortSignal,
  reads: Map<string, Promise<CellData | null>> | null,
): Promise<number> => {
  const read = reads?.get(gridCellOf(address.lngLat).key);
  if (!read) return 0;
  try {
    const data = await read;
    if (!data) return 0;
    const paths = data.streets.flatMap((street) =>
      street.geometry.coordinates.map((line) => line.map((point) => frame.toLocal(point))),
    );
    return gridBearing(paths, [0, 0]);
  } catch (error) {
    if (!signal.aborted) console.warn('[subsola] street grid unknown, keeping north up', error);
    return 0;
  }
};

/* Each permit's purpose and status wait in its cell's detail file (cellDetail.ts) */

// One read per cell and build, for this search; a new search starts a new map.
let detailReads = new Map<string, Promise<void>>();

/** Every block near the address, utility or street work: what the overview and report cover. */
const nearbyGroups = () => [
  ...state.permitGroups.filter((group) => nearPlace(group.geometry)),
  ...state.workGroups.filter((group) => nearPlace(group.geometry)),
];

/** Once detail is in, whatever lists the permits draws again with it. */
const detailFilled = () => {
  summarizePlace();
  if (state.view.kind === 'ref' || state.view.kind === 'utility') renderCard();
  if (!ui.report.hidden) void renderReport();
};

/**
 * Reads the detail files the groups still wait on and fills their permits in. A file that can't be
 * read is logged and its permits stop waiting, so their cards list them by type instead.
 */
const readDetail = (groups: { properties: { detailIn?: DetailRef } }[]): Promise<void> => {
  const cellsUrl = CELLS_URL;
  if (!cellsUrl) return Promise.resolve();
  const reads = detailReads;
  return Promise.all(
    pendingDetail(groups).map((ref) => {
      const id = `${ref.cell}|${ref.hash}`;
      const known = reads.get(id);
      if (known) return known;
      const read = fetchCellDetail(cellsUrl, ref, undefined, dataFetch.fetch)
        .then(
          (detail) => {
            state.permitGroups = withDetail(state.permitGroups, detail, 'permitGroups');
            state.workGroups = withDetail(state.workGroups, detail, 'workGroups');
          },
          (error: unknown) => {
            console.warn(`[subsola] permit detail for cell ${ref.cell} did not load`, error);
            state.permitGroups = withoutDetail(state.permitGroups, ref);
            state.workGroups = withoutDetail(state.workGroups, ref);
          },
        )
        .then(() => {
          if (reads === detailReads) detailFilled();
        });
      reads.set(id, read);
      return read;
    }),
  ).then(() => undefined);
};

// A cell slower than this into its turn stops holding up the merges of the cells after it.
const MERGE_PATIENCE_MS = 3_000;
let mergeInOrder = createOrderedMerge(MERGE_PATIENCE_MS);

/** Merges one built cell in, the same as a live cell load but from one file. */
const loadGridCell = async (
  cell: GridCell,
  signal: AbortSignal,
  { rebuild = true }: { rebuild?: boolean } = {},
) => {
  const frame = state.frame;
  if (!frame || !CELLS_URL) return;
  const download = forCell(cell, 'built cell', signal, () =>
    fetchBuiltCell(CELLS_URL, cell, signal),
  );
  // Downloads run side by side; merges go in the order the cells were asked for (orderedMerge.ts).
  await mergeInOrder(download, (data) => {
    if (!data || signal.aborted) return;
    state.streets = mergeBy(state.streets, data.streets, streetKey);
    addToGround(frame, data.ground);
    addPermitGroups(frame, data.permitGroups);
    addWorkGroups(frame, data.workGroups);
    state.serviceLots = mergeBy(state.serviceLots, data.serviceLots, lotKey);
    // A main crossing several cells comes in each of them.
    state.mains = mergeBy(state.mains, data.mains, mainKey);
    state.connectionPermits = new Map([...state.connectionPermits, ...data.connectionPermits]);
    state.assets = mergeAssets(state.assets, data.assets);
    state.spots = mergeBy(state.spots, data.spots, spotKey);
    const [west, south, east, north] = gridCellBounds(cell);
    const [left, bottom] = frame.toLocal([west, south]);
    const [right, top] = frame.toLocal([east, north]);
    state.photo = withPhoto(photoFor(frame, [left, bottom, right, top], 1));
    if (state.ground === 'photo') loadPhoto();
    if (rebuild) requestRefresh();
  });
};

/** What the sources card shows for a built load: everything came from the build at once. */
const markBuiltStatuses = () => {
  if (state.region === SF) return markBuiltSfStatuses();
  if (state.region === LA) return markBuiltLaStatuses();
  if (state.region === SD) return markBuiltSdStatuses();
  if (state.region === SEA) return markBuiltSeaStatuses();
  if (state.region === DEN) return markBuiltDenStatuses();
  if (state.region === CHI) return markBuiltChiStatuses();
  if (state.region === DAL) return markBuiltDalStatuses();
  if (state.region === SJ) return markBuiltSjStatuses();
  if (state.region === MIA) return markBuiltMiaStatuses();
  if (state.region !== NYC) return markBuiltDcStatuses();
  const ground = state.groundBuilt;
  const records = state.permitGroups.flatMap((group) => group.properties.permits);
  const connections = [...state.connectionPermits.values()].flat();
  const counts: Partial<Record<SourceKey, number>> = {
    centerline: state.streets.length,
    curbs: ground.counts.curbs,
    roadbed: ground.counts.roadbed,
    sidewalks: ground.counts.sidewalks,
    buildings: ground.counts.buildings,
    permitsCurrent: records.filter((record) => record.dataset === 'permitsCurrent').length,
    permitsHistoric: records.filter((record) => record.dataset === 'permitsHistoric').length,
    serviceLines: state.serviceLots.length,
    connectionPermits: connections.filter((permit) => permit.dataset === 'current').length,
    connectionPermitsHistoric: connections.filter((permit) => permit.dataset === 'historic').length,
    hydrants: state.assets.filter((asset) => asset.properties.kind === 'hydrant').length,
    catchBasins: state.assets.filter((asset) => asset.properties.kind === 'catch-basin').length,
    linkNyc: state.assets.filter((asset) => asset.properties.kind === 'linknyc').length,
    outfalls: state.assets.filter((asset) => asset.properties.kind === 'outfall').length,
    conEdStructures: state.assets.filter((asset) => asset.properties.kind === 'electric-structure')
      .length,
    ...(cellIndex?.osm
      ? {
          osm: state.assets.filter(
            (asset) =>
              asset.properties.sourceKey === 'osm' || asset.properties.signal?.osmNodes.length,
          ).length,
        }
      : {}),
    ...Object.fromEntries(
      (['signalsLpi', 'signalsAccessible', 'signalsExclusive'] as const).map((key) => [
        key,
        state.assets.filter((asset) => asset.properties.signal?.sources.includes(key)).length,
      ]),
    ),
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** DC's sources card: its own layers, counted from what the build brought in. */
const markBuiltDcStatuses = () => {
  const ground = state.groundBuilt;
  const fromSource = (key: SourceKey) =>
    state.assets.filter(
      (asset) =>
        asset.properties.sourceKey === key || asset.properties.signal?.sources.includes(key),
    ).length;
  const counts: Partial<Record<SourceKey, number>> = {
    dcPermits: state.permitGroups.flatMap((group) => group.properties.permits).length,
    dcBlocks: state.streets.length,
    dcCurbs: ground.counts.curbs,
    dcRoads: ground.counts.roadbed,
    dcSidewalks: ground.counts.sidewalks,
    dcBuildings: ground.counts.buildings,
    dcElevations: state.spots.length,
    dcHydrants: fromSource('dcHydrants'),
    dcInlets: fromSource('dcInlets'),
    dcOutfalls: fromSource('dcOutfalls'),
    dcLights: fromSource('dcLights'),
    dcSignals: fromSource('dcSignals'),
    dcServiceLines: state.serviceLots.length,
    dcMains: state.mains.length,
    dcLots: state.serviceLots.length,
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** San Francisco's sources card, counted the same way. */
const markBuiltSfStatuses = () => {
  const ground = state.groundBuilt;
  const fromSource = (key: SourceKey) =>
    state.assets.filter((asset) => asset.properties.sourceKey === key).length;
  const counts: Partial<Record<SourceKey, number>> = {
    sfPermits: state.permitGroups.flatMap((group) => group.properties.permits).length,
    sfStreets: state.streets.length,
    sfCurbs: ground.counts.curbs,
    sfRoads: ground.counts.roadbed,
    sfBuildings: ground.counts.buildings,
    sfSewerNodes: fromSource('sfSewerNodes'),
    sfHydrantsLow: fromSource('sfHydrantsLow'),
    sfHydrantsHigh: fromSource('sfHydrantsHigh'),
    sfLights: fromSource('sfLights'),
    sfSignals: fromSource('sfSignals'),
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** Los Angeles's sources card, counted the same way. */
const markBuiltLaStatuses = () => {
  const ground = state.groundBuilt;
  const fromSource = (key: SourceKey) =>
    state.assets.filter((asset) => asset.properties.sourceKey === key).length;
  const counts: Partial<Record<SourceKey, number>> = {
    laPermitsArchived: state.permitGroups.flatMap((group) => group.properties.permits).length,
    laStreets: state.streets.length,
    laBuildings: ground.counts.buildings,
    laSidewalks: ground.counts.sidewalks,
    laSewers: state.mains.filter((main) => main.source === 'laSewers').length,
    laSideSewers: state.mains.filter((main) => main.source === 'laSideSewers').length,
    laStormDrains: state.mains.filter((main) => main.source === 'laStormDrains').length,
    laSewerStructures: fromSource('laSewerStructures'),
    laHydrants: fromSource('laHydrants'),
    laInlets: fromSource('laInlets'),
    laLights: fromSource('laLights'),
    laSignals: fromSource('laSignals'),
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** San Diego's sources card, counted the same way. */
const markBuiltSdStatuses = () => {
  const ground = state.groundBuilt;
  const fromSource = (key: SourceKey) =>
    state.assets.filter((asset) => asset.properties.sourceKey === key).length;
  const records = state.permitGroups.flatMap((group) => group.properties.permits);
  const counts: Partial<Record<SourceKey, number>> = {
    sdPermits: records.length,
    sdStreets: state.streets.length,
    sdBuildings: ground.counts.buildings,
    sdSewers: state.mains.filter((main) => main.source === 'sdSewers').length,
    sdWaterMains: state.mains.filter((main) => main.source === 'sdWaterMains').length,
    sdStormDrains: state.mains.filter((main) => main.source === 'sdStormDrains').length,
    sdRecycledMains: state.mains.filter((main) => main.source === 'sdRecycledMains').length,
    sdServiceLines: state.serviceLots.length,
    sdSewerManholes: fromSource('sdSewerManholes'),
    sdHydrants: fromSource('sdHydrants'),
    sdInlets: fromSource('sdInlets'),
    sdLights: fromSource('sdLights'),
    sdSignals: fromSource('sdSignals'),
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** Seattle's sources card, counted the same way. */
const markBuiltSeaStatuses = () => {
  const ground = state.groundBuilt;
  const fromSource = (key: SourceKey) =>
    state.assets.filter((asset) => asset.properties.sourceKey === key).length;
  const counts: Partial<Record<SourceKey, number>> = {
    seaPermits: state.permitGroups.flatMap((group) => group.properties.permits).length,
    seaStreets: state.streets.length,
    seaBuildings: ground.counts.buildings,
    seaSewers: state.mains.filter((main) => main.source === 'seaSewers').length,
    seaWaterMains: state.mains.filter((main) => main.source === 'seaWaterMains').length,
    seaServiceLines: state.serviceLots.length,
    seaSideSewers: state.mains.filter((main) => main.source === 'seaSideSewers').length,
    seaElectricStructures: fromSource('seaElectricStructures'),
    seaElectricLines: state.mains.filter((main) => main.source === 'seaElectricLines').length,
    seaSewerHoles: fromSource('seaSewerHoles'),
    seaCatchBasins: fromSource('seaCatchBasins'),
    seaLights: fromSource('seaLights'),
    seaSignals: fromSource('seaSignals'),
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** Denver's sources card, counted the same way. */
const markBuiltDenStatuses = () => {
  const ground = state.groundBuilt;
  const fromSource = (key: SourceKey) =>
    state.assets.filter(
      (asset) =>
        asset.properties.sourceKey === key || asset.properties.signal?.sources.includes(key),
    ).length;
  const counts: Partial<Record<SourceKey, number>> = {
    denPermits: state.permitGroups.flatMap((group) => group.properties.permits).length,
    denStreets: state.streets.length,
    denBuildings: ground.counts.buildings,
    denSewers: state.mains.filter((main) => main.source === 'denSewers').length,
    denStormDrains: state.mains.filter((main) => main.source === 'denStormDrains').length,
    denServiceLines: state.serviceLots.length,
    denSewerManholes: fromSource('denSewerManholes'),
    denStormManholes: fromSource('denStormManholes'),
    denInlets: fromSource('denInlets'),
    denSignals: fromSource('denSignals'),
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** Chicago's sources card: permits and the ground, since the city publishes no pipes. */
const markBuiltChiStatuses = () => {
  const counts: Partial<Record<SourceKey, number>> = {
    chiPermits: state.permitGroups.flatMap((group) => group.properties.permits).length,
    chiStreets: state.streets.length,
    chiBuildings: state.groundBuilt.counts.buildings,
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** Dallas's sources card: permits, the ground and the service line inventory; no pipes. */
const markBuiltDalStatuses = () => {
  const records = state.permitGroups.flatMap((group) => group.properties.permits).length;
  const counts: Partial<Record<SourceKey, number>> = {
    dalPermits: records,
    dalPermitLines: records,
    dalPermitPoints: records,
    dalStreets: state.streets.length,
    dalBuildings: state.groundBuilt.counts.buildings,
    dalServiceLines: state.serviceLots.length,
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** San Jose's sources card: permits, the ground, sewers, storm drains and street assets. */
const markBuiltSjStatuses = () => {
  const records = state.permitGroups.flatMap((group) => group.properties.permits).length;
  const fromSource = (key: SourceKey) =>
    state.assets.filter((asset) => asset.properties.sourceKey === key).length;
  const counts: Partial<Record<SourceKey, number>> = {
    sjPermits: records,
    sjPermitPoints: records,
    sjPermitParcels: records,
    sjStreets: state.streets.length,
    sjBuildings: state.groundBuilt.counts.buildings,
    sjSewers: state.mains.filter((main) => main.source === 'sjSewers').length,
    sjStormDrains: state.mains.filter((main) => main.source === 'sjStormDrains').length,
    sjSewerManholes: fromSource('sjSewerManholes'),
    sjStormManholes: fromSource('sjStormManholes'),
    sjInlets: fromSource('sjInlets'),
    sjLights: fromSource('sjLights'),
    sjSignals: fromSource('sjSignals'),
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** Miami's sources card: permits, the ground, storm drains, street assets and WASD's inventory. */
const markBuiltMiaStatuses = () => {
  const records = state.permitGroups.flatMap((group) => group.properties.permits).length;
  const fromSource = (key: SourceKey) =>
    state.assets.filter((asset) => asset.properties.sourceKey === key).length;
  const counts: Partial<Record<SourceKey, number>> = {
    miaPermits: records,
    miaPermitLines: records,
    miaPermitAreas: records,
    miaBoundary: 1,
    miaStreets: state.streets.length,
    miaBuildings: state.groundBuilt.counts.buildings,
    miaStormDrains: state.mains.filter((main) => main.source === 'miaStormDrains').length,
    miaInlets: fromSource('miaInlets'),
    miaStormManholes: fromSource('miaStormManholes'),
    miaLights: fromSource('miaLights'),
    miaSignals: fromSource('miaSignals'),
    miaServiceLines: state.serviceLots.length,
  };
  for (const [key, count] of Object.entries(counts))
    setStatus(key as SourceKey, { state: 'ok', count });
};

/** The address's first load from the citywide build: the cells around it, all at once. */
const loadAddressFromBuild = async (
  address: GeocodedAddress,
  cells: GridCell[],
  signal: AbortSignal,
  arrival: { lngLat: [number, number] } | undefined,
  sharedCamera: boolean,
  from: SearchSource,
) => {
  cells.forEach((cell) => loadedCells.add(cell.key));
  markStage(`loading ${cells.length} cells around the address`);
  // Rebuilding the scene is the slow part of a load, so it waits for the whole batch.
  await Promise.all(cells.map((cell) => loadGridCell(cell, signal, { rebuild: false })));
  if (signal.aborted) return;
  markStage('building the street');
  await refresh();
  markStage('street built');
  firstStreetBuilt();
  trackEvent('street_loaded', {
    city: state.region.id,
    cells: cells.length,
    seconds: Math.round(performance.now() / 100) / 10,
    from,
  });
  if (canDraw && sceneLoaded) void sampleFrames(state.region.id);
  warmSearchWhenIdle();
  state.permitsLoaded = true;
  markBuiltStatuses();
  renderCard();
  // Here the street is rebuilt before its permits count as loaded, so the rebuild's own check
  // can't open a report a link asked for; it opens now.
  openPendingReport();
  // The street loaded without waiting for the index; its build date and OpenStreetMap count
  // follow it in.
  if (!cellIndex)
    void builtCells().then((index) => {
      if (!index || signal.aborted) return;
      state.recordsBuiltAt = index.builtAt;
      markBuiltStatuses();
      renderCard();
    });
  // Read ahead for the blocks around the address, so a card opened there rarely waits.
  void readDetail(nearbyGroups());
  if (arrival && inCity()) revealStreet();
  prepareCityMapLater(address.lngLat);
  const frontage = frontageOf(state.scene);
  const landed = await landDive(frontage?.point ?? null);
  // After the dive starts, so the cells beyond wait for it to land.
  extendView();
  if (frontage && !landed && !arrival && !sharedCamera)
    landOn(frontage.point, reduceMotion() ? 0 : 1600);
};

/** Starts loading the cells the view reaches that haven't loaded, nearest first. */
function extendView() {
  const signal = controller?.signal;
  const frame = state.frame;
  if (!signal || signal.aborted || !frame || !state.permitsLoaded || inCity()) return;
  // Each cell that lands rebuilds the scene, a few hundred ms that stalls the dive's frames into
  // jumps. The dive only shows the street around the address, which is already loaded.
  const diving = scene.diveRemaining();
  if (diving) {
    clearTimeout(extendTimer);
    extendTimer = setTimeout(extendView, diving);
    return;
  }
  // Only the index knows which cells lie beyond the first street; it may still be on its way.
  if (!cellIndexKnown) {
    void builtCells().then(() => extendView());
    return;
  }
  // A street from the build never grows with live cells, which may be another city's sources.
  if (addressFromBuild && !cellIndex) return;
  const reach = Math.min(scene.viewRadius(), MAX_REACH_M);
  const index = cellIndex;
  const wanted = (
    index
      ? builtCellsAround(frame, scene.center(), reach, index.cells).map((cell) => ({
          key: cell.key,
          load: () => loadGridCell(cell, signal),
        }))
      : cellsAround(scene.center(), reach).map((cell) => ({
          key: cell.key,
          load: () => loadCell(cell, signal),
        }))
  ).filter((cell) => !loadedCells.has(cell.key));
  for (const cell of wanted) {
    if (cellsLoading >= (index ? builtCellsAtOnce() : CELLS_AT_ONCE)) return;
    if (loadedCells.size >= (index ? maxBuiltCells() : MAX_CELLS)) return;
    loadedCells.add(cell.key);
    cellsLoading += 1;
    void cell.load().finally(() => {
      cellsLoading -= 1;
      markStage(`loading cells around the view, ${loadedCells.size} so far`);
      // The camera may have moved on while this cell loaded.
      if (!signal.aborted) extendView();
    });
  }
}

/** Waits for the camera to settle before loading, so a fling across the map doesn't load its path. */
const scheduleExtend = () => {
  clearTimeout(extendTimer);
  extendTimer = setTimeout(() => {
    extendView();
    void followView();
  }, 350);
};

let askedAt: Vec2 = [0, 0];
/**
 * The view middle `state.place` answers for. `askedAt` moves as soon as a question goes out;
 * this waits for the answer, so Save image can tell a place still in view from one the camera
 * has left while the geocoder works or after it failed (ui/inView.ts).
 */
let placeAnchor: { place: GeocodedAddress; at: Vec2 } | null = null;
let placeController: AbortController | null = null;

/** Points the card at the address nearest the middle of the view, once the camera settles. */
async function followView() {
  const frame = state.frame;
  if (!frame || !state.address || inCity()) return;
  const center = scene.center();
  if (distance2(center, askedAt) < FOLLOW_STEP_M) return;
  askedAt = center;
  placeController?.abort();
  placeController = new AbortController();
  const { signal } = placeController;
  let place: GeocodedAddress;
  try {
    place = await state.region.reverseGeocode(frame.toLngLat(center) as [number, number], signal);
  } catch (error) {
    if (!signal.aborted) console.warn('[subsola] reverse geocode failed', error);
    return;
  }
  // A new search may have started while this was out.
  if (signal.aborted || state.frame !== frame) return;
  if (place.label === state.place?.label) {
    placeAnchor = { place: state.place, at: center };
    return;
  }
  state.place = place;
  placeAnchor = { place, at: center };
  summarizePlace();
  if (state.view.kind === 'home') renderCard();
  if (!ui.report.hidden) void renderReport();
  renderScene();
}

/* Controls */

const PHOTO_TRIES = 2;
const PHOTO_RETRY_MS = 1500;

/** Loads each aerial tile once, with CORS so WebGL may use them as textures. */
const requestedTiles = new WeakSet<PhotoTile>();
const loadPhoto = () => {
  for (const tile of state.photo ?? []) {
    if (requestedTiles.has(tile)) continue;
    requestedTiles.add(tile);
    const fetchTile = (attempt: number) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = tile.url;
      image
        .decode()
        .then(() => {
          if (!state.photo?.includes(tile)) return;
          tile.image = image;
          renderScene();
        })
        .catch((error: unknown) => {
          // Busy photo servers drop the odd tile; one more try usually fills it.
          if (attempt < PHOTO_TRIES) {
            setTimeout(() => fetchTile(attempt + 1), PHOTO_RETRY_MS);
            return;
          }
          console.warn('[subsola] aerial tile failed', tile.url.split('?')[0], error);
        });
    };
    fetchTile(1);
  }
};

const setGround = (ground: Ground) => {
  state.ground = ground;
  if (ground === 'photo') loadPhoto();
  ui.groundPhoto.setAttribute('aria-checked', String(ground === 'photo'));
  renderLayers();
  renderScene();
};

const cycleStretch = () => {
  const index = STRETCH_STEPS.indexOf(state.stretch);
  state.stretch = STRETCH_STEPS[(index + 1) % STRETCH_STEPS.length]!;
  ui.stretchValue.textContent = `${state.stretch}×`;
  renderScene();
};

const toggleAerialPhoto = () => setGround(state.ground === 'photo' ? 'plan' : 'photo');
ui.groundPhoto.addEventListener('click', toggleAerialPhoto);
ui.stretch.addEventListener('click', cycleStretch);
const presetButtons = document.querySelectorAll<HTMLButtonElement>('[data-preset]');
const STRETCH_TITLE = ui.stretch.title;
/**
 * The exploded view spaces its layers evenly, so while it's open the notice says the gaps aren't
 * depths, and the depth stretch, which it ignores, stops offering a scale.
 */
const markExploded = (preset: Preset | null) => {
  const shown = explodedNoticeShown({ preset: preset ?? '', inCity: inCity() });
  // Rendered each time it shows, so the 811 link is the street's own city's.
  if (shown) ui.explodedNotice.innerHTML = explodedNoticeHtml(state.region.markout);
  ui.explodedNotice.hidden = !shown;
  ui.stretch.disabled = shown;
  ui.stretch.title = shown
    ? 'The exploded view is not drawn to scale, so depth stretch does not apply'
    : STRETCH_TITLE;
};
const markPreset = (preset: Preset) => {
  presetButtons.forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset.preset === preset)),
  );
  markExploded(preset);
};
const goTo = (preset: Preset) => {
  if (!sceneLoaded) return;
  trackEvent('view_changed', { view: preset, city: state.region.id, from_city_map: inCity() });
  arrivalPreset = preset;
  if (inCity()) return backToStreet(preset);
  // The dig check cuts the street open at real depths, which the exploded view lifts apart, so
  // it closes first (startProbing does the reverse).
  if (preset === 'exploded' && state.view.kind === 'probe')
    open({ kind: 'home' }, { focus: false });
  scene.goTo(preset);
  markPreset(preset);
};
presetButtons.forEach((button) =>
  button.addEventListener('click', () => goTo(button.dataset.preset as Preset)),
);
/* City map */

const cityMap = createCityMap(ui.city, {
  onEnter: (lngLat, zoom, bearing) => enterStreet(lngLat, zoom, bearing),
  onRegion: () => {
    if (state.view.kind === 'city') renderCard();
  },
});

// The street view levels off and zooms out before the city map fades in over it, this long per
// zoom level or quarter turn it has to cover.
const FLATTEN_MS_PER_STEP = 300;
// A view picked on the city map is eased into after it fades.
const LAND_MS = 1300;
// A new street slow to load still takes over from the city map after this long.
const ARRIVAL_WAIT_MS = 5000;

let cityShown = false;
let handingOver = false;
// A view tab pressed on the city map, to ease into once back on the street. Otherwise the
// street keeps exactly the map's view: turning or tilting on its own is disorienting.
let landIn: Preset | null = null;

function inCity() {
  return cityShown;
}

const markCityMode = (shown: boolean) => {
  cityShown = shown;
  document.body.dataset.mode = shown ? 'city' : 'street';
  presetButtons.forEach((button) =>
    button.setAttribute('aria-pressed', String(!shown && button.dataset.preset === landIn)),
  );
  markExploded(shown ? null : landIn);
};

/** Levels the street view off, then fades the city map in over it at the same spot and scale. */
const enterCity = async () => {
  if (cityShown || handingOver || !sceneLoaded) return;
  trackEvent('city_map_opened', { city: state.region.id });
  handingOver = true;
  ui.report.hidden = true;
  const here = state.address?.lngLat ?? null;
  cityMap.setCurrent(here);
  await scene.flatten(reduceMotion() ? 0 : FLATTEN_MS_PER_STEP);
  const looking: [number, number] = state.frame
    ? (state.frame.toLngLat(scene.center()) as [number, number])
    : (here ?? [-73.94, 40.73]);
  markCityMode(true);
  open({ kind: 'city' });
  try {
    await cityMap.show(looking, mapZoomFor(scene.zoom(), looking[1]), scene.bearing());
    // The card went up before the map knew which city it's showing.
    if (state.view.kind === 'city') renderCard();
  } catch (error) {
    // Most likely offline: the map's code downloads on first use. Stay on the street.
    console.error('[subsola] city map failed to load', error);
    markCityMode(false);
    open({ kind: 'home' });
  } finally {
    handingOver = false;
  }
};

/** Fades the city map away over the street, which tips down into its view. */
function revealStreet() {
  cityMap.hide();
  ui.streetLoading.hidden = true;
  const preset = landIn ?? 'above';
  markCityMode(false);
  presetButtons.forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset.preset === preset)),
  );
  if (state.view.kind === 'city') open({ kind: 'home' });
  if (landIn) scene.land(reduceMotion() ? 0 : LAND_MS, landIn);
  landIn = null;
}

/** Zoomed in to street scale on the city map: the loaded street if it's that close, else a new one. */
const enterStreet = (lngLat: [number, number], zoom: number, bearing: number) => {
  const frame = state.frame;
  const local = frame?.toLocal(lngLat);
  if (frame && local && Math.hypot(...local) <= SEARCH_RADIUS_M) {
    scene.holdAbove(frame.toLocal(lngLat), sceneZoomFor(zoom, lngLat[1]), bearing);
    return revealStreet();
  }
  void loadAddress(lngLat, { lngLat, zoom, bearing });
};

/** Back to the loaded street the same way as zooming in: the city map flies there first. */
const backToStreet = (preset: Preset | null = null) => {
  landIn = preset;
  if (state.address) cityMap.flyTo(state.address.lngLat);
};

// Turn: whether a plain drag turns the street instead of moving it, a switch so turning is found.
let dragMode: DragMode = readDragMode(localStorage);
const dragTurn = byId<HTMLButtonElement>('drag-turn');
const dragHint = byId('drag-hint');
let dragHintTimer = 0;
const hideDragHint = () => {
  window.clearTimeout(dragHintTimer);
  dragHint.hidden = true;
};
const setDragMode = (mode: DragMode) => {
  dragMode = mode;
  saveDragMode(localStorage, mode);
  dragTurn.setAttribute('aria-checked', String(mode === 'rotate'));
  hideDragHint();
  if (sceneLoaded) scene.setDragMode(mode);
};
setDragMode(dragMode);
dragTurn.addEventListener('click', () => setDragMode(dragMode === 'pan' ? 'rotate' : 'pan'));

// The first plain drag that moves the street says, once, where turning is.
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
let pressed: { x: number; y: number; button: number; modified: boolean } | null = null;
const sceneElement = byId('scene');
sceneElement.addEventListener('pointerdown', (event) => {
  pressed = {
    x: event.clientX,
    y: event.clientY,
    button: event.button,
    modified: event.shiftKey || event.ctrlKey || event.altKey || event.metaKey,
  };
});
sceneElement.addEventListener('pointerup', (event) => {
  const press = pressed;
  pressed = null;
  if (!press || inCity()) return;
  const travel = Math.hypot(event.clientX - press.x, event.clientY - press.y);
  const drag = { ...press, mode: dragMode, travel, finePointer: finePointer.matches };
  if (!hintDue(localStorage, drag)) return;
  markHintSeen(localStorage);
  dragHint.hidden = false;
  dragHintTimer = window.setTimeout(hideDragHint, HINT_MS);
});

// Dragging the compass turns the map with it; a press that doesn't move resets to north.
let dialDrag: {
  center: [number, number];
  angle: number;
  start: [number, number];
  moved: boolean;
} | null = null;
let dialDragged = false;
ui.compass.addEventListener('pointerdown', (event) => {
  if (!sceneLoaded || event.button !== 0) return;
  const { left, top, width, height } = ui.compass.getBoundingClientRect();
  const center: [number, number] = [left + width / 2, top + height / 2];
  const point: [number, number] = [event.clientX, event.clientY];
  dialDrag = { center, angle: dialAngle(center, point), start: point, moved: false };
  ui.compass.setPointerCapture(event.pointerId);
});
ui.compass.addEventListener('pointermove', (event) => {
  if (!dialDrag || !sceneLoaded) return;
  const point: [number, number] = [event.clientX, event.clientY];
  if (!dialDrag.moved) {
    const travel = Math.hypot(point[0] - dialDrag.start[0], point[1] - dialDrag.start[1]);
    if (travel < DIAL_DRAG_PX) return;
    dialDrag.moved = true;
  }
  const angle = dialAngle(dialDrag.center, point);
  scene.turnOnScreen(dialTurn(dialDrag.angle, angle));
  dialDrag.angle = angle;
});
const endDialDrag = () => {
  dialDragged = dialDrag?.moved ?? false;
  dialDrag = null;
};
ui.compass.addEventListener('pointerup', endDialDrag);
ui.compass.addEventListener('pointercancel', endDialDrag);
ui.compass.addEventListener(
  'click',
  withScene((loaded) => {
    // The click that ends a drag isn't a press to reset.
    if (dialDragged) {
      dialDragged = false;
      return;
    }
    loaded.northUp();
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-rotate]').forEach((button) =>
  button.addEventListener(
    'click',
    withScene((loaded) => loaded.rotate(Number(button.dataset.rotate))),
  ),
);

/** The city being looked at: the city map's when it's up, else the loaded street's. */
const regionInView = () => (inCity() ? cityMap.region() : state.region);

// One session in ten reports type-ahead speed (docs/analytics.md, suggest_latency).
const reportsLatency = sampledSession();

const searchBox = attachSuggestions({
  form: ui.form,
  input: ui.input,
  instant: (text, limit) =>
    suggestInstant(text, regionInView(), addressIndex, limit, state.address?.lngLat),
  ask: (text, signal, limit) =>
    suggestAddresses(
      text,
      regionInView(),
      signal,
      limit,
      addressIndex ?? undefined,
      state.address?.lngLat,
    ),
  closest: (text) => suggestClosest(text, regionInView(), addressIndex),
  samples: () => sampleStreets(regionInView(), addressIndex),
  recents: createRecentSearches(browserStorage()),
  limit: () => (phone.matches ? 5 : 6),
  cities: REGIONS.map((region) => region.name),
  canLocate,
  onLocate: () => void useMyLocation('search list'),
  onIntent: () => warmSearch(),
  onPick: (row) => {
    // Which city and kind, never what was picked: the address stays on the device.
    trackEvent('suggestion_picked', {
      city: row.region.id,
      ...(row.corner && { corner: true }),
      ...(row.kind && { kind: row.kind }),
      ...(row.recent && { recent: true }),
    });
    // A recent corner keeps only its name, and searching the name finds the corner again. A row
    // saying the place isn't covered searches the text, which ends in the coverage message.
    void loadAddress(
      row.uncovered ? row.query : row.recent && row.kind === 'corner' ? row.line : row,
    );
    ui.input.blur();
  },
  onLatency: (ms, source) => {
    if (reportsLatency) trackEvent('suggest_latency', { bucket: latencyBucket(ms), source });
  },
  onMissLeft: (text) => trackEvent('search_miss_shape', { ...missShape(text, searchBox.found()) }),
});

/**
 * Loads the street lists typing will need, the city in view's and New York's: when the box is
 * about to be used, and once the browser is idle after the first street. Never on page load,
 * before the scene is up: an iPhone reloads a tab that grows past its memory budget.
 */
function warmSearch() {
  if (!addressIndex) return;
  void addressIndex.warm([...new Set([regionInView().id, NYC.id])]).then(() => searchBox.refresh());
}

let warmedWhenIdle = false;

/** After the first street is up, the street lists load in the browser's spare time. */
function warmSearchWhenIdle() {
  if (warmedWhenIdle) return;
  warmedWhenIdle = true;
  if ('requestIdleCallback' in window) requestIdleCallback(warmSearch, { timeout: 4000 });
  else setTimeout(warmSearch, 2000);
}

ui.form.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = ui.input.value.trim();
  // How the type-ahead fared on this text, for the miss's shape if the search finds nothing.
  typedFound = searchBox.found();
  if (text) void loadAddress(text);
  ui.input.blur();
});

// Only where the browser can ask: geolocation needs a secure page, which subsola.com always is.
// A page whose Permissions-Policy withholds it (public/_headers) would refuse every tap, so the
// button and the search list's row stay hidden there; browsers without the check go by the
// header being right. A declaration, so the search box set up above can ask it.
function canLocate() {
  const policy = (document as { featurePolicy?: { allowsFeature: (feature: string) => boolean } })
    .featurePolicy;
  return (
    'geolocation' in navigator &&
    window.isSecureContext &&
    policy?.allowsFeature('geolocation') !== false
  );
}
if (canLocate()) ui.locate.hidden = false;

/** The button in the box and the search list's first row both land here. */
const useMyLocation = async (from: 'button' | 'search list') => {
  if (ui.locate.getAttribute('aria-busy') === 'true') return;
  // The button pulses while the phone finds its fix, whichever way this was asked.
  ui.locate.setAttribute('aria-busy', 'true');
  const outcome = await locate(navigator.geolocation, regionAt);
  ui.locate.removeAttribute('aria-busy');
  trackEvent('location_asked', { from, outcome: outcome.kind });
  // A miss card replaces whatever street was still loading, as a typed search's miss does, so
  // the opening street can't land over it.
  if (outcome.kind !== 'found') controller?.abort();
  const backTo = state.address ? firstLine(state.address.label) : null;
  const source = searchSource(false, undefined, true);
  switch (outcome.kind) {
    case 'found':
      return void loadAddress(outcome.lngLat, undefined, undefined, true);
    case 'outside':
      return showCoverageMiss({ kind: 'here-outside' }, backTo, source);
    case 'rough':
      return showCoverageMiss(
        { kind: 'location-rough', accuracyM: outcome.accuracyM },
        backTo,
        source,
      );
    case 'denied':
    case 'unavailable':
      return showCoverageMiss(
        { kind: 'location-off', denied: outcome.kind === 'denied' },
        backTo,
        source,
      );
  }
};
ui.locate.addEventListener('click', () => void useMyLocation('button'));

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /INPUT|TEXTAREA/.test(target.tagName));

document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    ui.input.focus();
    return;
  }
  if (event.key === 'Escape') {
    if (!ui.explainer.hidden) return closeExplainer();
    if (isTyping(event.target)) return ui.input.blur();
    if (!ui.report.hidden) return closeReport();
    if (inCity()) return backToStreet();
    return open({ kind: 'home' });
  }
  if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
  if (!ui.report.hidden) return;
  if (event.key === '?') return ui.explainer.hidden ? openExplainer('keyboard') : closeExplainer();
  const key = event.key.toLowerCase();
  if (key === '5') return inCity() ? backToStreet() : void enterCity();
  // The street view's keys would act on a scene nobody can see, or one still loading.
  if (inCity() || !sceneLoaded) return;
  if (key === 'd') startProbing();
  if (key === 'q') scene.rotate(-45);
  if (key === 'e') scene.rotate(45);
  if (key === 'n') scene.northUp();
  if (key === 't') setDragMode(dragMode === 'pan' ? 'rotate' : 'pan');
  if (key === '1') goTo('above');
  if (key === '2') goTo('angled');
  if (key === '4') toggleAerialPhoto();
  if (key === '6') goTo('exploded');
});

// Dev-only handle for poking at the scene from the console.
if (import.meta.env.DEV)
  Object.assign(window, {
    subsola: {
      get scene() {
        return scene;
      },
      state,
      cityMap,
      sheet,
    },
  });

if (new URLSearchParams(location.search).has('debug'))
  void import('./ui/debug').then(({ showDebugPanel }) =>
    showDebugPanel(() => ({
      'cells loaded': loadedCells.size,
      'cells loading': cellsLoading,
      'cell limit': maxBuiltCells(),
      'in-app browser': inApp ? 'yes' : 'no',
      'city data': dataSource,
      gpu: gpuName(),
      'reduced motion': reduceMotion() ? 'yes (no flow animation)' : 'no',
      'permit records': state.permitGroups.reduce((sum, group) => sum + group.properties.count, 0),
      assets: state.assets.length,
    })),
  );

const shared = readSharedView(location.search);
state.since = shared.since;
// "Finding the street" goes up at once, while the address is looked up.
renderCard();
// The server fills this in for a visitor near another covered city (functions/index.ts).
const startNearYou =
  document.querySelector<HTMLMetaElement>('meta[name="subsola-start"]')?.content.trim() || null;
const opening = shared.address ?? startNearYou ?? DEFAULT_ADDRESS;

/**
 * Someone who allowed location on an earlier visit opens on the street they're on, as a maps
 * app does, unless a link or an address brought them. Without a yes, or with a slow or rough
 * fix or one outside the covered cities, it opens the usual street with no prompt and no miss
 * card: they didn't ask this time. A good fix with no address near it says so, as a tap does.
 */
const openHere = async () => {
  if (shared.address || !canLocate() || !(await locationAllowed(navigator.permissions)))
    return false;
  const outcome = await locate(navigator.geolocation, regionAt, OPENING_WAIT_MS);
  trackEvent('location_asked', { from: 'opening', outcome: outcome.kind });
  if (outcome.kind !== 'found') return false;
  void loadAddress(outcome.lngLat, undefined, shared, true);
  return true;
};
void openHere().then((opened) => {
  if (!opened) void loadAddress(opening, undefined, shared);
});
