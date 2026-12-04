import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  examUpdateDetailMetadata,
  fetchExamUpdateDetail,
  isValidExamUpdateSlug,
} from '../../../components/exam-updates/exam-updates-data';
import { ExamUpdateDetailView } from '../../../components/exam-updates/exam-updates-detail';

const loadExamUpdate = cache(async (slug: string) =>
  fetchExamUpdateDetail(slug),
);

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  if (!isValidExamUpdateSlug(slug)) {
    return {
      title: 'Exam update not found',
      robots: { index: false, follow: false },
    };
  }
  const update = await loadExamUpdate(slug);
  if (!update) {
    return {
      title: 'Exam update not found',
      robots: { index: false, follow: false },
    };
  }
  return examUpdateDetailMetadata(update, process.env.SITE_URL);
}

export default async function ExamUpdateDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  if (!isValidExamUpdateSlug(slug)) {
    notFound();
  }

  const update = await loadExamUpdate(slug);
  if (update === null) {
    notFound();
  }
  if (update === undefined) {
    throw new Error('Exam update temporarily unavailable');
  }

  return <ExamUpdateDetailView update={update} />;
}
