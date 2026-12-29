import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { buildResultSchema, type BuildResult, type BuildTask } from './buildTasks';
import type { TaskRunner } from './taskPool';

const workerPath = fileURLToPath(new URL('./buildWorker.ts', import.meta.url));

const replySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), result: buildResultSchema }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export interface BuildWorker {
  run: TaskRunner<BuildTask, BuildResult>;
  stop: () => void;
}

/**
 * A child process running buildWorker.ts, one task at a time. Each has its own heap, so a city's
 * peak memory is its own and a crash names the task it took down. The child inherits tsx's
 * loader from this process's execArgv, and its stdout and stderr.
 */
export const startBuildWorker = (): BuildWorker => {
  const child = fork(workerPath, [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  let pending: { resolve: (result: BuildResult) => void; reject: (error: Error) => void } | null =
    null;
  let stopping = false;

  child.on('message', (message: unknown) => {
    const waiting = pending;
    pending = null;
    if (!waiting) return;
    const reply = replySchema.safeParse(message);
    if (!reply.success)
      waiting.reject(new Error(`Unreadable reply from build worker: ${reply.error}`));
    else if (reply.data.ok) waiting.resolve(reply.data.result);
    else waiting.reject(new Error(`Build worker failed: ${reply.data.error}`));
  });
  child.on('exit', (code, signal) => {
    const waiting = pending;
    pending = null;
    if (stopping && !waiting) return;
    // A worker that dies mid-task, out of memory say, would otherwise leave the build waiting.
    waiting?.reject(new Error(`Build worker exited (code ${code}, signal ${signal}) mid-task`));
  });

  return {
    run: (task) =>
      new Promise((resolve, reject) => {
        if (pending) throw new Error('Build worker is already running a task');
        pending = { resolve, reject };
        child.send(task, (error) => {
          if (error) reject(error);
        });
      }),
    stop: () => {
      stopping = true;
      if (child.connected) child.disconnect();
      else child.kill();
    },
  };
};
