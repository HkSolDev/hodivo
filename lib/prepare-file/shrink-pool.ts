// Shrinks many photos in workers, or one at a time on the page if that fails.
import { pickWorkers, runPool } from './pool';
import { shrink, type ShrinkJob, type Shrunk } from './shrink';

function workerCount(maximumKB: number) {
  // The extra encoder used up to 30 KB loads a page script, which workers cannot.
  if (typeof OffscreenCanvas === 'undefined' || maximumKB <= 30) return 0;
  return pickWorkers({
    cores: navigator.hardwareConcurrency || 2,
    memory: (navigator as { deviceMemory?: number }).deviceMemory,
    touch: matchMedia('(pointer: coarse)').matches,
  });
}

function ask(worker: Worker, job: ShrinkJob, signal: AbortSignal) {
  return new Promise<Shrunk>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    const done = () => signal.removeEventListener('abort', stop);
    worker.onmessage = ({ data }) => {
      done();
      if (data.result) resolve(data.result);
      else reject(new Error(data.error));
    };
    worker.onerror = (event) => {
      done();
      reject(new Error(event.message));
    };
    worker.postMessage(job);
  });
}

async function onPage(job: ShrinkJob, signal: AbortSignal) {
  signal.throwIfAborted();
  try {
    return await shrink(job, signal);
  } catch (error) {
    signal.throwIfAborted();
    console.error(error);
    throw new RangeError(
      `Could not prepare ${job.file.name}. It may be too large: untick “Keep original width and height”, or remove it.`,
    );
  }
}

export async function shrinkMany(jobs: ShrinkJob[], signal: AbortSignal) {
  const count = jobs.length ? workerCount(jobs[0].maximumKB) : 0;
  const workers: Worker[] = [];
  // One failure stops the rest, so nothing keeps running or waiting.
  const batch = new AbortController();
  const cancel = () => batch.abort(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, { once: true });
  // One retry path: whatever a worker cannot do is done on the page, one by one.
  let pageQueue: Promise<unknown> = Promise.resolve();
  const fallback = (job: ShrinkJob) => {
    const next = pageQueue.then(() => onPage(job, batch.signal));
    pageQueue = next.catch(() => {});
    return next;
  };
  try {
    return await runPool(jobs, Math.max(1, count), async (job, slot) => {
      batch.signal.throwIfAborted();
      if (!count) return fallback(job);
      try {
        workers[slot] ??= new Worker(
          new URL('./shrink.worker.ts', import.meta.url),
        );
        return await ask(workers[slot], job, batch.signal);
      } catch (error) {
        batch.signal.throwIfAborted();
        console.warn('Worker could not shrink a photo.', error);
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
