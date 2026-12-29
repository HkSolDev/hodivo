import { headers } from 'next/headers';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import {
  fetchSignedInEmail,
  readOptionalHeaders,
} from '@/lib/advertise/session-email';
import styles from '../../advertise.module.css';
import { CampaignDetail } from './campaign-detail';

export const dynamic = 'force-dynamic';

export const metadata = publicPageMetadata({
  title: 'Campaign details',
  description: 'Preview your Hodivo ad campaign.',
  pathname: '/advertise/my-ads',
  robots: { index: false, follow: false },
});

export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const prefillEmail = await fetchSignedInEmail(
    await readOptionalHeaders(headers),
  );
  return (
    <div className={styles.page}>
      <CampaignDetail campaignId={id} prefillEmail={prefillEmail} />
    </div>
  );
}
