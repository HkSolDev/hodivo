import React, { useId } from 'react';
import Link from 'next/link';
import { groupAttempts, type HistoryAttempt } from '../../src/lib/mock-history';
import { AttemptScore } from './history';
import styles from './mock-tests.module.css';

function formatWhen(iso: string, withTime: boolean) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: withTime ? 'short' : undefined,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

function AttemptRow({ attempt }: { attempt: HistoryAttempt }) {
  const { id, status, set, updatedAt, typeLabel, score } = attempt;
  const finished = status === 'finalized';
  return (
    <li>
      <Link
        className={styles.attemptCard}
        href={`/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}?attemptId=${encodeURIComponent(id)}`}
      >
        <span className={styles.attemptBody}>
          <span className={styles.attemptTitle}>{set.title}</span>
          <span className={styles.attemptMeta}>
            <span className="badge">{typeLabel}</span>
            <time className="small muted" dateTime={updatedAt}>
              {formatWhen(updatedAt, !finished)}
            </time>
          </span>
          {!finished ? (
            <span className={styles.attemptResume}>Tap to resume</span>
          ) : (
            score && <AttemptScore score={score} />
          )}
        </span>
        <span className={styles.attemptChevron} aria-hidden="true">
          ›
        </span>
      </Link>
    </li>
  );
}

function AttemptGroup({
  heading,
  attempts,
}: {
  heading: string;
  attempts: readonly HistoryAttempt[];
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>{heading}</h2>
      <ul className={styles.attemptList}>
        {attempts.map((attempt) => (
          <AttemptRow key={attempt.id} attempt={attempt} />
        ))}
      </ul>
    </section>
  );
}

export function AttemptGroups({
  attempts,
}: {
  attempts: readonly HistoryAttempt[];
}) {
  if (!attempts.length)
    return (
      <p>
        <Link href="/mock-tests" className="button button-primary button-auto">
          Start a mock test
        </Link>
      </p>
    );
  return groupAttempts(attempts).map((group) => (
    <AttemptGroup key={group.heading} {...group} />
  ));
}
