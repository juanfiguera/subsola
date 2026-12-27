const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const ignore = () => undefined;

/**
 * Applies results in the order their tasks were handed in, whatever order they finish in. Cells
 * land in whatever order the network delivers them, and placement and labels depend on the order
 * blocks were merged, so merging as they landed let the same view come out differently (a San
 * Diego visual test flaked on it). A task still running `patienceMs` into its turn stops holding
 * up the ones after it; it's applied whenever it lands.
 *
 * Returns a function that queues one task; its promise settles once that task's result is applied.
 */
export const createOrderedMerge = (
  patienceMs: number,
  wait: (ms: number) => Promise<void> = sleep,
) => {
  let previous: Promise<void> = Promise.resolve();
  return <T>(task: Promise<T>, apply: (value: T) => void): Promise<void> => {
    const before = previous;
    const applied = before.then(() => task).then(apply);
    previous = Promise.race([applied.then(ignore, ignore), before.then(() => wait(patienceMs))]);
    return applied;
  };
};
