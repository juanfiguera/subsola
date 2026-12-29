import type { GridCell } from '../../src/grid';
import { cellUrl, fetchOk, readCell, type CellData } from '../../src/sources/cells';
import {
  detailPath,
  fetchCellDetail,
  pendingDetail,
  withDetail,
  withoutDetail,
} from '../../src/sources/cellDetail';

/** What to keep of each cell; the rest is dropped as soon as the cell is read. */
export type CellFilter = (cell: CellData) => CellData;

export interface CellLoadDeps {
  cellsUrl: string;
  /** How long each file gets, counted from when it is asked for. */
  timeoutMs: number;
  fetcher?: typeof fetch;
}

/** Runs the tasks given to it one at a time, in the order they were given. */
export const oneAtATime = () => {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = last.then(task);
    last = run.catch(() => undefined);
    return run;
  };
};

/**
 * A file with its body already read. Every file is asked for at once and the Workers runtime
 * keeps six connections open, queueing the rest; a body left unread while it waits its turn to
 * be parsed would hold its connection, and the runtime cancels connections it sees stalled.
 * The bytes are gzipped, a fraction of the parsed cell.
 */
const download = async (
  url: string,
  { timeoutMs, fetcher = fetch }: CellLoadDeps,
  { mustBeOk }: { mustBeOk: boolean },
): Promise<Response> => {
  const signal = AbortSignal.timeout(timeoutMs);
  const res = mustBeOk ? await fetchOk(url, signal, fetcher) : await fetcher(url, { signal });
  return new Response(await res.arrayBuffer(), { status: res.status });
};

/**
 * A cell read and trimmed by `filter` when its turn comes. Its bytes live only in this call, so
 * they go once it is read rather than when the whole load ends.
 */
const readKept = async (
  file: Promise<Response>,
  cell: GridCell,
  filter: CellFilter,
  turn: ReturnType<typeof oneAtATime>,
): Promise<CellData> => {
  const res = await file;
  // Filtered inside the turn, so the next cell isn't parsed while this one is still whole.
  return turn(async () => filter(await readCell(res, cell)));
};

/**
 * A cell as `filter` keeps it, with the purposes and statuses of the blocks it kept read from the
 * cell's detail file (cellDetail.ts) when `detail` asks for them. The detail file is asked for
 * with the cell rather than after it: its name is the cell's, only its hash waits on the cell. A
 * format 1 cell has none, and the 404 is dropped unread. A detail file that fails is logged and
 * the permits go without; the cell still counts as loaded.
 */
const loadCell = async (
  deps: CellLoadDeps,
  cell: GridCell,
  filter: CellFilter,
  detail: boolean,
  turn: ReturnType<typeof oneAtATime>,
): Promise<CellData> => {
  const keptTask = readKept(
    download(cellUrl(deps.cellsUrl, cell), deps, { mustBeOk: true }),
    cell,
    filter,
    turn,
  );
  const detailUrl = `${deps.cellsUrl}/${detailPath(cell.key)}`;
  const detailFile = detail ? download(detailUrl, deps, { mustBeOk: false }) : null;
  // Awaited only when the kept permits wait on it; a failure then is caught below.
  detailFile?.catch(() => undefined);
  const kept = await keptTask;
  const [ref] = detailFile ? pendingDetail([...kept.permitGroups, ...kept.workGroups]) : [];
  if (!ref || !detailFile) return kept;
  const fetcher = deps.fetcher ?? fetch;
  // The file already asked for answers the first read; a retry past the caches goes out anew.
  const served: typeof fetch = (input, init) =>
    String(input) === detailUrl ? detailFile : fetcher(input, init);
  try {
    const read = await fetchCellDetail(
      deps.cellsUrl,
      ref,
      AbortSignal.timeout(deps.timeoutMs),
      served,
    );
    return {
      ...kept,
      permitGroups: withDetail(kept.permitGroups, read, 'permitGroups'),
      workGroups: withDetail(kept.workGroups, read, 'workGroups'),
    };
  } catch (error) {
    console.error(`[subsola mcp] detail for cell ${cell.key} failed`, String(error));
    return {
      ...kept,
      permitGroups: withoutDetail(kept.permitGroups, ref),
      workGroups: withoutDetail(kept.workGroups, ref),
    };
  }
};

/**
 * The cells, every file asked for at once but parsed one at a time as they land: a Worker has
 * 128 MB and a dense Manhattan cell is about 14 MB of JSON, so two parsed together came near the
 * limit. Loaded cells come back in the order asked, whatever order they landed in.
 */
export const loadCells = async (
  deps: CellLoadDeps,
  cells: GridCell[],
  filter: CellFilter,
  detail: boolean,
): Promise<{ loaded: CellData[]; failed: number }> => {
  const turn = oneAtATime();
  const settled = await Promise.allSettled(
    cells.map((cell) => loadCell(deps, cell, filter, detail, turn)),
  );
  const loaded = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  return { loaded, failed: settled.length - loaded.length };
};
