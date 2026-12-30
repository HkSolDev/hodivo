'use client';

import React, { useId, useState, useSyncExternalStore } from 'react';
import {
  MAX_PRACTICE_MINUTES,
  type PracticeSetup,
} from '../../../src/lib/mock-practice';
import { CountPills } from './count-pills';
import { PillGroup } from './pill-group';
import { SectionPicker } from './section-picker';
import {
  parseStoredChoice,
  pickTime,
  preferredChoice,
  readStoredChoice,
  resolveSetupForm,
  storeChoice,
  type CountChoice,
  type SectionChoice,
  type TimeChoice,
} from './setup-choices';
import styles from './setup.module.css';

const noSubscription = () => () => {};

export function PracticeSetupForm({
  sections,
  initialSections,
  fixedLabel,
  paceSeconds,
  starting,
  error,
  onStart,
  secondary = false,
}: {
  sections: readonly SectionChoice[];
  initialSections: string[];
  fixedLabel?: string;
  paceSeconds: number | null;
  starting: boolean;
  error: string | null;
  onStart: (setup: PracticeSetup) => void;
  /** Set when resuming is the main action. */
  secondary?: boolean;
}) {
  // undefined until hydrated: storage is unread and a tap would submit natively.
  const raw = useSyncExternalStore(
    noSubscription,
    readStoredChoice,
    () => undefined,
  );
  const remembered = parseStoredChoice(raw ?? null);
  const messageId = useId();
  const [ticked, setTicked] = useState(initialSections);
  const [picked, setPicked] = useState<{
    countChoice?: CountChoice;
    countText?: string;
    timeChoice?: TimeChoice;
    minutesText?: string;
  }>({});
  const pick = (next: typeof picked) =>
    setPicked((last) => ({ ...last, ...next }));
  const pool = sections
    .filter((s) => ticked.includes(s.sectionId))
    .reduce((sum, s) => sum + s.questionCount, 0);
  const form = resolveSetupForm({
    sections: ticked,
    pool,
    paceSeconds,
    remembered,
    ...picked,
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.setup) return;
    storeChoice(preferredChoice(form.setup, picked, remembered));
    onStart(form.setup);
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {fixedLabel ? (
        <p>
          Topic: <strong>{fixedLabel}</strong> · {pool} available
        </p>
      ) : (
        <SectionPicker
          sections={sections}
          ticked={ticked}
          onChange={setTicked}
        />
      )}
      <CountPills form={form} pool={pool} messageId={messageId} onPick={pick} />
      <PillGroup<TimeChoice>
        legend="Time"
        value={form.timeChoice}
        onSelect={(timeChoice) =>
          pick(pickTime(timeChoice, form, form.total ?? pool, paceSeconds))
        }
        options={[
          { value: 'none', label: 'No limit' },
          ...(paceSeconds === null
            ? []
            : [{ value: 'pace' as const, label: 'Exam pace' }]),
          { value: 'custom', label: 'Minutes' },
        ]}
        input={{
          label: 'Minutes',
          value: form.minutesText,
          max: MAX_PRACTICE_MINUTES,
          invalid: form.invalid === 'minutes',
          describedBy: messageId,
          onChange: (minutesText) => pick({ minutesText }),
        }}
      />
      <p id={messageId} role="status">
        {form.summary ?? form.error}
      </p>
      <button
        type="submit"
        className={`button button-${secondary ? 'secondary' : 'primary'} button-auto`}
        disabled={raw === undefined || starting || !form.setup}
      >
        {starting ? 'Starting…' : 'Start practice'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
