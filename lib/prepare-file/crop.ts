// Makes the cropped copy of a photo and remembers the original for Reset.
import { jpegBlob, makeCanvas } from './canvas';
import { FULL, toPixels, type Rect } from './crop-rect';
import { loadPhoto } from './load-photo';

// Phones cannot draw canvases much larger than this.
const MOST_PIXELS = 16_000_000;

const crops = new WeakMap<File, { original: File; rect: Rect }>();

export const cropOf = (file: File) =>
  crops.get(file) ?? { original: file, rect: FULL };

export const isCropped = (file: File) => crops.has(file);

/** The kept part of a photo as a JPG. Runs on the page or inside a worker. */
export async function cutPhoto(original: File, rect: Rect) {
  const bitmap = await loadPhoto(original);
  try {
    const { x, y, width, height } = toPixels(rect, bitmap.width, bitmap.height);
    const scale = Math.min(1, Math.sqrt(MOST_PIXELS / (width * height)));
    const { canvas, context } = makeCanvas(
      Math.round(width * scale),
      Math.round(height * scale),
    );
    // JPG has no transparency; without this, clear areas would turn black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      bitmap,
      x,
      y,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const blob = await jpegBlob(canvas, 0.95);
    canvas.width = 0;
    return blob;
  } finally {
    bitmap.close();
  }
}

/** Wraps a cut as a new file and remembers where it came from. */
export function rememberCrop(original: File, blob: Blob, rect: Rect) {
  const name = original.name.replace(/\.[^.]*$/, '') + '.jpg';
  const cropped = new File([blob], name, { type: 'image/jpeg' });
  crops.set(cropped, { original, rect });
  return cropped;
}

/** Always cuts from the original, so cropping again never loses more quality. */
export async function cropFile(file: File, rect: Rect) {
  const { original } = cropOf(file);
  const whole =
    rect.left === 0 && rect.top === 0 && rect.right === 1 && rect.bottom === 1;
  if (whole) return original;
  return rememberCrop(original, await cutPhoto(original, rect), rect);
}
