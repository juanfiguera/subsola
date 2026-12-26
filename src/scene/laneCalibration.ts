import { z } from 'zod';
import { UTILITY_KINDS, type UtilityKind } from '../utilities';

const median = z.object({ n: z.number(), medianFromCurbM: z.number() });
const compass = z.enum(['N', 'S', 'E', 'W']);
const utilitySchema = z.object({
  utility: z.enum(UTILITY_KINDS),
  n: z.number(),
  nTrain: z.number(),
  nTest: z.number(),
  years: z.tuple([z.number(), z.number()]).nullable(),
  medianFromCurbM: z.number(),
  p25FromCurbM: z.number(),
  p75FromCurbM: z.number(),
  medianHalfWidthM: z.number(),
  shareOfHalfWidth: z.number().min(0).max(1),
  holdout: z.object({
    errorCurrentM: z.number().nullable(),
    errorShareM: z.number().nullable(),
    errorFixedM: z.number().nullable(),
  }),
  byFinding: z.record(z.string(), median),
  byLane: z.record(z.string(), median),
  sides: z.partialRecord(compass, z.number()),
  preferredSide: z.object({
    eastWestStreets: z.enum(['N', 'S']).optional(),
    northSouthStreets: z.enum(['E', 'W']).optional(),
  }),
  adopt: z.boolean(),
  reason: z.string(),
});
const calibrationSchema = z.object({
  city: z.string(),
  method: z.string(),
  generated: z.string(),
  testFromYear: z.number(),
  sources: z.array(z.object({ name: z.string(), url: z.string(), retrieved: z.string() })),
  utilities: z.partialRecord(z.enum(UTILITY_KINDS), utilitySchema),
});

/**
 * A city's measured lanes: where its own records say crews cut for each utility, written by
 * `pnpm calibrate-lanes <city>` (pipeline/lanes) and read here. A utility's rule is used only
 * when the calibration adopted it; the rest stay at the city's default lanes.
 */
export type UtilityLaneCalibration = z.infer<typeof utilitySchema>;
export type LaneCalibration = z.infer<typeof calibrationSchema>;

/** Checks a calibration file written by the pipeline, so a malformed one fails loudly. */
export const parseCalibration = (value: unknown): LaneCalibration => calibrationSchema.parse(value);

/** Where a calibrated utility sits: a share of half the street's width, in from the curb. */
export interface CurbPosition {
  shareOfHalfWidth: number;
  /** Half width to assume where the block's curbs can't be read. */
  typicalHalfWidthM: number;
}

export const curbPositions = (
  calibration: LaneCalibration,
): Partial<Record<UtilityKind, CurbPosition>> =>
  Object.fromEntries(
    Object.values(calibration.utilities)
      .filter((u): u is UtilityLaneCalibration => Boolean(u?.adopt))
      .map((u) => [
        u.utility,
        { shareOfHalfWidth: u.shareOfHalfWidth, typicalHalfWidthM: u.medianHalfWidthM },
      ]),
  );
