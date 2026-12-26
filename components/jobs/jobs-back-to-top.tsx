'use client';

import { useSyncExternalStore } from 'react';
import styles from './catalogue-grid.module.css';

function subscribe(onChange: () => void) {
  window.addEventListener('scroll', onChange, { passive: true });
  window.addEventListener('resize', onChange);
  return () => {
    window.removeEventListener('scroll', onChange);
    window.removeEventListener('resize', onChange);
  };
}

const isFarFromTop = () => window.scrollY >= window.innerHeight;
const serverSnapshot = () => false;

export function JobsBackToTop({ headingId }: { headingId: string }) {
  const visible = useSyncExternalStore(subscribe, isFarFromTop, serverSnapshot);
  if (!visible) return null;

  return (
    <button
      type="button"
      className={styles.backToTop}
      aria-label="Back to top"
      title="Back to top"
      onClick={() => {
        document.getElementById(headingId)?.focus({ preventScroll: true });
        window.scrollTo({ top: 0 });
      }}
    >
      <span aria-hidden="true">↑</span>
    </button>
  );
}
