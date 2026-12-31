// Draws the chosen photos onto one picture and fits it under the size limit.
import { makeCanvas } from './canvas';
import { fitImage } from './image';
import { joinLayout, looksLikeCards, type JoinLayout } from './join-layout';
import { loadPhoto } from './load-photo';

export async function joinPhotos(
  files: File[],
  maximumKB: number,
  wanted: JoinLayout | undefined,
  signal: AbortSignal,
) {
  // One photo open at a time: first measure them all, then draw them.
  const open = async <T>(file: File, use: (bitmap: ImageBitmap) => T) => {
    signal.throwIfAborted();
    const bitmap = await loadPhoto(file).catch(() => {
      throw new RangeError(`Could not read ${file.name}. Try a JPG copy.`);
    });
    try {
      return use(bitmap);
    } finally {
      bitmap.close();
    }
  };
  const sizes = [];
  for (const file of files) {
    sizes.push(await open(file, ({ width, height }) => ({ width, height })));
  }
  const page = joinLayout(sizes, wanted);
  const { canvas, context } = makeCanvas(page.width, page.height);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, page.width, page.height);
  for (const [index, file] of files.entries()) {
    const { x, y, width, height } = page.places[index];
    await open(file, (bitmap) =>
      context.drawImage(bitmap, x, y, width, height),
    );
  }
  const joined = await createImageBitmap(canvas);
  canvas.width = 0;
  try {
    const result = await fitImage(joined, maximumKB, signal, undefined, 4096);
    return { ...result, layout: page.layout, cardLike: looksLikeCards(sizes) };
  } finally {
    joined.close();
  }
}
