/**
 * How the scene runs on a real device, measured for a few seconds after a street loads
 * (main.ts sends it as frames_sampled). Frame rate alone would mislead here: the scene only draws
 * when something changes, and the flow bands draw at 30 a second on purpose. So it measures two
 * things that don't depend on how often it draws:
 * - draw time: from the start to the end of each scene draw, the CPU side of it;
 * - stalls: the share of animation frames that came more than STALL_MS after the one before,
 *   which is what a person sees as stutter, whatever caused it (a draw, labels, a parse).
 */

export const STALL_MS = 50;

export interface FrameSummary {
  /** Scene draws in the window. */
  draws: number;
  drawMsMedian: number | null;
  drawMsP90: number | null;
  /** Percent of frame gaps over STALL_MS, rounded. */
  stallPct: number | null;
}

/** The value at fraction `p` of the sorted values, nearest rank. */
const rank = (sorted: number[], p: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]! : null;

const round1 = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);

export const summarizeFrames = (drawMs: number[], frameGapsMs: number[]): FrameSummary => {
  const draws = [...drawMs].sort((a, b) => a - b);
  return {
    draws: draws.length,
    drawMsMedian: round1(rank(draws, 0.5)),
    drawMsP90: round1(rank(draws, 0.9)),
    stallPct: frameGapsMs.length
      ? Math.round((100 * frameGapsMs.filter((gap) => gap > STALL_MS).length) / frameGapsMs.length)
      : null,
  };
};

/**
 * The kind of GPU, from the browser's renderer name: coarse on purpose, enough to tell a phone
 * from a laptop from software drawing, not to tell devices apart.
 */
export const gpuClass = (renderer: string) => {
  const name = renderer.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|basic render|software/.test(name)) return 'software';
  if (name.includes('none')) return 'none';
  for (const vendor of ['apple', 'adreno', 'mali', 'powervr', 'nvidia', 'intel', 'amd', 'radeon'])
    if (name.includes(vendor)) return vendor === 'radeon' ? 'amd' : vendor;
  return 'other';
};
