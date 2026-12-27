// Which public pages differ between the old and new read copy, so search engines
// hear about real changes only.
export type CorporatePage = {
  path: string;
  indexable: boolean;
  content: unknown;
};

export function changedCorporatePages(
  before: CorporatePage[],
  after: CorporatePage[],
) {
  // Source checks and video refreshes change timestamps without changing content.
  const content = (value: unknown) =>
    JSON.stringify(value, (key, item: unknown) => {
      if (
        [
          'lastCheckedAt',
          'lastSeenAt',
          'failedChecks',
          'refreshedAt',
          'updatedAt',
          'firstFullScanAt',
          'employerJobId',
          'locationKey',
          'firstSeenAt',
          'contentChangedAt',
          'createdAt',
          'careersUrl',
        ].includes(key)
      )
        return undefined;
      if (
        Array.isArray(item) &&
        (item as unknown[]).every(
          (entry): entry is { id: unknown } =>
            !!entry && typeof entry === 'object' && 'id' in entry,
        )
      ) {
        return [...(item as { id: unknown }[])].sort((a, b) =>
          String(a.id).localeCompare(String(b.id)),
        );
      }
      return item;
    });
  const old = new Map(before.map((page) => [page.path, content(page.content)]));
  const current = new Map(after.map((page) => [page.path, page]));
  const changed = [...new Set([...old.keys(), ...current.keys()])].filter(
    (path) =>
      old.get(path) !==
      (current.has(path) ? content(current.get(path)?.content) : undefined),
  );
  return {
    paths: changed,
    indexable: changed.filter((path) => current.get(path)?.indexable),
  };
}
