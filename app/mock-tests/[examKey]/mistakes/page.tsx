import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import {
  fetchMistakeCount,
  fetchMockTestExamPage,
  fetchOpenAttempt,
} from '../../../../components/mock-tests/mock-test-data';
import { MockTestPractice } from '../../../../components/mock-tests/mock-test-practice';
import paperStyles from '../../../../components/papers/papers.module.css';
import { hasSession } from '@/lib/auth/server-session';
import { resumeLabel } from '../../../../src/lib/mock-history';
import { MISTAKES_SLUG } from '../../../../src/lib/mock-practice';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Retry my mistakes',
  robots: { index: false, follow: false, nocache: true },
};

export default async function MistakesPage(props: {
  params: Promise<{ examKey: string }>;
  searchParams: Promise<{ attemptId?: string | string[] }>;
}) {
  const [{ examKey }, { attemptId }, requestHeaders] = await Promise.all([
    props.params,
    props.searchParams,
    headers(),
  ]);
  const { data, unavailable } = await fetchMockTestExamPage(examKey);
  if (unavailable) throw new Error('Mock tests are temporarily unavailable');
  if (!data) notFound();

  const { examName } = data.exam;
  const title = `${examName} · Retry my mistakes`;
  const examPath = `/mock-tests/${encodeURIComponent(examKey)}`;
  const resumeId = typeof attemptId === 'string' ? attemptId : null;
  const notice = (message: string, href: string, action: string) => (
    <div className={paperStyles.page}>
      <h1>{title}</h1>
      <p>{message}</p>
      <Link href={href} className="button button-primary button-auto">
        {action}
      </Link>
    </div>
  );
  const signIn = () => {
    const path = `${examPath}/${MISTAKES_SLUG}`;
    const next = resumeId
      ? `${path}?attemptId=${encodeURIComponent(resumeId)}`
      : path;
    return notice(
      'Sign in to retry the questions you got wrong.',
      `/sign-in?next=${encodeURIComponent(next)}`,
      'Sign in',
    );
  };

  if (!(await hasSession(requestHeaders))) return signIn();
  // A saved session is resumed even when no mistakes are left.
  const cookie = requestHeaders.get('cookie') ?? '';
  const [count, openAttempt] = resumeId
    ? [0, null]
    : await Promise.all([
        fetchMistakeCount(examKey, cookie),
        fetchOpenAttempt(examKey, MISTAKES_SLUG, cookie),
      ]);
  if (count === 'signed-out') return signIn();
  if (count === 'unavailable')
    return openAttempt
      ? notice(
          'The mistake count is temporarily unavailable. You can still resume your saved session.',
          `${examPath}/${MISTAKES_SLUG}?attemptId=${encodeURIComponent(openAttempt.id)}`,
          resumeLabel(openAttempt.msLeft),
        )
      : notice(
          'Your mistakes are temporarily unavailable. Please try again shortly.',
          examPath,
          `Back to ${examName}`,
        );
  if (!resumeId && !count && !openAttempt)
    return notice(
      'No mistakes left to retry. Finish a mock test and wrong answers will show up here. Just finished a test? Refresh in a moment.',
      examPath,
      `Back to ${examName}`,
    );

  return (
    <div className={paperStyles.page}>
      <MockTestPractice
        key={resumeId ?? examKey}
        initialAttemptId={resumeId}
        openAttempt={openAttempt}
        set={{
          examKey,
          examName,
          setSlug: MISTAKES_SLUG,
          kind: 'mistakes',
          title,
          stageLabel: '',
          paperTypeLabel: '',
          examCycleYear: 0,
          sittingDate: null,
          shift: null,
          verificationStatus: 'verified',
          previewNote: '',
          questionCount: count,
          sections: [],
          topicLabels: [],
        }}
      />
    </div>
  );
}
