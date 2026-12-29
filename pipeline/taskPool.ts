/** Runs one task somewhere: in this process, or in a worker process. */
export type TaskRunner<T, R> = (task: T) => Promise<R>;

/**
 * Runs tasks on a fixed set of runners, each taking the next task in line as it frees up. A
 * finished task can queue more (`onResult`), which go to the back of the line. Resolves when the
 * line is empty and every runner idle; rejects on the first failure, leaving the others to finish
 * or be stopped by the caller.
 */
export const runTasks = <T, R>(
  tasks: T[],
  runners: TaskRunner<T, R>[],
  onResult: (task: T, result: R) => T[],
): Promise<void> =>
  new Promise((resolve, reject) => {
    if (!runners.length) throw new Error('runTasks needs at least one runner');
    const queue = [...tasks];
    const idle = [...runners];
    let running = 0;
    let failed = false;
    const fail = (error: unknown) => {
      failed = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    const pump = () => {
      if (failed) return;
      while (idle.length && queue.length) {
        const runner = idle.shift()!;
        const task = queue.shift()!;
        running += 1;
        runner(task).then((result) => {
          if (failed) return;
          running -= 1;
          idle.push(runner);
          try {
            queue.push(...onResult(task, result));
          } catch (error) {
            fail(error);
            return;
          }
          pump();
        }, fail);
      }
      if (!running && !queue.length) resolve();
    };
    pump();
  });
