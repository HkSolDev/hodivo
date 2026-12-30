'use client';

import React, { useId, useState, useSyncExternalStore } from 'react';
import type { MistakeSetup } from '../../../src/lib/mock-practice';
import { CountPills } from './count-pills';
import { resolveSetupForm, type CountChoice } from './setup-choices';
import styles from './setup.module.css';

const noSubscription = () => () => {};

export function MistakesStartForm({
  total,
  starting,
  error,
  onStart,
  secondary = false,
}: {
  total: number;
  starting: boolean;
  error: string | null;
  onStart: (setup: MistakeSetup) => void;
  /** Set when resuming is the main action. */
  secondary?: boolean;
}) {
  // A tap before hydration would submit the form natively.
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const messageId = useId();
  const [picked, setPicked] = useState<{
    countChoice?: CountChoice;
    countText?: string;
  }>({});
  // The count rules of practice setup, with no sections or timer to choose.
  const form = resolveSetupForm({
    sections: ['mistakes'],
    pool: total,
    paceSeconds: null,
    ...picked,
  });

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (form.setup) onStart({ mistakes: true, count: form.setup.count });
      }}
    >
      <p>
        {total} {total === 1 ? 'question' : 'questions'} to retry, the oldest
        mistakes first. A correct answer removes a question from this list.
      </p>
      <CountPills
        form={form}
        pool={total}
        messageId={messageId}
        onPick={(next) => setPicked((last) => ({ ...last, ...next }))}
      />
      <p id={messageId} role="status">
        {form.summary ?? form.error}
      </p>
      <button
        type="submit"
        className={`button button-${secondary ? 'secondary' : 'primary'} button-auto`}
        disabled={!hydrated || starting || !form.setup}
      >
        {starting ? 'Starting…' : 'Start'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
