/**
 * A build-cells worker process (see buildWorkers.ts): takes tasks from its parent one at a time
 * and answers each with its result or its error.
 */
import { buildTaskSchema, runBuildTask } from './buildTasks';

const reply = (message: unknown) =>
  new Promise<void>((resolve, reject) =>
    process.send!(message, (error: Error | null) => (error ? reject(error) : resolve())),
  );

if (!process.send) throw new Error('buildWorker.ts runs as a child of pipeline/build.ts');

process.on('message', (message: unknown) => {
  const answer = async () => {
    try {
      const result = await runBuildTask(buildTaskSchema.parse(message));
      await reply({ ok: true, result });
    } catch (error) {
      await reply({
        ok: false,
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      });
    }
  };
  answer().catch((error: unknown) => {
    // The parent is gone or the channel broke; nothing more this process can do.
    console.error(error);
    process.exit(1);
  });
});

// Parent's done with this worker.
process.on('disconnect', () => process.exit(0));
