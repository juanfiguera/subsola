import { describe, expect, it } from 'vitest';
import { createOrderedMerge } from './orderedMerge';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('createOrderedMerge', () => {
  it('applies results in the order they were queued, whatever order they land in', async () => {
    const merge = createOrderedMerge(1_000);
    const tasks = [deferred<string>(), deferred<string>(), deferred<string>()];
    const applied: string[] = [];
    const done = tasks.map((task) => merge(task.promise, (value) => applied.push(value)));
    tasks[2]!.resolve('c');
    tasks[1]!.resolve('b');
    await flush();
    expect(applied).toEqual([]);
    tasks[0]!.resolve('a');
    await Promise.all(done);
    expect(applied).toEqual(['a', 'b', 'c']);
  });

  it('stops waiting on a task that runs past its patience, and applies it when it lands', async () => {
    const patience = deferred<void>();
    const merge = createOrderedMerge(3_000, () => patience.promise);
    const slow = deferred<string>();
    const applied: string[] = [];
    const slowDone = merge(slow.promise, (value) => applied.push(value));
    const fastDone = merge(Promise.resolve('fast'), (value) => applied.push(value));
    await flush();
    expect(applied).toEqual([]);
    patience.resolve();
    await fastDone;
    expect(applied).toEqual(['fast']);
    slow.resolve('slow');
    await slowDone;
    expect(applied).toEqual(['fast', 'slow']);
  });

  it('lets a failed task pass its turn on, reporting the failure to its own caller', async () => {
    const merge = createOrderedMerge(1_000);
    const applied: string[] = [];
    const failed = merge(Promise.reject(new Error('offline')), () => applied.push('never'));
    const next = merge(Promise.resolve('next'), (value) => applied.push(value));
    await expect(failed).rejects.toThrow('offline');
    await next;
    expect(applied).toEqual(['next']);
  });
});
