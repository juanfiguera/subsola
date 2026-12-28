/**
 * San Diego's building permits that name gas service (a gas meter, gas piping, a gas water
 * heater): SDG&E delivers gas by main, so a building with gas fronts one. Kept out of permits.ts,
 * which the map loads lazily, so cards and the report can read it. See pipeline/sd/permits.ts.
 */

export const SD_GAS_SERVICE_TYPE = 'Building permit naming gas service';

/** Who these permits are shown as filed by: the owner or their contractor, never named. */
export const BUILDING_PERMIT_HOLDER = 'Building permit holder';

/** Whether a block's gas is known only from building permits, with no dig of its own. */
export const onlyGasService = (digs: number, permits: readonly { type: string }[]) =>
  digs === 0 &&
  permits.length > 0 &&
  permits.every((permit) => permit.type === SD_GAS_SERVICE_TYPE);
