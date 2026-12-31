// Shrinks many photos in parallel.
import { shrink, type ShrinkJob, type Shrunk } from './shrink';
import { deviceWorkers, runInWorkers } from './worker-pool';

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

export function shrinkMany(jobs: ShrinkJob[], signal: AbortSignal) {
  return runInWorkers<ShrinkJob, Shrunk>(jobs, {
    // The extra encoder used up to 30 KB loads a page script, which workers cannot.
    count: jobs[0]?.maximumKB <= 30 ? 0 : deviceWorkers(),
    createWorker: () =>
      new Worker(new URL('./shrink.worker.ts', import.meta.url)),
    onPage,
    signal,
  });
}
