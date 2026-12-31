import type { Metadata } from 'next';
import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { ActionButton } from '@/components/ui/action-button';
import { plural } from '@/lib/corporate/prepare';
import { readCourses } from '@/lib/prep/api';
import { courseListDescription } from '@/lib/prep/description';
import { coursePath } from '@/lib/prep/progress';

function familyNamesOf(courses: Awaited<ReturnType<typeof readCourses>>) {
  return new Intl.ListFormat('en').format(
    new Set(courses.map((course) => course.names[course.family]!)),
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const courses = await readCourses().catch(() => []);
  return publicPageMetadata({
    title: 'Government exam preparation',
    description: courseListDescription(familyNamesOf(courses)),
    pathname: '/prepare/government',
    origin: process.env.SITE_URL,
    // With no course published yet there is nothing here to search for.
    robots: courses.length ? undefined : { index: false, follow: true },
  });
}

export default async function GovernmentCoursesPage() {
  const courses = await readCourses();
  const families = [...new Set(courses.map((course) => course.family))];
  const familyNames = familyNamesOf(courses);

  return (
    <div className="corp-page corp-role-page">
      <header className="corp-page-header">
        <h1>Government exam preparation</h1>
        {courses.length > 0 && (
          <p className="corp-subtitle">
            A thick syllabus and no idea where to begin? Choose from{' '}
            {plural(courses.length, 'course')} for {familyNames} exams, for
            anyone preparing who wants to see what to study. Open a course to
            see its syllabus by subject and topic, and tick off topics as you
            finish them. Some courses also have videos, practice or previous
            year papers.
          </p>
        )}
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
                    href={`/prepare/government/${coursePath({ family, exam, branch })}`}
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
