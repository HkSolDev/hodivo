import React from 'react';
import type {
  ClientMockTestSet,
  MockTestSetSummary,
} from '../../../src/lib/mock-tests';
import type {
  MistakeSetup,
  PracticeSetup,
} from '../../../src/lib/mock-practice';
import { MistakesStartForm } from './mistakes-start-form';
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
  set: ClientMockTestSet | MockTestSetSummary;
  sections: readonly SectionChoice[];
  isTimedMode: boolean;
  starting: boolean;
  error: string | null;
  onStart: (setup?: PracticeSetup | MistakeSetup) => void;
}) {
  if (set.kind === 'mistakes') {
    return (
      <section>
        <h1>{set.title}</h1>
        <MistakesStartForm
          total={set.questionCount}
          starting={starting}
          error={error}
          onStart={onStart}
        />
      </section>
    );
  }
  if (set.kind !== 'source-paper') {
    const sectionId =
      'sections' in set
        ? set.sections[0]?.sectionId
        : set.questions[0]?.sectionId;
    const topicLabel =
      'topicLabels' in set ? set.topicLabels[0] : set.questions[0]?.topicLabel;
    return (
      <section>
        <h1>{set.title}</h1>
        <PracticeSetupForm
          sections={sections}
          initialSections={
            set.kind === 'practice' || !sectionId
              ? sections.map((s) => s.sectionId)
              : [sectionId]
          }
          fixedLabel={set.kind === 'topic' ? topicLabel : undefined}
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
        className="button button-primary button-auto"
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
