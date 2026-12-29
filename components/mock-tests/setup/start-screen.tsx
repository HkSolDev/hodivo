import React from 'react';
import type { ClientMockTestSet } from '../../../src/lib/mock-tests';
import type { PracticeSetup } from '../../../src/lib/mock-practice';
import { PracticeSetupForm } from './practice-setup-form';
import type { SectionChoice } from './setup-choices';

export function StartScreen({
  set,
  sections,
  isTimedMode,
  starting,
  error,
  onStart,
}: {
  set: ClientMockTestSet;
  sections: readonly SectionChoice[];
  isTimedMode: boolean;
  starting: boolean;
  error: string | null;
  onStart: (setup?: PracticeSetup) => void;
}) {
  if (set.kind !== 'source-paper') {
    const own = set.questions[0]?.sectionId;
    return (
      <section>
        <h1>{set.title}</h1>
        <PracticeSetupForm
          sections={sections}
          initialSections={
            set.kind === 'practice' || !own
              ? sections.map((s) => s.sectionId)
              : [own]
          }
          fixedLabel={
            set.kind === 'topic' ? set.questions[0]?.topicLabel : undefined
          }
          paceSeconds={set.paceSeconds ?? null}
          starting={starting}
          error={error}
          onStart={onStart}
        />
      </section>
    );
  }
  return (
    <section>
      <h1>{set.title}</h1>
      <p>
        {set.questionCount} {set.questionCount === 1 ? 'question' : 'questions'}
        {isTimedMode ? ' · Timed paper' : ' · Untimed practice'}
      </p>
      <button
        type="button"
        className="button button-primary"
        disabled={starting}
        onClick={() => onStart()}
      >
        {starting
          ? 'Starting…'
          : isTimedMode
            ? 'Start timed paper'
            : 'Start practice'}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
