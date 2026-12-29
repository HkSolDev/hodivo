'use client';

import React, { useId, useState, useSyncExternalStore } from 'react';
import {
  MAX_PRACTICE_MINUTES,
  type PracticeSetup,
} from '../../../src/lib/mock-practice';
import { PillGroup } from './pill-group';
import { SectionPicker } from './section-picker';
import {
  COUNT_PRESETS,
  parseStoredChoice,
  pickCount,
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
}: {
  sections: readonly SectionChoice[];
  initialSections: string[];
  fixedLabel?: string;
  paceSeconds: number | null;
  starting: boolean;
  error: string | null;
  onStart: (setup: PracticeSetup) => void;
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
      <PillGroup<CountChoice>
        legend="Questions"
        value={form.countChoice}
        onSelect={(countChoice) => pick(pickCount(countChoice, form, pool))}
        options={[
          ...COUNT_PRESETS.map((n) => ({
            value: `${n}` as const,
            label: `${n}`,
            disabled: n > pool,
          })),
          { value: 'all', label: `All ${pool}`, disabled: !pool },
          { value: 'custom', label: 'Other', disabled: !pool },
        ]}
        input={{
          label: 'Number of questions',
          value: form.countText,
          max: pool,
          invalid: form.invalid === 'count',
          describedBy: messageId,
          onChange: (countText) => pick({ countText }),
        }}
      />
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
        className="button button-primary button-auto"
        disabled={raw === undefined || starting || !form.setup}
      >
        {starting ? 'Starting…' : 'Start practice'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
