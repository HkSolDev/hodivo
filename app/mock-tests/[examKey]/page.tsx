import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { fetchMockTestExamPage } from '../../../components/mock-tests/mock-test-data';
import { MockTestExamView } from '../../../components/mock-tests/mock-test-exam-view';

export async function generateMetadata(props: {
  params: Promise<{ examKey: string }>;
}): Promise<Metadata> {
  const { examKey } = await props.params;
  const { data } = await fetchMockTestExamPage(examKey);
  if (!data) {
    return {
      title: 'Exam Not Found',
      robots: { index: false, follow: false },
    };
  }
  return {
    title: `${data.exam.examName} Topic Practice & Question Bank`,
    description: `${data.exam.examFullName} untimed practice sets by paper, section, and topic.`,
    robots: { index: false, follow: false },
  };
}

export default async function MockTestExamPage(props: {
  params: Promise<{ examKey: string }>;
}) {
  const { examKey } = await props.params;
  await connection();
  const { data, unavailable } = await fetchMockTestExamPage(examKey);
  if (unavailable) {
    throw new Error('Mock tests are temporarily unavailable');
  }
  if (!data) {
    notFound();
  }

  return <MockTestExamView data={data} />;
}
