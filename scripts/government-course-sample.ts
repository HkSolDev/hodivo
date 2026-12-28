// A small course that passes every rule, for tests to copy and break.
const video = {
  youtubeId: '00000000001',
  title: 'Basics',
  language: 'hi',
  minutes: 12,
  kind: 'MAIN',
};

const topic = (key: string) => ({
  key,
  title: key,
  official: null,
  practice: [],
  videos: [video],
  reading: [],
  notes: null,
});

const subject = (key: string, topics: string[]) => ({
  key,
  title: key,
  marks: null,
  needs: [],
  syllabusUrl: 'https://example.org/syllabus',
  practiceSections: [],
  topics: topics.map(topic),
  videos: [],
  reading: [],
});

export const sampleCourse = (id = 'in-ssc-cgl', exam = 'cgl') => ({
  names: { ssc: 'SSC', [exam]: exam.toUpperCase() },
  course: {
    id,
    country: 'IN',
    family: 'ssc',
    exam,
    branch: null,
    level: 'BACHELORS',
    aliases: [],
    published: true,
    syllabus: {
      year: 2026,
      url: 'https://example.org/syllabus',
      checkedOn: '2026-12-28',
    },
    practiceExamKey: null,
    paperExamKey: null,
    orderNote: 'Suggested order.',
    subjects: [
      subject('maths', ['percentage', 'ratio']),
      subject('english', ['tenses']),
    ],
  },
});
