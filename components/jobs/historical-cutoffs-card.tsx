import React from 'react';
import { DetailAccordion } from './detail-accordion';
import styles from './historical-cutoffs-card.module.css';

export type HistoricalCutoffItem = {
  examYear?: number | null;
  post?: string | null;
  stage?: string | null;
  isOfficial?: boolean | null;
  cutoffs?: Record<string, string | number | null> | null;
  sourceUrl?: string | null;
  notes?: string | null;
};

function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

function formatCategoryLabel(key: string): string {
  return key.replace(/_/g, ' ');
}

export function HistoricalCutoffsCard({
  items,
}: {
  items: HistoricalCutoffItem[];
}) {
  if (!items.length) return null;

  const groups = new Map<string, HistoricalCutoffItem[]>();
  for (const item of items) {
    const label =
      [item.post, item.stage].filter(Boolean).join(' · ') || 'Cutoff marks';
    const group = groups.get(label) ?? [];
    group.push(item);
    groups.set(label, group);
  }

  return (
    <DetailAccordion id="historical-cutoffs" title="Previous cutoffs">
      <div className={styles.list}>
        {[...groups].map(([label, group]) => {
          const categories = [
            ...new Set(
              group.flatMap((item) => Object.keys(item.cutoffs ?? {})),
            ),
          ];
          return (
            <div
              key={label}
              className={styles.tableWrap}
              tabIndex={0}
              role="region"
              aria-label={label}
            >
              <table className={styles.table}>
                <caption>
                  <span>{label}</span>
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Year</th>
                    {categories.map((category) => (
                      <th key={category} scope="col">
                        {formatCategoryLabel(category)}
                      </th>
                    ))}
                    <th scope="col">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {[...group]
                    .sort((a, b) => (b.examYear ?? 0) - (a.examYear ?? 0))
                    .map((item, index) => {
                      const source = safeHttpUrl(item.sourceUrl);
                      const sourceLabel =
                        item.isOfficial === true ? 'Official' : 'Reference';
                      return (
                        <React.Fragment key={index}>
                          <tr>
                            <th scope="row">{item.examYear ?? '—'}</th>
                            {categories.map((category) => (
                              <td key={category}>
                                {String(
                                  item.cutoffs?.[category] ?? '',
                                ).trim() || '—'}
                              </td>
                            ))}
                            <td>
                              {source ? (
                                <a
                                  href={source}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {sourceLabel}
                                </a>
                              ) : (
                                sourceLabel
                              )}
                            </td>
                          </tr>
                          {item.notes ? (
                            <tr>
                              <td
                                colSpan={categories.length + 2}
                                className={styles.note}
                              >
                                <span>{item.notes}</span>
                              </td>
                            </tr>
                          ) : null}
                        </React.Fragment>
                      );
                    })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </DetailAccordion>
  );
}
