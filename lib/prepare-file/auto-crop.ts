// Finds the document in a photo, on the device. Loaded only when asked for.
import { makeCanvas } from './canvas';
import { boundsOf } from './crop-rect';
import { loadPhoto } from './load-photo';

export async function findDocument(file: File, model?: ArrayBuffer) {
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
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    // The model only ever comes as bytes: left to itself scanic uses a CDN.
    const guess =
      model &&
      (await scanDocument(pixels, {
        detector: 'ml',
        ml: { modelBytes: model },
      }).catch((error) => {
        console.warn('The auto-crop model failed.', error);
        return null;
      }));
    // When the model answers, its "no page here" is final: edge detection
    // happily finds a "page" in any picture with blocks of colour.
    // Sample pages scored 0.96 or more; a plain striped graphic scored 0.64.
    const found = guess || (await scanDocument(pixels));
    const trusted = guess ? (guess.score ?? 0) >= 0.9 : found.isValid !== false;
    const rect =
      found.success && trusted && found.corners
        ? boundsOf(Object.values(found.corners), canvas.width, canvas.height)
        : null;
    canvas.width = 0;
    return rect;
  } finally {
    bitmap.close();
  }
}
