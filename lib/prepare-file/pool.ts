// How many photos to shrink at once, and a small pool that does it.
export function pickWorkers({
  cores,
  memory,
  touch,
}: {
  cores: number;
  memory?: number;
  touch: boolean;
}) {
  // Free memory cannot be read, so cap by total memory (Chrome) or by touch.
  const cap = memory && memory <= 2 ? 1 : touch ? 2 : 4;
  return Math.max(1, Math.min(Math.floor(cores / 2), cap));
}

/** Runs `task` over `items`, at most `size` at a time; results keep their order. */
export async function runPool<Item, Result>(
  items: Item[],
  size: number,
  task: (item: Item, slot: number) => Promise<Result>,
) {
  const results: Result[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async (_, slot) => {
      while (next < items.length) {
        const index = next++;
        results[index] = await task(items[index], slot);
      }
    }),
  );
  return results;
}
