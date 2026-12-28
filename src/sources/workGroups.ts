import type { Feature, Geometry } from 'geojson';
import {
  blockKey,
  classifyPermit,
  commonRecordFields,
  placePermitRow,
  type DatasetRow,
} from './permits';
import { byPermitDayDesc, permitDay } from './permitDay';
import type { BlockLocator } from './streets';
import { classifyWork, type WorkGroupProperties, type WorkRecord } from './work';

const yearOf = (record: WorkRecord) => {
  const day = permitDay(record);
  return day ? Number(day.slice(0, 4)) : null;
};

/**
 * Groups NYC's non-utility street work by block, every kind together, placed the way utility
 * permits are. Rows that are utility work, or not street work at all, are skipped.
 */
export const groupWork = (
  rows: DatasetRow[],
  locateBlock: BlockLocator,
  keep: (geometry: Geometry) => boolean = () => true,
): Feature<Geometry, WorkGroupProperties>[] => {
  const groups = new Map<
    string,
    { geometry: Geometry; surveyed: boolean; records: WorkRecord[] }
  >();
  for (const { row, dataset } of rows) {
    if (classifyPermit(row.permittypedesc, row.permitteename, row.boroughname ?? '')) continue;
    const work = classifyWork(row.permittypedesc, row.permitseriesshortdesc);
    if (!work) continue;
    const { surveyed, geometry } = placePermitRow(row, locateBlock);
    if (!geometry || !keep(geometry)) continue;
    const key = `work|${blockKey(row) ?? row.wkt ?? row.permitnumber}`;
    const group = groups.get(key) ?? { geometry, surveyed: Boolean(surveyed), records: [] };
    if (surveyed && !group.surveyed) Object.assign(group, { geometry: surveyed, surveyed: true });
    group.records.push({ ...commonRecordFields(row, dataset), work });
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, { geometry, records }]) => {
    records.sort(byPermitDayDesc);
    const years = records.map(yearOf).filter((year): year is number => year !== null);
    return {
      type: 'Feature',
      geometry,
      properties: {
        key,
        count: records.length,
        firstYear: years.length ? Math.min(...years) : null,
        lastYear: years.length ? Math.max(...years) : null,
        permits: records,
        geometryKind: geometry.type.includes('Line') ? 'segment' : 'point',
      },
    };
  });
};
