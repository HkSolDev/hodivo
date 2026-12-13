import type { PaperHubSummaryItem } from './papers-data';

export type PaperHubSort = 'default' | 'az';

function searchTerms(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function matchesPaperSearch(text: string, query: string): boolean {
  const words = searchTerms(text);
  return searchTerms(query).every((term) =>
    words.some((word) =>
      /^\d+$/.test(term) ? word === term : word.startsWith(term),
    ),
  );
}

export function matchesPaperHub(
  hub: Pick<PaperHubSummaryItem, 'examName' | 'examKey'>,
  query: string,
): boolean {
  return matchesPaperSearch(`${hub.examName} ${hub.examKey}`, query);
}

const examOrder = new Intl.Collator('en-IN', {
  numeric: true,
  sensitivity: 'base',
});

export function searchPaperHubs(
  hubs: PaperHubSummaryItem[],
  query: string,
  sort: PaperHubSort = 'default',
) {
  const terms = searchTerms(query).join(' ');
  const rank = (hub: PaperHubSummaryItem) => {
    if (!terms) return 0;
    const key = searchTerms(hub.examKey).join(' ');
    const name = searchTerms(hub.examName).join(' ');
    return key === terms || name === terms ? 0 : 1;
  };
  const filtered = hubs.filter((hub) => matchesPaperHub(hub, query));
  if (sort === 'az') {
    return [...filtered].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        examOrder.compare(a.examName, b.examName) ||
        examOrder.compare(a.examKey, b.examKey),
    );
  }
  return [...filtered].sort((a, b) => rank(a) - rank(b));
}
