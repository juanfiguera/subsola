import { sharedService } from './hostTurns';

/**
 * Runs each host's requests from its own queue, so one slow city server never holds up another's.
 * Each host gets at most `perHost` jobs at once, the most any one server got when the whole
 * download shared a single queue, and a host that takes one query per service at a time
 * (hostTurns.ts) gets one per service on top of that. Jobs start in the order they were added,
 * except that a job for a busy service lets the next one on its host go first.
 */
export interface HostScheduler {
  /** Runs `work` once its host and service have room; settles as `work` does. */
  run: <T>(url: string, work: () => Promise<T>) => Promise<T>;
  /** Jobs added but not yet started, across every host. */
  waiting: () => number;
}

export interface HostSchedulerOptions {
  perHost: number;
  /** The key of a service that takes one job at a time, if the URL's is one. */
  serviceOf?: (url: string) => string | undefined;
}

interface Job {
  service: string | undefined;
  start: () => void;
}

interface HostState {
  running: number;
  waiting: Job[];
}

export const hostOf = (url: string): string => new URL(url).host;

export const createHostScheduler = ({
  perHost,
  serviceOf = sharedService,
}: HostSchedulerOptions): HostScheduler => {
  if (!Number.isInteger(perHost) || perHost < 1)
    throw new Error(`perHost must be a whole number of at least 1, not ${perHost}`);
  const hosts = new Map<string, HostState>();
  const busyServices = new Set<string>();
  let waitingCount = 0;

  const pump = (state: HostState) => {
    while (state.running < perHost) {
      const index = state.waiting.findIndex(
        (job) => job.service === undefined || !busyServices.has(job.service),
      );
      if (index < 0) return;
      const [job] = state.waiting.splice(index, 1);
      waitingCount -= 1;
      state.running += 1;
      if (job!.service !== undefined) busyServices.add(job!.service);
      job!.start();
    }
  };

  const run = <T>(url: string, work: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const host = hostOf(url);
      const state = hosts.get(host) ?? { running: 0, waiting: [] };
      hosts.set(host, state);
      const service = serviceOf(url);
      const start = () => {
        void (async () => {
          try {
            resolve(await work());
          } catch (error) {
            reject(error);
          } finally {
            // A failed job frees its host and service for the next one all the same.
            state.running -= 1;
            if (service !== undefined) busyServices.delete(service);
            pump(state);
          }
        })();
      };
      state.waiting.push({ service, start });
      waitingCount += 1;
      pump(state);
    });

  return { run, waiting: () => waitingCount };
};
