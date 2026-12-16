import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { fetchMockTestSet } from '../../../../components/mock-tests/mock-test-data';
import { MockTestPractice } from '../../../../components/mock-tests/mock-test-practice';
import paperStyles from '../../../../components/papers/papers.module.css';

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
    description: `${set.examName} ${set.examCycleYear} ${set.stageLabel} ${set.paperTypeLabel} untimed practice set.`,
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

  return (
    <div className={paperStyles.page}>
      <MockTestPractice set={set} />
    </div>
  );
}
