import { publicPageMetadata } from '@/components/jobs/job-sharing';
import styles from '../advertise.module.css';
import { MyAds } from './my-ads';

export const metadata = publicPageMetadata({
  title: 'My ads',
  description: 'Manage your Hodivo ad drafts.',
  pathname: '/advertise/my-ads',
  robots: { index: false, follow: false },
});

export default function MyAdsPage() {
  return (
    <div className={styles.page}>
      <MyAds showSimulator={process.env.NODE_ENV === 'development'} />
    </div>
  );
}
