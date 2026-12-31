// Auto-crops several photos in parallel. A photo that fails is left as it is.
import { cropDocument } from './auto-crop-job';
import { rememberCrop } from './crop';
import { deviceWorkers, runInWorkers } from './worker-pool';

type Cut = Awaited<ReturnType<typeof cropDocument>>;

export async function cropDocuments(files: File[], signal: AbortSignal) {
  const cuts = await runInWorkers<File, Cut>(files, {
    count: deviceWorkers(),
    createWorker: () =>
      new Worker(new URL('./auto-crop.worker.ts', import.meta.url)),
    onPage: async (file, stopped) => {
      stopped.throwIfAborted();
      return cropDocument(file).catch((error) => {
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
