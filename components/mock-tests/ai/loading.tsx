import React from 'react';
import styles from './ai.module.css';

/** Three bouncing dots, shown while the AI is writing. */
export function TypingDots({ label }: { label: string }) {
  return (
    <span className={styles.dots} role="status" aria-label={label}>
      <i />
      <i />
      <i />
    </span>
  );
}

/** Grey lines standing in for text that has not arrived. */
export function PanelSkeleton() {
  return (
    <div className={styles.skeleton} aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}
