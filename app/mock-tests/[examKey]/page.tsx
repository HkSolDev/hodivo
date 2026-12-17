import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fetchMockTestExamPage } from '../../../components/mock-tests/mock-test-data';
import { MockTestExamView } from '../../../components/mock-tests/mock-test-exam-view';

export const revalidate = 21600;

export function generateStaticParams() {
  return [];
}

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
  const { data, unavailable } = await fetchMockTestExamPage(examKey);
  if (unavailable) {
    throw new Error('Mock tests are temporarily unavailable');
  }
  if (!data) {
    notFound();
  }

  return <MockTestExamView data={data} />;
}
