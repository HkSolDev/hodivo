export function feedPosition<Cursor extends string | number>(
  loadedPage: number,
  cursor: Cursor | null,
  totalPages = Infinity,
) {
  const nextCursor = cursor && loadedPage < totalPages ? cursor : null;
  return {
    loadedPage,
    nextCursor,
    nextPageTarget: nextCursor === null ? null : loadedPage + 1,
  };
}

export type FeedLimits = {
  totalPages?: number;
  stopOnEmpty?: boolean;
};

export function advanceFeedState<Cursor extends string | number>(
  state: { loadedPage: number; nextCursor: Cursor | null },
  addedCount: number,
  upcomingCursor: Cursor | null,
  { totalPages, stopOnEmpty }: FeedLimits = {},
) {
  const nextCursor =
    (stopOnEmpty && !addedCount) || upcomingCursor === state.nextCursor
      ? null
      : upcomingCursor;
  return feedPosition(state.loadedPage + 1, nextCursor, totalPages);
}
