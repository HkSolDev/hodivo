import React from 'react';
import styles from './papers.module.css';

type Fact = [label: string, value: string | number | null | undefined];

const stated = (facts: Fact[]) =>
  facts.filter(([, value]) => value != null && value !== '');

// Short numbers read at a glance as large tiles; text reads as label and value
// rows. One component so the job card and the paper facts look alike.
export function FactList({
  figures = [],
  rows = [],
}: {
  figures?: Fact[];
  rows?: Fact[];
}) {
  return (
    <>
      {[
        [styles.figures, stated(figures)] as const,
        [styles.rows, stated(rows)] as const,
      ].map(([className, facts]) =>
        facts.length ? (
          <dl key={className} className={className}>
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : null,
      )}
    </>
  );
}
