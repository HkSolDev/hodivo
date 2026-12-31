// Finds the document in a photo, on the device. Loaded only when asked for.
import { makeCanvas } from './canvas';
import { boundsOf } from './crop-rect';
import { loadPhoto } from './load-photo';

export async function findDocument(file: File) {
  // The default detector only: scanic's "ml" one downloads a model from a CDN.
  const { scanDocument } = await import('scanic');
  const bitmap = await loadPhoto(file);
  try {
    // A smaller copy is enough to find edges and saves memory on phones.
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const { canvas, context } = makeCanvas(
      Math.round(bitmap.width * scale),
      Math.round(bitmap.height * scale),
    );
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // Pixels rather than the canvas, which also works inside a worker.
    const { success, isValid, corners } = await scanDocument(
      context.getImageData(0, 0, canvas.width, canvas.height),
    );
    const rect =
      // isValid false means scanic itself calls it only a guess.
      success && isValid !== false && corners
        ? boundsOf(Object.values(corners), canvas.width, canvas.height)
        : null;
    canvas.width = 0;
    return rect;
  } finally {
    bitmap.close();
  }
}
