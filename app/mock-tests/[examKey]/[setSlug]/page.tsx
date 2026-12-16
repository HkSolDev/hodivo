import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { fetchMockTestSet } from '../../../../components/mock-tests/mock-test-data';
import { MockTestPractice } from '../../../../components/mock-tests/mock-test-practice';
import styles from '../../../../components/mock-tests/mock-tests.module.css';
import paperStyles from '../../../../components/papers/papers.module.css';

async function isSignedIn(): Promise<boolean> {
  const cookie = (await headers()).get('cookie');
  if (!cookie) return false;
  try {
    const backend = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
    const response = await fetch(`${backend}/api/auth/get-session`, {
      headers: { cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    const session: unknown = response.ok ? await response.json() : null;
    return (
      !!session &&
      typeof session === 'object' &&
      'user' in session &&
      !!session.user &&
      typeof session.user === 'object' &&
      'id' in session.user &&
      typeof session.user.id === 'string'
    );
  } catch {
    return false;
  }
}

export async function generateMetadata(props: {
  params: Promise<{ examKey: string; setSlug: string }>;
}): Promise<Metadata> {
  const { examKey, setSlug } = await props.params;
  const { set } = await fetchMockTestSet(examKey, setSlug);
  if (!set) {
    return {
      title: 'Mock Test Not Found',
      robots: { index: false, follow: false },
    };
  }
  return {
    title: set.title,
    description: set.isTimed
      ? `${set.examName} ${set.examCycleYear} ${set.stageLabel} ${set.paperTypeLabel} timed mock paper.`
      : `${set.examName} ${set.examCycleYear} ${set.stageLabel} ${set.paperTypeLabel} untimed practice set.`,
    robots: { index: false, follow: false },
  };
}

export default async function MockTestPracticePage(props: {
  params: Promise<{ examKey: string; setSlug: string }>;
}) {
  const { examKey, setSlug } = await props.params;
  await connection();
  const { set, unavailable } = await fetchMockTestSet(examKey, setSlug);
  if (unavailable) {
    throw new Error('Mock tests are temporarily unavailable');
  }
  if (!set || set.questions.length === 0) {
    notFound();
  }

  const signedIn = await isSignedIn();
  if (!signedIn) {
    const nextPath = `/mock-tests/${encodeURIComponent(examKey)}/${encodeURIComponent(setSlug)}`;
    return (
      <div className={paperStyles.page}>
        <section className={styles.previewNotice} aria-labelledby="signin-gate">
          <h1 id="signin-gate" style={{ marginTop: 0 }}>
            Sign in to start this practice set
          </h1>
          <p>
            <strong>{set.title}</strong> ({set.questionCount}{' '}
            {set.questionCount === 1 ? 'question' : 'questions'}) requires a
            Hodivo account so your attempt and review stay linked to you.
          </p>
          <div className={styles.actionRow}>
            <Link
              href={`/sign-in?next=${encodeURIComponent(nextPath)}`}
              className={styles.primaryAction}
            >
              Sign in to start
            </Link>
            <Link
              href={`/mock-tests/${encodeURIComponent(examKey)}`}
              className={styles.secondaryAction}
            >
              Back to {set.examName}
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className={paperStyles.page}>
      <MockTestPractice set={set} />
    </div>
  );
}
