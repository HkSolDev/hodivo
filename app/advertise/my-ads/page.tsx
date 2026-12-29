import { headers } from 'next/headers';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import {
  fetchSignedInEmail,
  readOptionalHeaders,
} from '@/lib/advertise/session-email';
import styles from '../advertise.module.css';
import { MyAds } from './my-ads';

export const dynamic = 'force-dynamic';

export const metadata = publicPageMetadata({
  title: 'My ads',
  description: 'Manage your Hodivo ad drafts.',
  pathname: '/advertise/my-ads',
  robots: { index: false, follow: false },
});

export default async function MyAdsPage() {
  const prefillEmail = await fetchSignedInEmail(
    await readOptionalHeaders(headers),
  );
  return (
    <div className={styles.page}>
      <MyAds
        showSimulator={process.env.NODE_ENV === 'development'}
        prefillEmail={prefillEmail}
      />
    </div>
  );
}
