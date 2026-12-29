import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import {
  AttemptScore,
  ExamProgressView,
} from '../../../components/mock-tests/history';
import type {
  HistoryAttempt,
  ExamProgress,
} from '../../../src/lib/mock-history';
import styles from '../../../components/mock-tests/mock-tests.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Mock test history',
  robots: { index: false, follow: false, nocache: true },
};

export default async function MockTestHistoryPage() {
  const cookie = (await headers()).get('cookie');
  return (
    <section className={styles.history} aria-labelledby="mock-test-history">
      <h1 id="mock-test-history">Mock test history</h1>
      {cookie ? <MockTestAttempts cookie={cookie} /> : <SignInLink />}
    </section>
  );
}

function SignInLink() {
  return <Link href="/sign-in">Sign in to view mock test history</Link>;
}

async function MockTestAttempts({ cookie }: { cookie: string }) {
  let attempts: HistoryAttempt[] | null = null;
  let progress: ExamProgress[] = [];
  try {
    const backend = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
    const response = await fetch(`${backend}/api/mock-tests/attempts`, {
      headers: { cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401) return <SignInLink />;
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data.attempts)) attempts = data.attempts;
      if (Array.isArray(data.progress)) progress = data.progress;
    }
  } catch {
    // Show the same unavailable state for transport and backend failures.
  }

  const exams = new Map(
    attempts?.map(({ set, examName }) => [set.examKey, examName]),
  );

  for (const exam of progress) exams.set(exam.examKey, exam.examName);

  return (
    <>
      {progress.map((exam) => (
        <ExamProgressView key={exam.examKey} exam={exam} />
      ))}
      {exams.size > 0 && (
        <ul className={styles.historyList}>
          {[...exams].map(([examKey, examName]) => (
            <li key={examKey}>
              <Link
                href={`/mock-tests/${encodeURIComponent(examKey)}/mistakes`}
              >
                Retry my {examName} mistakes
              </Link>
            </li>
          ))}
        </ul>
      )}
      {attempts === null ? (
        <p>Attempt history is temporarily unavailable.</p>
      ) : attempts.length === 0 ? (
        <p>You don’t have any saved mock test attempts yet.</p>
      ) : (
        <>
          <h2>Recent attempts</h2>
          <ul className={styles.historyList}>
            {attempts.map(({ id, status, set, updatedAt, score }) => (
              <li key={id}>
                <Link
                  href={`/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}?attemptId=${encodeURIComponent(id)}`}
                >
                  {status === 'finalized' ? 'Review' : 'Resume'} {set.title}
                </Link>
                {' · '}
                <time dateTime={updatedAt}>
                  {new Intl.DateTimeFormat('en-IN', {
                    dateStyle: 'medium',
                    timeZone: 'Asia/Kolkata',
                  }).format(new Date(updatedAt))}
                </time>
                {status === 'finalized' && score && (
                  <AttemptScore score={score} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
