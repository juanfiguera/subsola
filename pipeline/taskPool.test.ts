import { describe, expect, it } from 'vitest';
import { runTasks, type TaskRunner } from './taskPool';

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('runTasks', () => {
  it('runs every task, follow-ups included, no more at once than there are runners', async () => {
    let running = 0;
    let most = 0;
    const done: string[] = [];
    const runner: TaskRunner<string, string> = async (task) => {
      running += 1;
      most = Math.max(most, running);
      await later(task.length);
      running -= 1;
      done.push(task);
      return task;
    };
    await runTasks(['a', 'bb', 'ccc', 'dddd'], [runner, runner], (task) =>
      task.length < 3 && !task.endsWith('!') ? [`${task}!`] : [],
    );
    expect(done.sort()).toEqual(['a', 'a!', 'bb', 'bb!', 'ccc', 'dddd']);
    expect(most).toBe(2);
  });

  it('starts tasks in the order given', async () => {
    const started: number[] = [];
    const runner: TaskRunner<number, null> = async (task) => {
      started.push(task);
      await later(1);
      return null;
    };
    await runTasks([1, 2, 3, 4, 5], [runner], () => []);
    expect(started).toEqual([1, 2, 3, 4, 5]);
  });

  it('resolves at once with nothing to do', async () => {
    await expect(runTasks([], [async () => null], () => [])).resolves.toBeUndefined();
  });

  it('fails when a task fails', async () => {
    const runner: TaskRunner<number, number> = async (task) => {
      if (task === 2) throw new Error('task 2 broke');
      return task;
    };
    await expect(runTasks([1, 2, 3], [runner], () => [])).rejects.toThrow('task 2 broke');
  });

  it('fails when handling a result fails', async () => {
    await expect(
      runTasks([1], [async (task: number) => task], () => {
        throw new Error('bad result');
      }),
    ).rejects.toThrow('bad result');
  });
});
