import type { ReactNode } from 'react';
import styles from './page-numbers.module.css';

// First, last, the neighbours and every tenth page, so any page of a long list
// is a few clicks away. The step grows with the list to keep the row short.
export function pageNumbers(current: number, total: number): number[] {
  const step = Math.max(10, Math.ceil(total / 100) * 10);
  const pages = new Set([1, total]);
  for (let page = current - 2; page <= current + 2; page++) pages.add(page);
  for (let page = step; page < total; page += step) pages.add(page);
  return [...pages]
    .filter((page) => page >= 1 && page <= total)
    .sort((a, b) => a - b);
}

export function PageNumbers({
  current,
  total,
  renderLink,
}: {
  current: number;
  total: number;
  renderLink: (page: number) => ReactNode;
}) {
  const pages = pageNumbers(current, total);
  return pages.map((page, index) => (
    <span key={page} className={`small ${styles.number}`}>
      {index > 0 && page - pages[index - 1]! > 1 && (
        <span aria-hidden="true">… </span>
      )}
      {page === current ? (
        <strong aria-current="page">{page}</strong>
      ) : (
        renderLink(page)
      )}
    </span>
  ));
}
