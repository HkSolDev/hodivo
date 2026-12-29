import test from 'node:test';
import assert from 'node:assert/strict';
import {
  courseDescription,
  courseListDescription,
} from '../lib/prep/description';

const course = (has: boolean) => ({
  practiceExamKey: has ? 'gate-ee' : null,
  papers: has ? [{ id: '1', examKey: 'gate', slug: 's', title: 't' }] : [],
  subjects: [
    {
      id: 's',
      title: 'Maths',
      marks: null,
      videos: [],
      reading: null,
      practiceSets: has ? [{ setSlug: 'a', questionCount: 5 }] : [],
      topics: [],
    },
  ],
});

test('a course description promises only what the course holds', () => {
  assert.equal(
    courseDescription('SSC CGL', course(false)),
    'SSC CGL syllabus by subject and topic, with a progress tracker.',
  );
  assert.equal(
    courseDescription('GATE EE', course(true)),
    'GATE EE syllabus by subject and topic, with a progress tracker, practice questions, and previous year papers.',
  );
  assert.doesNotMatch(courseListDescription('GATE and SSC'), /paper|practice/);
});
