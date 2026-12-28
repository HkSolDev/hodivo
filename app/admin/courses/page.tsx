import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { OperatorAccessRequired } from '@/components/admin/operator-access-required';
import type { CourseSummary } from '@/lib/prep/types';
import { CoursePublisher } from './course-publisher';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Courses — Admin',
  robots: { index: false, follow: false, nocache: true },
};

export default async function AdminCoursesPage() {
  const cookie = (await headers()).get('cookie');
  if (!cookie) return <OperatorAccessRequired />;

  const backend = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
  let courses: CourseSummary[] | null = null;
  try {
    const res = await fetch(`${backend}/api/admin/government-prep`, {
      headers: { cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 401 || res.status === 403)
      return <OperatorAccessRequired />;
    if (res.ok) courses = (await res.json()).courses as CourseSummary[];
  } catch {
    // Shown below: the list could not be loaded.
  }

  return <CoursePublisher initialCourses={courses} />;
}
