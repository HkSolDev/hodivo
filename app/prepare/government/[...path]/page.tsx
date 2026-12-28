import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import {
  RoleProgressBar,
  StageNumber,
} from '@/components/corporate/prepare/role-progress';
import { Icon } from '@/components/corporate/shared/icons';
import { PrepSubject } from '@/components/prep/subject';
import { readCourseAt } from '@/lib/prep/api';
import { stageDoneKey } from '@/lib/corporate/prepare';

type Props = { params: Promise<{ path: string[] }> };

const loadCourse = cache((path: string) => readCourseAt(path.split('/')));

const title = (names: unknown, ...keys: (string | null)[]) =>
  keys
    .filter((key): key is string => Boolean(key))
    .map((key) => (names as Record<string, string>)[key])
    .join(' ');

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const path = (await params).path.join('/');
  const course = await loadCourse(path);
  if (!course) return { title: 'Course not found', robots: { index: false } };
  const name = title(course.names, course.family, course.exam, course.branch);
  return {
    ...publicPageMetadata({
      title: `${name} preparation`,
      description: `${name} syllabus by subject and topic, with practice and previous year papers.`,
      pathname: `/prepare/government/${path}`,
      origin: process.env.SITE_URL,
    }),
    ...(course.published ? {} : { robots: { index: false } }),
  };
}

export default async function GovernmentCoursePage({ params }: Props) {
  const course = await loadCourse((await params).path.join('/'));
  if (!course) notFound();

  const topicIds = course.subjects.flatMap((s) => s.topics.map((t) => t.id));

  return (
    <article className="corp-page corp-role-page">
      <header className="corp-page-header">
        <h1>
          {title(course.names, course.family, course.exam, course.branch)}
        </h1>
        <p className="corp-subtitle">
          {course.orderNote}{' '}
          <a
            href={course.syllabusUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Official syllabus {course.syllabusYear}
          </a>
        </p>
        {!course.published && (
          <p className="corp-muted">Draft preview. Not visible to students.</p>
        )}
        <RoleProgressBar roleId={course.id} stageKeys={topicIds} unit="topic" />
      </header>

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
            />
          </details>
        ))}
      </div>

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
                <Link href={`/jobs/${job.slug ?? job.id}`}>{job.postName}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
