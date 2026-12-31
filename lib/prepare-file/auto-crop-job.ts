// Finds and cuts one photo. Runs on the page or inside a worker.
import { findDocument } from './auto-crop';
import { cutPhoto } from './crop';

export type CropJob = { file: File; model?: ArrayBuffer };

export async function cropDocument({ file, model }: CropJob) {
  const rect = await findDocument(file, model);
  return rect ? { rect, blob: await cutPhoto(file, rect) } : null;
}
