import type { PublicPaperSummaryItem } from './papers-data';
import { matchesPaperSearch } from './paper-hub-search';

export const paperOrder = new Intl.Collator('en-IN', {
  numeric: true,
  sensitivity: 'base',
});

export function paperLabel(paper: PublicPaperSummaryItem) {
  return paper.stageOrPaper?.trim() ?? '';
}

// The one paper per exam that opens without sign-in, and so the only paper
// page offered to search engines (docs/ADSENSE_REVIEW.md).
export function openPaperSlug(papers: PublicPaperSummaryItem[]) {
  return filterPapers(papers)[0]?.slug;
}

export function filterPapers(
  papers: PublicPaperSummaryItem[],
  year = '',
  paper = '',
  query = '',
) {
  return papers
    .filter(
      (item) =>
        (!year || String(item.year) === year) &&
        (!paper || paperLabel(item) === paper) &&
        matchesPaperSearch(
          `${item.title} ${item.year} ${paperLabel(item)} ${item.language ?? ''}`,
          query,
        ),
    )
    .sort(
      (a, b) =>
        b.year - a.year ||
        paperOrder.compare(paperLabel(a), paperLabel(b)) ||
        paperOrder.compare(a.title, b.title) ||
        paperOrder.compare(a.slug, b.slug),
    );
}
