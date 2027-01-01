import React from 'react';
import Link from 'next/link';
import type {
  ClientMockTestSet,
  MockTestSetSummary,
} from '../../../src/lib/mock-tests';
import type {
  MistakeSetup,
  PracticeSetup,
} from '../../../src/lib/mock-practice';
import { resumeLabel, type OpenAttempt } from '../../../src/lib/mock-history';
import { formatDurationMinutes } from '../../../src/lib/mock-test-display';
import styles from '../mock-tests.module.css';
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
  openAttempt,
}: {
  set: ClientMockTestSet | MockTestSetSummary;
  sections: readonly SectionChoice[];
  isTimedMode: boolean;
  starting: boolean;
  error: string | null;
  onStart: (setup?: PracticeSetup | MistakeSetup) => void;
  openAttempt?: OpenAttempt | null;
}) {
  const examPath = `/mock-tests/${encodeURIComponent(set.examKey)}`;
  const top = (
    <>
      <p className={styles.inlineLinks}>
        <Link href={examPath}>← {set.examName}</Link>
      </p>
      {/* The count has its own tile, so the title does not repeat it. */}
      <h1 className={styles.startTitle}>
        {set.title.replace(/\s*\(\d+ questions?\)$/, '')}
      </h1>
    </>
  );
  const resume = openAttempt ? (
    <p className={styles.resumeRow}>
      <Link
        href={`${examPath}/${encodeURIComponent(set.setSlug)}?attemptId=${encodeURIComponent(openAttempt.id)}`}
        className="button button-primary button-auto"
      >
        {resumeLabel(openAttempt.msLeft)}
      </Link>
    </p>
  ) : null;
  const startClass = `button button-${resume ? 'secondary' : 'primary'} button-auto`;
  if (set.kind === 'mistakes') {
    return (
      <section>
        {top}
        {resume}
        {/* Nothing new to start when only the saved session is left. */}
        {set.questionCount > 0 ? (
          <MistakesStartForm
            total={set.questionCount}
            starting={starting}
            error={error}
            onStart={onStart}
            secondary={Boolean(resume)}
          />
        ) : null}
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
        {top}
        {resume}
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
          secondary={Boolean(resume)}
        />
      </section>
    );
  }
  const facts = [
    {
      label: set.questionCount === 1 ? 'question' : 'questions',
      value: String(set.questionCount),
    },
    ...(isTimedMode
      ? [
          {
            label: 'time',
            value: formatDurationMinutes(set.overallDurationSeconds),
          },
          { label: 'marking', value: set.markingLabel },
        ]
      : []),
  ].filter((fact) => fact.value);
  return (
    <section className={styles.startCard}>
      {top}
      <span className="badge">
        {isTimedMode ? 'Timed paper' : 'Untimed practice'}
      </span>
      <ul className={styles.startFacts}>
        {facts.map((fact) => (
          <li key={fact.label}>
            <strong>{fact.value}</strong> <span>{fact.label}</span>
          </li>
        ))}
      </ul>
      {isTimedMode ? (
        <p className="muted">
          The clock starts when you press Start and does not pause if you leave.
        </p>
      ) : null}
      <div className={styles.startActions}>
        {resume}
        <button
          type="button"
          className={startClass}
          disabled={starting}
          onClick={() => onStart()}
        >
          {starting
            ? 'Starting…'
            : resume
              ? 'Start again'
              : isTimedMode
                ? 'Start timed paper'
                : 'Start practice'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
