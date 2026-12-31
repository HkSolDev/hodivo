// Finds and cuts one photo. Runs on the page or inside a worker.
import { findDocument } from './auto-crop';
import { cutPhoto } from './crop';

export async function cropDocument(file: File) {
  const rect = await findDocument(file);
  return rect ? { rect, blob: await cutPhoto(file, rect) } : null;
}
