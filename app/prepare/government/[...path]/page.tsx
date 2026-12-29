import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import {
  jobDisplayName,
  publicPageMetadata,
} from '@/components/jobs/job-sharing';
import { paperBreadcrumbJsonLd } from '@/components/papers/papers-data';
import {
  RoleProgressBar,
  StageNumber,
} from '@/components/corporate/prepare/role-progress';
import { Icon } from '@/components/corporate/shared/icons';
import { StartButton } from '@/components/prep/start-button';
import { PrepSubject } from '@/components/prep/subject';
import { SubjectCount } from '@/components/prep/subject-count';
import { Syllabus } from '@/components/prep/syllabus';
import { readCourseAt } from '@/lib/prep/api';
import { courseDescription } from '@/lib/prep/description';
import { stageDoneKey } from '@/lib/corporate/prepare';
import { jsonLdHtml } from '@/lib/json-ld';

type Props = {
  params: Promise<{ path: string[] }>;
};

const loadCourse = cache((path: string) => readCourseAt(path.split('/')));

const title = (names: unknown, ...keys: (string | null)[]) =>
  keys
    .filter((key): key is string => Boolean(key))
    .map((key) => (names as Record<string, string>)[key])
    .join(' ');

export async function generateMetadata({
  params,
}: Pick<Props, 'params'>): Promise<Metadata> {
  const path = (await params).path.join('/');
  const course = await loadCourse(path);
  if (!course) return { title: 'Course not found', robots: { index: false } };
  const name = title(course.names, course.family, course.exam, course.branch);
  return {
    ...publicPageMetadata({
      title: `${name} preparation`,
      description: courseDescription(name, course),
      pathname: `/prepare/government/${path}`,
      origin: process.env.SITE_URL,
    }),
    ...(course.published ? {} : { robots: { index: false } }),
  };
}

export default async function GovernmentCoursePage({ params }: Props) {
  const path = (await params).path.join('/');
  const course = await loadCourse(path);
  if (!course) notFound();
  const address = `/prepare/government/${path}`;
  const topics = course.subjects.flatMap((s) =>
    s.topics.map(({ id, title }) => ({ id, title })),
  );
  const topicIds = topics.map((topic) => topic.id);
  const keys = topicIds.map((id) => stageDoneKey(course.id, id));

  return (
    <article className="corp-page corp-role-page">
      {course.published && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdHtml(
              paperBreadcrumbJsonLd([
                { name: 'Home', path: '/' },
                {
                  name: 'Government exam preparation',
                  path: '/prepare/government',
                },
                {
                  name: title(
                    course.names,
                    course.family,
                    course.exam,
                    course.branch,
                  ),
                  path: address,
                },
              ]),
            ),
          }}
        />
      )}
      <Link href="/prepare/government" className="corp-back">
        <Icon name="back" size={16} />
        <span>All courses</span>
      </Link>

      <header className="corp-page-header">
        <h1>
          {title(course.names, course.family, course.exam, course.branch)}
        </h1>
        <p className="corp-subtitle">{course.orderNote}</p>
        {!course.published && (
          <p className="corp-muted">Draft preview. Not visible to students.</p>
        )}
        <RoleProgressBar roleId={course.id} stageKeys={topicIds} unit="topic" />
      </header>

      <div className="gov-continue">
        <StartButton courseId={course.id} topics={topics} />
        <Syllabus
          subjects={course.subjects}
          sourceUrl={course.syllabusUrl}
          year={course.syllabusYear}
        />
      </div>

      <div className="corp-prep-stages">
        {course.subjects.map((subject, index) => (
          <details
            key={subject.id}
            name="gov-subject"
            className="corp-card corp-prep-stage"
            open={index === 0}
          >
            <summary className="corp-prep-summary">
              <StageNumber
                entryKey={subject.topics.map((topic) =>
                  stageDoneKey(course.id, topic.id),
                )}
                number={index + 1}
              />
              <span className="corp-prep-stage-title">{subject.title}</span>
              <SubjectCount
                keys={subject.topics.map((topic) =>
                  stageDoneKey(course.id, topic.id),
                )}
              />
              <Icon
                name="chevron"
                size={18}
                className="corp-icon corp-prep-chevron"
              />
            </summary>
            <PrepSubject
              courseId={course.id}
              examKey={course.practiceExamKey}
              subject={subject}
              keys={keys}
            />
          </details>
        ))}
      </div>
      <p className="corp-muted">
        Source:{' '}
        <a href={course.syllabusUrl} target="_blank" rel="noopener noreferrer">
          official {course.syllabusYear} syllabus
        </a>
      </p>

      {course.papers.length > 0 && (
        <section className="corp-prep-jobs" aria-labelledby="papers">
          <h2 id="papers">Previous year papers</h2>
          <ul className="corp-prep-links">
            {course.papers.map((paper) => (
              <li key={paper.id}>
                <Link href={`/papers/${paper.examKey}/${paper.slug}`}>
                  {paper.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {course.jobs.length > 0 && (
        <section className="corp-prep-jobs" aria-labelledby="jobs">
          <h2 id="jobs">Open jobs for your degree</h2>
          <p className="corp-muted">
            Your degree qualifies. The selection may use a different exam.
          </p>
          <ul className="corp-prep-links">
            {course.jobs.map((job) => (
              <li key={job.id}>
                <Link href={`/jobs/${job.slug ?? job.id}`}>
                  {jobDisplayName(job)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
