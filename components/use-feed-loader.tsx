import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  feedPosition,
  advanceFeedState,
  type FeedLimits,
} from './feed-pagination';

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

type FeedPage<Item, Cursor> = {
  items: Item[];
  nextCursor: Cursor | null;
};

export type LoadPage<Item, Cursor> = (
  cursor: Cursor,
) => Promise<FeedPage<Item, Cursor> | null>;

type FeedSource<Item, Cursor> = FeedLimits & {
  initialIds: string[];
  initialCursor: Cursor | null;
  loadPage: LoadPage<Item, Cursor>;
  page?: number;
};

export function useFeedPages<
  Item extends { id: string },
  Cursor extends string | number,
>({
  initialIds,
  initialCursor,
  loadPage,
  page = 1,
  ...limits
}: FeedSource<Item, Cursor>) {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    clientSnapshot,
    serverSnapshot,
  );
  const [seen] = useState(() => new Set(initialIds));
  const [batches, setBatches] = useState<{ cursor: Cursor; items: Item[] }[]>(
    [],
  );
  const [progress, setProgress] = useState(() =>
    feedPosition(page, initialCursor, limits.totalPages),
  );
  const next = progress.nextCursor;
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  // A manual click and the observer can run before React commits either update.
  const pending = useRef(false);
  async function loadMore() {
    if (pending.current || next === null) return;
    pending.current = true;
    setStatus('loading');
    try {
      const result = await loadPage(next);
      if (!result) throw new Error('Page unavailable');
      const items = result.items.filter(({ id }) => {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      setBatches((current) => [...current, { cursor: next, items }]);
      setProgress(
        advanceFeedState(progress, items.length, result.nextCursor, limits),
      );
      setStatus('idle');
    } catch {
      setStatus('error');
    } finally {
      pending.current = false;
    }
  }

  return {
    hydrated,
    batches,
    next,
    nextPage: progress.nextPageTarget,
    status,
    loadMore,
  };
}

export function useFeedLoader<
  Item extends { id: string },
  Cursor extends string | number,
>({
  className,
  autoLimit = 3,
  paused = false,
  noun = 'job',
  buttonClassName = 'button button-secondary',
  ...source
}: FeedSource<Item, Cursor> & {
  className: string;
  autoLimit?: number;
  paused?: boolean;
  noun?: 'job' | 'update';
  buttonClassName?: string;
}) {
  const { hydrated, batches, next, nextPage, status, loadMore } =
    useFeedPages(source);
  const trigger = useRef<HTMLDivElement>(null);
  const continuous = autoLimit === Infinity;
  const manual =
    paused ||
    batches.length >= autoLimit ||
    typeof IntersectionObserver === 'undefined';
  const count = batches.at(-1)?.items.length;
  const announcement =
    status === 'loading'
      ? `Loading more ${noun}s…`
      : status === 'error'
        ? `More ${noun}s could not be loaded. Please try again.`
        : count
          ? `${count} more ${noun}${count === 1 ? '' : 's'} loaded.`
          : '';
  useEffect(() => {
    if (
      !trigger.current ||
      !hydrated ||
      manual ||
      next === null ||
      status !== 'idle'
    )
      return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      if (continuous && window.location.hash === '#site-footer') return;
      observer.disconnect();
      void loadMore();
    });
    observer.observe(trigger.current);
    return () => observer.disconnect();
  });
  const controls = hydrated && source.initialCursor !== null && (
    <div ref={trigger} className={className}>
      {(manual || status === 'error' || autoLimit === 1) && (
        <button
          type="button"
          className={buttonClassName}
          aria-disabled={status === 'loading' || next === null}
          onClick={loadMore}
        >
          {status === 'error'
            ? `Retry loading more ${noun}s`
            : next === null
              ? `No more ${noun}s`
              : 'Load more'}
        </button>
      )}
      <div role="status" className="small muted">
        {next === null ? 'End of results' : announcement}
      </div>
    </div>
  );
  return { batches, nextPage, controls };
}
