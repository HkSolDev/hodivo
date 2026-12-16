import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  getMockTestSetForClient,
  getStoredQuestionsForSet,
} from '../../../../src/lib/mock-tests';
import { localMockTestAttemptStore } from '../../../../src/lib/mock-test-rules';
import { MockTestPractice } from '../../../../components/mock-tests/mock-test-practice';
import paperStyles from '../../../../components/papers/papers.module.css';

export async function generateMetadata(props: {
  params: Promise<{ examKey: string; setSlug: string }>;
}): Promise<Metadata> {
  const { examKey, setSlug } = await props.params;
  const set = getMockTestSetForClient(examKey, setSlug);
  if (!set) {
    return {
      title: 'Mock Test Not Found',
      robots: { index: false, follow: false },
    };
  }
  return {
    title: set.title,
    description: `${set.examName} ${set.examCycleYear} ${set.stageLabel} ${set.paperTypeLabel} practice set.`,
    robots: { index: false, follow: false },
  };
}

export default async function MockTestPracticePage(props: {
  params: Promise<{ examKey: string; setSlug: string }>;
}) {
  const { examKey, setSlug } = await props.params;
  const set = getMockTestSetForClient(examKey, setSlug);
  const stored = getStoredQuestionsForSet(examKey, setSlug);
  if (!set || !stored) {
    notFound();
  }

  const attempt = localMockTestAttemptStore.startAttempt({
    examKey,
    setSlug,
    title: stored.title,
    questions: stored.questions,
    rule: null,
  });

  return (
    <div className={paperStyles.page}>
      <MockTestPractice set={set} initialAttemptId={attempt.attemptId} />
    </div>
  );
}
