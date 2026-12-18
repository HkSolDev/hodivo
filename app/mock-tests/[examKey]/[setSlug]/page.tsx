import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { fetchMockTestSet } from '../../../../components/mock-tests/mock-test-data';
import { MockTestPractice } from '../../../../components/mock-tests/mock-test-practice';
import { evaluateMockTestSetEligibility } from '../../../../lib/seo-registry';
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

function formatDurationMinutes(
  seconds: number | null | undefined,
): string | null {
  if (!seconds || seconds <= 0) return null;
  const mins = Math.round(seconds / 60);
  return `${mins} min`;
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
  const eligibility = evaluateMockTestSetEligibility({
    kind: set.kind,
    questionCount: set.questionCount,
    setSlug: set.setSlug,
  });
  const canonicalUrl = `https://hodivo.app/mock-tests/${encodeURIComponent(examKey)}/${encodeURIComponent(setSlug)}`;
  const durationText = formatDurationMinutes(set.overallDurationSeconds);
  const modeText = set.isTimed
    ? `Timed online mock test${durationText ? ` (${durationText})` : ''}${set.markingLabel ? ` · ${set.markingLabel}` : ''}`
    : 'Free untimed practice set';
  const title = `${set.title} — Free ${set.examName} Mock Test (${set.questionCount} Qs)`;
  const description = `Attempt ${set.title} (${set.questionCount} questions) online on Hodivo. ${modeText} for ${set.examName} ${set.examCycleYear} ${set.stageLabel} ${set.paperTypeLabel} with instant review.`;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    robots: eligibility.robots,
    openGraph: {
      title: `${title} | Hodivo`,
      description,
      url: canonicalUrl,
      type: 'website',
    },
  };
}

export default async function MockTestPracticePage(props: {
  searchParams: Promise<{ attemptId?: string | string[] }>;
  params: Promise<{ examKey: string; setSlug: string }>;
}) {
  const { examKey, setSlug } = await props.params;
  const { attemptId } = await props.searchParams;
  const initialAttemptId = typeof attemptId === 'string' ? attemptId : null;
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
    const resumePath = initialAttemptId
      ? `${nextPath}?attemptId=${encodeURIComponent(initialAttemptId)}`
      : nextPath;
    const canonicalUrl = `https://hodivo.app${nextPath}`;
    const durationText = formatDurationMinutes(set.overallDurationSeconds);
    const sections = Array.from(
      new Map(set.questions.map((q) => [q.sectionId, q.sectionLabel])).values(),
    );
    const topics = Array.from(
      new Set(
        set.questions
          .map((q) => q.topicLabel)
          .filter((label): label is string => Boolean(label)),
      ),
    ).slice(0, 12);

    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: 'Home',
              item: 'https://hodivo.app/',
            },
            {
              '@type': 'ListItem',
              position: 2,
              name: 'Mock Tests',
              item: 'https://hodivo.app/mock-tests',
            },
            {
              '@type': 'ListItem',
              position: 3,
              name: set.examName,
              item: `https://hodivo.app/mock-tests/${encodeURIComponent(examKey)}`,
            },
            {
              '@type': 'ListItem',
              position: 4,
              name: set.title,
              item: canonicalUrl,
            },
          ],
        },
        {
          '@type': 'LearningResource',
          name: set.title,
          url: canonicalUrl,
          isAccessibleForFree: true,
          educationalUse: 'practice',
          learningResourceType: set.isTimed ? 'Mock Test' : 'Practice Set',
          about: `${set.examName} ${set.stageLabel} ${set.paperTypeLabel}`,
          description: `${set.title} with ${set.questionCount} questions for ${set.examName} (${set.examCycleYear}).`,
        },
      ],
    };

    return (
      <div className={paperStyles.page}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <nav
          aria-label="Breadcrumb"
          style={{ marginBottom: '0.75rem', fontSize: '0.875rem' }}
        >
          <Link href="/mock-tests">Mock Tests</Link>
          {' / '}
          <Link href={`/mock-tests/${encodeURIComponent(examKey)}`}>
            {set.examName}
          </Link>
          {' / '}
          <span>{set.title}</span>
        </nav>

        <section
          className={styles.previewNotice}
          aria-labelledby="mock-test-overview"
        >
          <h1 id="mock-test-overview" style={{ marginTop: 0 }}>
            {set.title}
          </h1>
          <p>
            Free {set.examName} ({set.examCycleYear}) {set.stageLabel}{' '}
            {set.paperTypeLabel} online{' '}
            {set.isTimed ? 'timed mock test' : 'practice set'} with{' '}
            <strong>
              {set.questionCount}{' '}
              {set.questionCount === 1 ? 'question' : 'questions'}
            </strong>
            .
          </p>

          <dl
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: '0.75rem',
              margin: '1rem 0',
            }}
          >
            <div>
              <dt style={{ fontWeight: 600 }}>Questions</dt>
              <dd style={{ margin: 0 }}>{set.questionCount}</dd>
            </div>
            <div>
              <dt style={{ fontWeight: 600 }}>Mode</dt>
              <dd style={{ margin: 0 }}>
                {set.isTimed ? 'Timed Exam Simulation' : 'Untimed Practice'}
              </dd>
            </div>
            {durationText && (
              <div>
                <dt style={{ fontWeight: 600 }}>Duration</dt>
                <dd style={{ margin: 0 }}>{durationText}</dd>
              </div>
            )}
            {set.markingLabel && (
              <div>
                <dt style={{ fontWeight: 600 }}>Marking Scheme</dt>
                <dd style={{ margin: 0 }}>{set.markingLabel}</dd>
              </div>
            )}
            {set.sittingDate && (
              <div>
                <dt style={{ fontWeight: 600 }}>Paper Date</dt>
                <dd style={{ margin: 0 }}>
                  {set.sittingDate}
                  {set.shift ? ` (${set.shift})` : ''}
                </dd>
              </div>
            )}
            <div>
              <dt style={{ fontWeight: 600 }}>Access</dt>
              <dd style={{ margin: 0 }}>
                Free (Sign in to save attempt &amp; review)
              </dd>
            </div>
          </dl>

          {sections.length > 0 && (
            <div style={{ margin: '0.75rem 0' }}>
              <strong>Sections covered:</strong> {sections.join(' · ')}
            </div>
          )}

          {topics.length > 0 && (
            <div style={{ margin: '0.75rem 0' }}>
              <strong>Key topics:</strong> {topics.join(', ')}
            </div>
          )}

          <div className={styles.actionRow} style={{ marginTop: '1.25rem' }}>
            <Link
              href={`/sign-in?next=${encodeURIComponent(resumePath)}`}
              className={styles.primaryAction}
            >
              Sign in to start mock test
            </Link>
            <Link
              href={`/mock-tests/${encodeURIComponent(examKey)}`}
              className={styles.secondaryAction}
            >
              All {set.examName} Mock Tests
            </Link>
            <Link
              href={`/papers/${encodeURIComponent(examKey)}`}
              className={styles.secondaryAction}
            >
              {set.examName} Previous Year Papers
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className={paperStyles.page}>
      <MockTestPractice
        key={initialAttemptId ?? `${examKey}/${setSlug}`}
        set={set}
        initialAttemptId={initialAttemptId}
      />
    </div>
  );
}
