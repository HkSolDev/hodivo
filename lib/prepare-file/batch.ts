// Shrinks several photos into separate JPGs, plus a zip holding all of them.
import { isCropped } from './crop';
import { downloadName, uniqueNames } from './names';
import { shrinkMany } from './shrink-pool';

export type BatchItem = {
  name: string;
  // The name of the file the person chose.
  source: string;
  cropped: boolean;
  blob: Blob;
  originalBytes: number;
  width: number;
  height: number;
  overLimit: boolean;
  // The original was smaller than any JPG of it, so it is passed through.
  kept: boolean;
};

export async function shrinkPhotos(
  files: File[],
  maximumKB: number,
  allowResize: boolean,
  signal: AbortSignal,
) {
  const results = await shrinkMany(
    files.map((file) => ({ file, maximumKB, allowResize })),
    signal,
  );
  const items: BatchItem[] = results.map((result, index) => ({
    ...result,
    name: downloadName(
      files[index].name,
      maximumKB,
      result.blob.type === 'image/png' ? 'png' : 'jpg',
    ),
    source: files[index].name,
    cropped: isCropped(files[index]),
    originalBytes: files[index].size,
    overLimit: result.blob.size > maximumKB * 1000,
  }));
  uniqueNames(items.map((item) => item.name)).forEach((name, index) => {
    items[index].name = name;
  });
  const { zipSync } = await import('fflate');
  const entries = await Promise.all(
    items.map(
      async (item) =>
        [item.name, new Uint8Array(await item.blob.arrayBuffer())] as const,
    ),
  );
  signal.throwIfAborted();
  // JPGs are already compressed, so the zip only stores them.
  const zip = zipSync(Object.fromEntries(entries), { level: 0 });
  return {
    items,
    blob: new Blob([new Uint8Array(zip)], { type: 'application/zip' }),
  };
}
