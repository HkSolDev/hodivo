import React from 'react';
import styles from './papers.module.css';

type Fact = [label: string, value: string | number | null | undefined];

// A missing fact is left out rather than shown empty.
export function FactList({ figures }: { figures: Fact[] }) {
  const stated = figures.filter(([, value]) => value != null && value !== '');
  return stated.length ? (
    <dl className={styles.figures}>
      {stated.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  ) : null;
}
