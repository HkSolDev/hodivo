import type { Metadata } from 'next';
import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { ActionButton } from '@/components/ui/action-button';
import { readCourses } from '@/lib/prep/api';

export const metadata: Metadata = publicPageMetadata({
  title: 'Government exam preparation',
  description: 'Syllabus, videos, practice and previous year papers by exam.',
  pathname: '/prepare/government',
  origin: process.env.SITE_URL,
});

export default async function GovernmentCoursesPage() {
  const courses = await readCourses();
  const families = [...new Set(courses.map((course) => course.family))];

  return (
    <div className="corp-page corp-role-page">
      <header className="corp-page-header">
        <h1>Government exam preparation</h1>
        <p className="corp-subtitle">Pick your exam, then your branch.</p>
      </header>

      {families.map((family) => (
        <section key={family} className="corp-prep-jobs">
          <h2>
            {courses.find((course) => course.family === family)!.names[family]}
          </h2>
          <ul className="corp-prep-links">
            {courses
              .filter((course) => course.family === family)
              .map(({ id, names, exam, branch }) => (
                <li key={id}>
                  <Link
                    href={`/prepare/government/${[family, exam, branch].filter(Boolean).join('/')}`}
                  >
                    {[exam, branch]
                      .filter((key): key is string => Boolean(key))
                      .map((key) => names[key])
                      .join(' ') || names[family]}
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}

      {courses.length === 0 && (
        <>
          <p className="corp-muted">
            Courses are being prepared. You can practise now.
          </p>
          <div className="gov-prep-actions">
            <ActionButton href="/papers">Previous year papers</ActionButton>
            <ActionButton href="/mock-tests" variant="secondary">
              Mock tests
            </ActionButton>
          </div>
        </>
      )}
    </div>
  );
}
