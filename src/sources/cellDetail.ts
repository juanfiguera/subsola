import { z } from 'zod';
import type { Feature, Geometry } from 'geojson';
import { readGzipJson } from './gzipJson';
import { withholdSensitive } from './sensitive';
import type { PermitGroupProperties } from './permits';
import type { WorkGroupProperties } from './work';

/**
 * A format 2 cell's detail file, detail/<key>.json.gz beside the cell: each permit's purpose and
 * status, the free text only a card, the lot report or an MCP answer shows. Entries line up with
 * the cell's rows, group by group, so the file is read against the cell it was built with: the
 * cell names its detail's hash, and a detail file from another night is refused rather than
 * matched to the wrong permits.
 */

/** Where a group's purposes and statuses are, until they're read. */
export interface DetailRef {
  cell: string;
  hash: string;
}

export const detailPath = (cellKey: string) => `detail/${cellKey}.json.gz`;

// [purpose or null, index into `status` or -1]
const entry = z.tuple([z.string().nullable(), z.number().int().min(-1)]);
const entries = z.record(z.string(), z.array(entry));

export const cellDetailSchema = z.object({
  v: z.literal(2),
  key: z.string(),
  hash: z.string(),
  status: z.array(z.string()),
  permitGroups: entries.default({}),
  workGroups: entries.default({}),
});

export type CellDetail = z.infer<typeof cellDetailSchema>;

interface DetailFields {
  purpose?: string;
  status?: string;
}

interface GroupWithDetail<R extends DetailFields> {
  key: string;
  permits: R[];
}

/** cyrb53: a short hash that runs the same in the build and the browser. */
const contentHash = (text: string) => {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};

/** The detail file for a cell's groups, or null when none of its permits has either field. */
export const cellDetailOf = (
  cellKey: string,
  permitGroups: Feature<Geometry, GroupWithDetail<DetailFields>>[],
  workGroups: Feature<Geometry, GroupWithDetail<DetailFields>>[],
): CellDetail | null => {
  const statuses = new Map<string, number>();
  const status: string[] = [];
  const statusAt = (text: string | undefined) => {
    if (text === undefined) return -1;
    let at = statuses.get(text);
    if (at === undefined) statuses.set(text, (at = status.push(text) - 1));
    return at;
  };
  const entriesOf = (groups: Feature<Geometry, GroupWithDetail<DetailFields>>[]) =>
    Object.fromEntries(
      groups.flatMap(({ properties: { key, permits } }) =>
        permits.some((permit) => permit.purpose !== undefined || permit.status !== undefined)
          ? [
              [
                key,
                permits.map((permit): [string | null, number] => [
                  permit.purpose ?? null,
                  statusAt(permit.status),
                ]),
              ],
            ]
          : [],
      ),
    );
  const body = { permitGroups: entriesOf(permitGroups), workGroups: entriesOf(workGroups) };
  if (!Object.keys(body.permitGroups).length && !Object.keys(body.workGroups).length) return null;
  const hash = contentHash(JSON.stringify([status, body]));
  return { v: 2, key: cellKey, hash, status, ...body };
};

/**
 * A cell's detail file. One from another build than the cell (a cached cell, a new night's
 * detail) is fetched once more past the caches, and refused if it still doesn't match.
 */
export const fetchCellDetail = async (
  baseUrl: string,
  ref: DetailRef,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<CellDetail> => {
  const read = async (url: string) => {
    const res = await fetcher(url, { signal });
    if (!res.ok) throw new Error(`${url} returned ${res.status}`);
    return cellDetailSchema.parse(await readGzipJson(res));
  };
  const url = `${baseUrl}/${detailPath(ref.cell)}`;
  const first = await read(url);
  if (first.hash === ref.hash) return first;
  const again = await read(`${url}?build=${encodeURIComponent(ref.hash)}`);
  if (again.hash === ref.hash) return again;
  throw new Error(`${url} is from another build than its cell (${again.hash}, not ${ref.hash})`);
};

/**
 * The groups with their permits' purposes and statuses from `detail`, for those whose detail it
 * holds; every other group comes back as it was, the same object.
 */
export const withDetail = <
  P extends (PermitGroupProperties | WorkGroupProperties) & { detailIn?: DetailRef },
>(
  groups: Feature<Geometry, P>[],
  detail: CellDetail,
  list: 'permitGroups' | 'workGroups',
): Feature<Geometry, P>[] =>
  groups.map((group) => {
    const { detailIn, ...properties } = group.properties;
    if (!detailIn || detailIn.cell !== detail.key || detailIn.hash !== detail.hash) return group;
    const found = detail[list][properties.key];
    if (found && found.length !== properties.permits.length)
      throw new Error(
        `Detail for ${properties.key} lists ${found.length} permits, its cell ${properties.permits.length}`,
      );
    const statusOf = (at: number) => {
      const text = detail.status[at];
      if (text === undefined) throw new Error(`Detail for ${detail.key} has no status ${at}`);
      return text;
    };
    const permits = found
      ? properties.permits.map((permit, index) => {
          const [purpose, status] = found[index]!;
          return {
            ...permit,
            ...(purpose !== null && { purpose }),
            ...(status !== -1 && { status: statusOf(status) }),
          };
        })
      : properties.permits;
    // Purposes are new text here, so the security check runs again (sensitive.ts).
    const [filled] = withholdSensitive([{ ...group, properties: { ...properties, permits } }]);
    return filled as Feature<Geometry, P>;
  });

/** What a group keeps when its detail can't be read: its permits as they are, no longer waiting. */
export const withoutDetail = <P extends { detailIn?: DetailRef }>(
  groups: Feature<Geometry, P>[],
  ref: DetailRef,
): Feature<Geometry, P>[] =>
  groups.map((group) => {
    const { detailIn, ...properties } = group.properties;
    if (detailIn?.cell !== ref.cell || detailIn.hash !== ref.hash) return group;
    return { ...group, properties: properties as P };
  });

/** The cells whose detail files these groups still wait on. */
export const pendingDetail = (groups: { properties: { detailIn?: DetailRef } }[]): DetailRef[] => [
  ...new Map(
    groups.flatMap(({ properties: { detailIn } }) => (detailIn ? [[detailIn.cell, detailIn]] : [])),
  ).values(),
];
