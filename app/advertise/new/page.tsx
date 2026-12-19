import React from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { AdEditor } from './ad-editor';
import styles from '../advertise.module.css';

export const metadata = publicPageMetadata({
  title: 'Create an ad',
  description:
    'Add an image and destination link and preview your ad on Hodivo.',
  pathname: '/advertise/new',
  robots: { index: false, follow: false },
});

export default function AdEditorPage() {
  return (
    <div className={styles.page}>
      <header>
        <h1>Create an ad</h1>
        <p>Add your image and link to see how your ad could look on Hodivo.</p>
      </header>
      <AdEditor />
    </div>
  );
}
