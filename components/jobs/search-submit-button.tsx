import React from 'react';
import styles from './job-search-controls.module.css';

export function SearchSubmitButton({ pending = false }: { pending?: boolean }) {
  return (
    <button
      className={`button ${styles.submit}`}
      type="submit"
      aria-busy={pending || undefined}
    >
      <span className={styles.submitLabels}>
        <span aria-hidden={pending || undefined}>Search</span>
        <span aria-hidden={pending ? undefined : true}>
          <span className={styles.spinner} aria-hidden="true" />
          Searching…
        </span>
      </span>
    </button>
  );
}
