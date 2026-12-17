import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ProfileForm } from '@/components/profile/profile-form';
import { ProfileReview } from '@/components/profile/profile-review';
import { ProfileJobsSection } from '@/components/results/profile-jobs-section';
import { headers } from 'next/headers';
import {
  ProfileAccess,
  SignedOutProfile,
} from '@/components/profile/profile-access';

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
  const cookie = (await headers()).get('cookie');
  let signedIn = false;
  if (cookie) {
    try {
      const backend =
        process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
      const response = await fetch(`${backend}/api/auth/get-session`, {
        headers: { cookie },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      const session: unknown = response.ok ? await response.json() : null;
      signedIn =
        !!session &&
        typeof session === 'object' &&
        'user' in session &&
        !!session.user &&
        typeof session.user === 'object' &&
        'id' in session.user &&
        typeof session.user.id === 'string';
    } catch {
      // A failed verification must never reveal the private form.
    }
  }
  if (!signedIn || !cookie) return <SignedOutProfile />;
  return (
    <ProfileAccess>
      <ProfileForm />
      <ProfileJobsSection />
      <Suspense fallback={<p>Loading mock test attempts…</p>}>
        <MockTestAttempts cookie={cookie} />
      </Suspense>
      <Link href="/saved">Saved jobs</Link>
    </ProfileAccess>
  );
}

async function MockTestAttempts({ cookie }: { cookie: string }) {
  let attempts:
    | {
        id: string;
        status: string;
        updatedAt: string;
        set: { examKey: string; setSlug: string; title: string };
      }[]
    | null = null;
  try {
    const backend = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
    const response = await fetch(`${backend}/api/mock-tests/attempts`, {
      headers: { cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data.attempts)) attempts = data.attempts;
    }
  } catch {
    // The rest of the profile is available if attempt history is down.
  }

  return (
    <section aria-labelledby="mock-test-attempts">
      <h2 id="mock-test-attempts">Mock test attempts</h2>
      {attempts === null ? (
        <p>Attempt history is temporarily unavailable.</p>
      ) : attempts.length === 0 ? (
        <p>You don’t have any saved mock test attempts yet.</p>
      ) : (
        <ul>
          {attempts.map(({ id, status, set, updatedAt }) => (
            <li key={id}>
              <Link
                href={`/mock-tests/${encodeURIComponent(set.examKey)}/${encodeURIComponent(set.setSlug)}?attemptId=${encodeURIComponent(id)}`}
              >
                {status === 'finalized' ? 'Review' : 'Resume'} {set.title}
              </Link>
              {' · '}
              <time dateTime={updatedAt}>
                {new Intl.DateTimeFormat('en-IN', {
                  dateStyle: 'medium',
                  timeZone: 'Asia/Kolkata',
                }).format(new Date(updatedAt))}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
