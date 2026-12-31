// Shrinks one photo. Runs on the page or inside a worker.
import { fitImage } from './image';

export type ShrinkJob = {
  file: File;
  maximumKB: number;
  allowResize: boolean;
};

export async function shrink(
  { file, maximumKB, allowResize }: ShrinkJob,
  signal: AbortSignal,
) {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  });
  try {
    const { width, height } = bitmap;
    const result = await fitImage(
      bitmap,
      maximumKB,
      signal,
      allowResize ? undefined : { width, height, minimumBytes: 0 },
      // Safari cannot draw very large canvases, so resizing starts below that.
      allowResize ? 4096 : Infinity,
    );
    // Shrinking must never make a file bigger.
    const keep =
      /^image\/(jpeg|png)$/.test(file.type) && result.blob.size >= file.size;
    return keep
      ? { blob: file, width, height, kept: true }
      : { ...result, kept: false };
  } finally {
    bitmap.close();
  }
}

export type Shrunk = Awaited<ReturnType<typeof shrink>>;
