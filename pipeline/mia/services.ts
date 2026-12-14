import type { z } from 'zod';
import type { ServiceLotRow, ServiceMaterial, ServiceSide } from '../../src/sources/services';
import { addressMatchKey } from '../../src/sources/streets';
import { everyCell } from '../placement';
import type { DcBuildTools } from '../dc/build';
import { RISK, pointLot, worseSide } from '../dc/services';
import { sdServiceSide } from '../sd/services';
import type { miaServiceSchema } from './datasets';

/**
 * WASD's service line inventory, on the EPA's template: one point per service, with the county's
 * side and the customer's side each given a material ("Non-Lead - Copper", "Non-Lead - Assumed",
 * "Unknown - Material Unknown", "Galvanized"). It lists no lead line at all in the City of Miami.
 * See docs/regions/mia.md.
 */

/**
 * One side, as San Diego's are read. WASD says how a side is known only by "Assumed": a side
 * named by its material is taken from its records, and one it assumed is not verified.
 */
export const miaServiceSide = (material: string | null | undefined): ServiceSide => {
  const side = sdServiceSide(material, null, null, null);
  const named = /^non-lead - (copper|plastic|other)$/i.test(material?.trim() ?? '');
  return { ...side, verified: side.material !== 'unknown' && named };
};

/** A whole line: both sides, the worse of the two standing for it. */
export const miaServiceLine = (
  row: Pick<z.infer<typeof miaServiceSchema>, 'LCRR_Publ_Mat' | 'LCRR_Prvt_Mat'>,
) => {
  const publicSide = miaServiceSide(row.LCRR_Publ_Mat);
  const privateSide = miaServiceSide(row.LCRR_Prvt_Mat);
  const { material } = worseSide(publicSide, privateSide);
  const basis =
    material === 'unknown'
      ? 'No information'
      : publicSide.verified && privateSide.verified
        ? 'Verified'
        : 'Suspected';
  return { material, basis, publicSide, privateSide };
};

/** The inventory by address, each keeping its worst line, only for points inside the city. */
export const buildMiaServices = async (
  readRows: DcBuildTools['readRows'],
  shards: DcBuildTools['shards'],
  inCity: (point: [number, number]) => boolean,
) => {
  const byAddress = new Map<string, ServiceLotRow>();
  const counts: Record<ServiceMaterial | 'read' | 'outside', number> = {
    read: 0,
    outside: 0,
    lead: 0,
    galvanized: 0,
    unknown: 0,
    'non-lead': 0,
  };
  for await (const raw of readRows('miaServiceLines')) {
    const row = raw as z.infer<typeof miaServiceSchema>;
    counts.read += 1;
    const at: [number, number] = [row.geometry.x, row.geometry.y];
    if (!inCity(at)) {
      counts.outside += 1;
      continue;
    }
    const { material, basis, publicSide, privateSide } = miaServiceLine(row);
    counts[material] += 1;
    const address = row.ADDRESS?.trim().replace(/\s+/g, ' ') ?? '';
    const key = addressMatchKey(address) ?? `service ${row.OBJECTID}`;
    const kept = byAddress.get(key);
    if (kept && RISK[kept.material as ServiceMaterial] >= RISK[material]) continue;
    byAddress.set(key, {
      // Unique, since the app keys lots by it. The inventory's folio is never read.
      tbbl: `service ${row.OBJECTID}`,
      address,
      material,
      record_ty: basis,
      the_geom: { type: 'MultiPolygon', coordinates: [pointLot(at)] },
      source: 'miaServiceLines',
      public_side: publicSide,
      private_side: privateSide,
    });
  }

  for (const row of byAddress.values())
    for (const [cell] of everyCell(row, row.the_geom.coordinates))
      await shards.add(cell.key, 'serviceLines', row);
  console.log(
    `miaServiceLines: ${counts.read.toLocaleString()} services, ${counts.outside.toLocaleString()} outside the city; ${counts.lead} lead, ${counts.galvanized} galvanized to replace, ${counts.unknown.toLocaleString()} unknown, ${counts['non-lead'].toLocaleString()} not lead; ${byAddress.size.toLocaleString()} addresses drawn`,
  );
  return counts;
};
