import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Feature, Geometry, Position } from 'geojson';
import { placeStreet, type StreetRecords } from '../street';
import { regionAt } from '../regions';
import { useDepthStandards } from '../depth';
import { createFrame } from './local';
import { gridCellOf } from '../grid';
import { mergeBy } from '../tiles';
import { groupKey, streetKey } from '../sources/merge';
import { createOrderedMerge } from '../orderedMerge';
import type { PermitGroupProperties } from '../sources/permits';
import type { StreetSegment } from '../sources/streets';

/**
 * The golden records (placement.golden.test.ts) cut back into the cells they came from, loaded as
 * the app loads them with the cells landing in different orders. Placement depends on the order
 * blocks were merged, so merging in the order the cells were asked for is what keeps the street
 * the same however the network delivers them.
 */
const ADDRESS: [number, number] = [-73.99055, 40.7369];
const RECORDS = new URL('./testdata/nyc-union-square-records.json.gz', import.meta.url);

interface Cell {
  key: string;
  permitGroups: Feature<Geometry, PermitGroupProperties>[];
  streets: StreetSegment[];
}

const firstPoint = (geometry: Geometry): Position => {
  const coordinates = (geometry as { coordinates: unknown }).coordinates;
  let point: unknown = coordinates;
  while (Array.isArray(point) && Array.isArray(point[0])) point = point[0];
  return point as Position;
};

const cellsOf = (records: StreetRecords): Cell[] => {
  const cells = new Map<string, Cell>();
  const cellFor = (geometry: Geometry) => {
    const [lon, lat] = firstPoint(geometry);
    const key = gridCellOf([lon!, lat!]).key;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { key, permitGroups: [], streets: [] }));
    return cell;
  };
  for (const group of records.permitGroups) cellFor(group.geometry).permitGroups.push(group);
  for (const street of records.streets) cellFor(street.geometry).streets.push(street);
  return [...cells.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
};

/** Every order to deliver four things in, and a few of a longer list. */
const ordersOf = (count: number): number[][] => {
  const identity = [...Array(count).keys()];
  return [
    identity,
    [...identity].reverse(),
    identity.map((_, i) => (i * 7 + 3) % count),
    [...identity.slice(count >> 1), ...identity.slice(0, count >> 1)],
  ].filter((order) => new Set(order).size === count);
};

const place = (records: StreetRecords, merged: Pick<StreetRecords, 'permitGroups' | 'streets'>) =>
  JSON.stringify(
    placeStreet(createFrame(ADDRESS), { ...records, ...merged }, regionAt(ADDRESS)!.id),
  );

/** Loads the cells as the app does, delivering them in `arrival` order. */
const load = async (cells: Cell[], arrival: number[], inOrder: boolean) => {
  let merged: Pick<StreetRecords, 'permitGroups' | 'streets'> = { permitGroups: [], streets: [] };
  const apply = (cell: Cell) => {
    merged = {
      permitGroups: mergeBy(merged.permitGroups, cell.permitGroups, groupKey),
      streets: mergeBy(merged.streets, cell.streets, streetKey),
    };
  };
  const releases: (() => void)[] = [];
  const downloads = cells.map(
    (cell) => new Promise<Cell>((resolve) => releases.push(() => resolve(cell))),
  );
  const mergeInOrder = createOrderedMerge(60_000);
  const done = downloads.map((download) =>
    inOrder ? mergeInOrder(download, apply) : download.then(apply),
  );
  for (const index of arrival) {
    releases[index]!();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  await Promise.all(done);
  return merged;
};

describe('cells landing in any order', () => {
  const records = JSON.parse(gunzipSync(readFileSync(RECORDS)).toString()) as StreetRecords;
  const cells = cellsOf(records);
  useDepthStandards(regionAt(ADDRESS)!.depths);

  it('come from more than one cell, or the test would prove nothing', () => {
    expect(cells.length).toBeGreaterThan(2);
  });

  it('place the same lines when merged in the order they were asked for', async () => {
    const orders = ordersOf(cells.length);
    const placed = await Promise.all(
      orders.map(async (order) => place(records, await load(cells, order, true))),
    );
    for (const result of placed) expect(result === placed[0]).toBe(true);
  });

  // Shows the test can tell: placement depends on merge order. If placement stops depending on
  // it, this can go.
  it('placed them differently when merged as they landed', async () => {
    const orders = ordersOf(cells.length);
    const placed = await Promise.all(
      orders.map(async (order) => place(records, await load(cells, order, false))),
    );
    expect(new Set(placed).size).toBeGreaterThan(1);
  });
});
