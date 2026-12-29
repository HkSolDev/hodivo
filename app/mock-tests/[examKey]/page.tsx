import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fetchMockTestExamPage } from '../../../components/mock-tests/mock-test-data';
import { MockTestExamView } from '../../../components/mock-tests/mock-test-exam-view';
import { jsonLdHtml } from '@/lib/json-ld';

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
  const canonical = `https://hodivo.app/mock-tests/${data.exam.examKey}`;
  const title = `${data.exam.examName} Free Mock Tests & PYQ Practice`;
  const description = `Practice ${data.exam.examFullName} previous-year papers, sectional tests, and topic-wise question bank on Hodivo.`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${title} | Hodivo`,
      description,
      url: canonical,
      type: 'website',
    },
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

  const canonical = `https://hodivo.app/mock-tests/${data.exam.examKey}`;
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
            name: data.exam.examName,
            item: canonical,
          },
        ],
      },
      {
        '@type': 'CollectionPage',
        name: `${data.exam.examName} Free Mock Tests & PYQ Practice`,
        url: canonical,
        description: `${data.exam.examFullName} previous-year papers and topic-wise practice on Hodivo.`,
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }}
      />
      <MockTestExamView data={data} />
    </>
  );
}
