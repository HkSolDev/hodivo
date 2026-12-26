import React, { type ReactNode } from 'react';
import styles from './job-detail-content.module.css';

export function DetailAccordion({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <details id={id} className={styles.detailAccordion}>
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}
