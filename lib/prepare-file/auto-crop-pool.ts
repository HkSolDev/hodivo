// Auto-crops several photos in parallel. A photo that fails is left as it is.
import { cropDocument, type CropJob } from './auto-crop-job';
import { rememberCrop } from './crop';
import { loadedModel } from './ml-model';
import { deviceWorkers, runInWorkers } from './worker-pool';

type Cut = Awaited<ReturnType<typeof cropDocument>>;

export async function cropDocuments(files: File[], signal: AbortSignal) {
  // Read once, so one batch is judged the same way throughout.
  const model = loadedModel();
  const jobs = files.map((file) => ({ file, model }));
  const cuts = await runInWorkers<CropJob, Cut>(jobs, {
    count: deviceWorkers(),
    createWorker: () =>
      new Worker(new URL('./auto-crop.worker.ts', import.meta.url)),
    onPage: async (job, stopped) => {
      stopped.throwIfAborted();
      return cropDocument(job).catch((error) => {
        console.error(error);
        return null;
      });
    },
    signal,
  });
  return files.map((file, index) => {
    const cut = cuts[index];
    return cut ? rememberCrop(file, cut.blob, cut.rect) : file;
  });
}
