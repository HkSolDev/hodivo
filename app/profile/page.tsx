import type { Metadata } from 'next';
import Link from 'next/link';
import { MyAdsLink } from '@/components/auth/my-ads-link';
import { EmailInterests } from '@/components/profile/email-interests';
import { ProfileForm } from '@/components/profile/profile-form';
import { ProfileReview } from '@/components/profile/profile-review';
import { ProfileJobsSection } from '@/components/results/profile-jobs-section';
import { headers } from 'next/headers';
import {
  ProfileAccess,
  SignedOutProfile,
} from '@/components/profile/profile-access';
import { hasSession } from '@/lib/auth/server-session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Your Profile',
  description:
    'Enter your qualifications and details to check eligibility matches.',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function ProfilePage() {
  if (
    process.env.APTUS_LOCAL_REVIEW === '1' &&
    process.env.NODE_ENV === 'development'
  )
    return (
      <>
        <ProfileReview />
        <Link href="/saved">Saved jobs</Link>
      </>
    );
  if (!(await hasSession(await headers()))) return <SignedOutProfile />;
  return (
    <ProfileAccess>
      <ProfileForm />
      <EmailInterests />
      <ProfileJobsSection />
      <Link href="/profile/mock-test-history" prefetch={false}>
        Mock test history
      </Link>
      <Link href="/saved">Saved jobs</Link>
      <MyAdsLink className="button button-secondary" />
    </ProfileAccess>
  );
}
