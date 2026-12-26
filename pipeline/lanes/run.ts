/**
 * Calibrates a city's lanes from its own measured cuts and writes src/scene/lanes/<city>.json,
 * which the app reads. Review the printed table and the diff before committing it.
 *
 *   pnpm calibrate-lanes nyc            uses the cached download in data/raw/lanes/<city>
 *   pnpm calibrate-lanes nyc --refresh  downloads again
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { calibrate, type CalibrateOptions, type CutObservation } from './calibrate';
import * as nyc from './nyc';

interface CityAdapter {
  SOURCES: { name: string; url: string }[];
  currentPlacement: CalibrateOptions['current'];
  /** Which observations the rule is fit on; the rest are reported as a check. */
  fitOn?: CalibrateOptions['fitOn'];
  observations: (
    refresh: boolean,
  ) => Promise<{ cuts: CutObservation[]; counts: Record<string, number> }>;
}
// A new city adds an adapter with these three exports and a line here.
const ADAPTERS: Record<string, CityAdapter> = { nyc };

const city = process.argv[2] ?? '';
const adapter = ADAPTERS[city];
if (!adapter)
  throw new Error(`usage: pnpm calibrate-lanes <${Object.keys(ADAPTERS).join('|')}> [--refresh]`);

const { cuts, counts } = await adapter.observations(process.argv.includes('--refresh'));
console.table(counts);
const today = new Date().toISOString().slice(0, 10);
const calibration = calibrate(city, cuts, {
  current: adapter.currentPlacement,
  fitOn: adapter.fitOn,
  // The latest six years grade rules fit on everything before them.
  testFromYear: Math.max(...cuts.map((cut) => cut.year)) - 5,
  generated: today,
  sources: adapter.SOURCES.map((source) => ({ ...source, retrieved: today })),
});
console.table(
  Object.values(calibration.utilities).map((u) => ({
    utility: u!.utility,
    cuts: u!.n,
    'median ft': Math.round(u!.medianFromCurbM / 0.3048),
    share: u!.shareOfHalfWidth,
    'miss today m': u!.holdout.errorCurrentM,
    'miss share m': u!.holdout.errorShareM,
    adopt: u!.adopt,
  })),
);
for (const u of Object.values(calibration.utilities))
  console.log(
    `${u!.utility}: ${u!.reason} Side: ${JSON.stringify(u!.preferredSide)} from ${JSON.stringify(u!.sides)}. Check: ${JSON.stringify(u!.byFinding)}`,
  );
const dir = join('src', 'scene', 'lanes');
await mkdir(dir, { recursive: true });
await writeFile(join(dir, `${city}.json`), `${JSON.stringify(calibration, null, 1)}\n`);
console.log(`wrote ${join(dir, `${city}.json`)}`);
