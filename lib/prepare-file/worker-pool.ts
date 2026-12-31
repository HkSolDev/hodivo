// Runs one job per photo in a few workers, or one at a time on the page if that fails.
import { pickWorkers, runPool } from './pool';

export function deviceWorkers() {
  if (typeof OffscreenCanvas === 'undefined') return 0;
  return pickWorkers({
    cores: navigator.hardwareConcurrency || 2,
    memory: (navigator as { deviceMemory?: number }).deviceMemory,
    touch: matchMedia('(pointer: coarse)').matches,
  });
}

function ask<Job, Result>(worker: Worker, job: Job, signal: AbortSignal) {
  return new Promise<Result>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    const done = () => signal.removeEventListener('abort', stop);
    worker.onmessage = ({ data }) => {
      done();
      if ('error' in data) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = (event) => {
      done();
      reject(new Error(event.message));
    };
    worker.postMessage(job);
  });
}

export async function runInWorkers<Job, Result>(
  jobs: Job[],
  {
    count,
    createWorker,
    onPage,
    signal,
  }: {
    count: number;
    createWorker: () => Worker;
    onPage: (job: Job, signal: AbortSignal) => Promise<Result>;
    signal: AbortSignal;
  },
) {
  const workers: Worker[] = [];
  // One failure stops the rest, so nothing keeps running or waiting.
  const batch = new AbortController();
  const cancel = () => batch.abort(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, { once: true });
  // One retry path: whatever a worker cannot do is done on the page, one by one.
  let pageQueue: Promise<unknown> = Promise.resolve();
  const fallback = (job: Job) => {
    const next = pageQueue.then(() => onPage(job, batch.signal));
    pageQueue = next.catch(() => {});
    return next;
  };
  try {
    return await runPool(jobs, Math.max(1, count), async (job, slot) => {
      batch.signal.throwIfAborted();
      if (!count) return fallback(job);
      try {
        workers[slot] ??= createWorker();
        return await ask<Job, Result>(workers[slot], job, batch.signal);
      } catch (error) {
        batch.signal.throwIfAborted();
        console.warn('A worker could not finish a photo.', error);
        return fallback(job);
      }
    });
  } catch (error) {
    batch.abort(error);
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    for (const worker of workers) worker?.terminate();
  }
}
