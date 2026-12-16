import React from 'react';
import type { Metadata } from 'next';
import { TimedMockDemo } from '../../../components/mock-tests/timed-mock-demo';
import paperStyles from '../../../components/papers/papers.module.css';

export const metadata: Metadata = {
  title: 'Timed Demo · Illustrative Questions',
  description:
    'Local timed mock demo with shared section clocks and server-side grading.',
  robots: { index: false, follow: false },
};

export default function TimedDemoPage() {
  return (
    <div className={paperStyles.page}>
      <TimedMockDemo />
    </div>
  );
}
