import type { PaperHubSummaryItem } from './papers-data';

function searchTerms(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function matchesPaperHub(
  hub: Pick<PaperHubSummaryItem, 'examName' | 'examKey'>,
  query: string,
): boolean {
  const words = searchTerms(`${hub.examName} ${hub.examKey}`);
  return searchTerms(query).every((term) =>
    words.some((word) => word.startsWith(term)),
  );
}
