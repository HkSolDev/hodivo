import type { GovernmentCourse } from './types';

const list = new Intl.ListFormat('en');

// Search results must not promise what a course lacks, so the description is
// built from what the course holds. See docs/ADSENSE_REVIEW.md.
export function courseDescription(
  name: string,
  course: Pick<GovernmentCourse, 'subjects' | 'papers' | 'practiceExamKey'>,
) {
  const parts = course.subjects.flatMap((subject) => [
    subject,
    ...subject.topics,
  ]);
  const extras = [
    parts.some((part) => part.videos.length) && 'videos',
    'a progress tracker',
    course.practiceExamKey &&
      parts.some((part) => part.practiceSets.length) &&
      'practice questions',
    course.papers.length > 0 && 'previous year papers',
  ].filter((extra): extra is string => Boolean(extra));
  return `${name} syllabus by subject and topic, with ${list.format(extras)}.`;
}

export const courseListDescription = (familyNames: string) =>
  `Syllabus feels endless? Prepare for ${familyNames ? `${familyNames} exams` : 'government exams'} free, topic by topic, and track what you've finished.`;
