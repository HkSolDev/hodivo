'use client';

import React from 'react';
import Link from 'next/link';
import { useWorkspace } from '../providers/workspace-provider';
import styles from './mock-tests.module.css';

// Client side, so the cached catalogue and exam pages stay the same for all.
export function MyAttemptsLink() {
  const { accountName } = useWorkspace();
  if (accountName === null) return null;
  return (
    <p className={styles.inlineLinks}>
      <Link
        href="/profile/mock-test-history"
        prefetch={false}
        className="button button-secondary button-auto"
      >
        <span aria-hidden="true">🕘</span>
        <span>My attempts</span>
        <span aria-hidden="true">→</span>
      </Link>
    </p>
  );
}
