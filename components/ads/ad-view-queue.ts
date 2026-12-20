const maxBatchSize = 10;
const flushDelayMs = 2000;
const maxAttempts = 3;
const deliveryIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SendViews = (
  ids: readonly string[],
  background: boolean,
) => Promise<readonly string[]>;

export function createAdViewQueue(sendViews: SendViews) {
  const seen = new Set<string>();
  const pending = new Map<string, { queuedAt: number; attempts: number }>();
  let active: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush(background = false): Promise<void> {
    if (active) return active;
    clearTimeout(timer);
    const now = Date.now();
    const ids = [...pending]
      .filter(
        ([, entry]) =>
          entry.attempts === 0 || now - entry.queuedAt >= flushDelayMs,
      )
      .slice(0, maxBatchSize)
      .map(([id]) => id);
    if (!ids.length) return Promise.resolve();

    active = (async () => {
      let terminalIds: readonly string[] = [];
      try {
        terminalIds = await sendViews(ids, background);
      } catch {
        // An unknown result is retried with the original delivery IDs.
      }
      const terminal = new Set(terminalIds);
      const completedAt = Date.now();
      for (const id of ids) {
        const entry = pending.get(id);
        if (!entry) continue;
        entry.attempts++;
        if (terminal.has(id) || entry.attempts === maxAttempts)
          pending.delete(id);
        else entry.queuedAt = completedAt;
      }
    })().finally(() => {
      active = undefined;
      schedule();
    });
    return active;
  }

  function schedule() {
    if (active || !pending.size) return;
    clearTimeout(timer);
    const now = Date.now();
    let ready = 0;
    let due = Infinity;
    for (const entry of pending.values()) {
      const deadline = entry.queuedAt + flushDelayMs;
      if (entry.attempts === 0 || now >= deadline) ready++;
      due = Math.min(due, deadline);
    }
    if (ready >= maxBatchSize) void flush();
    else timer = setTimeout(() => void flush(), Math.max(0, due - now));
  }

  return {
    enqueue(id: string) {
      if (!deliveryIdPattern.test(id)) return;
      const normalizedId = id.toLowerCase();
      if (seen.has(normalizedId)) return;
      seen.add(normalizedId);
      pending.set(normalizedId, { queuedAt: Date.now(), attempts: 0 });
      schedule();
    },
    async flushInBackground() {
      await active;
      await flush(true);
    },
  };
}
