import React from 'react';
import Link from 'next/link';
import { headers } from 'next/headers';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import {
  fetchSignedInEmail,
  readOptionalCookie,
} from '@/lib/advertise/session-email';
import { AdEditor } from './ad-editor';
import styles from '../advertise.module.css';

export const dynamic = 'force-dynamic';

export const metadata = publicPageMetadata({
  title: 'Create an ad',
  description:
    'Add an image and destination link and preview your ad on Hodivo.',
  pathname: '/advertise/new',
  robots: { index: false, follow: false },
});

export default async function AdEditorPage({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string | string[] }>;
}) {
  const { draft } = await searchParams;
  const prefillEmail = await fetchSignedInEmail(
    await readOptionalCookie(headers),
  );
  return (
    <div className={styles.page}>
      <header className={styles.actionRow}>
        <div>
          <h1>
            {typeof draft === 'string' ? 'Edit ad draft' : 'Create an ad'}
          </h1>
          <p className={styles.subtitle}>
            Preview how your ad could look on Hodivo.
          </p>
        </div>
        <Link className="button button-secondary" href="/advertise/my-ads">
          My ads
        </Link>
      </header>
      <AdEditor
        draftId={typeof draft === 'string' ? draft : undefined}
        prefillEmail={prefillEmail}
      />
    </div>
  );
}
