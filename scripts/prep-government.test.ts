import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { governmentPrepErrors as prepErrors } from '../lib/prep/government.js';

// Broken copies are edited freely, so they stay untyped.
type Loose = ReturnType<typeof JSON.parse>;
const file = readFileSync('content/prep/government.json', 'utf8');
const bank = 'content/mock-tests/papers';
const questions = readdirSync(bank)
  .filter((name) => name.startsWith('gate-ee-'))
  .flatMap(
    (name) => JSON.parse(readFileSync(`${bank}/${name}`, 'utf8')).questions,
  );
const practice = new Set<string>(
  questions.flatMap((q: Loose) => [
    q.sectionId,
    `${q.sectionId}--${q.topicId}`,
  ]),
);
const governmentPrepErrors = (data: unknown) => prepErrors(data, practice);
const video = {
  youtubeId: 'dQw4w9WgXcQ',
  title: 'Transformers basics',
  language: 'hi',
  minutes: 12,
  kind: 'MAIN',
};

test('the government preparation file is valid', () => {
  assert.deepEqual(governmentPrepErrors(JSON.parse(file)), []);
});

test('wrong hand-entered data is rejected', () => {
  const broken: [string, (track: Loose) => void][] = [
    ['bad country', (t) => (t.country = 'India')],
    ['missing country', (t) => delete t.country],
    ['unknown field', (t) => (t.subjects[0].vidoes = [])],
    ['bad level', (t) => (t.level = 'DEGREE')],
    ['bad marks', (t) => (t.subjects[0].marks = 2 ** 31)],
    ['no questions for', (t) => (t.practiceExamKey = null)],
    [
      'no questions for',
      (t) =>
        (t.subjects[0].practiceSections = t.subjects[0].topics[0].practice),
    ],
    [
      'no questions for',
      (t) =>
        (t.subjects[0].topics[0].practice = t.subjects[0].practiceSections),
    ],
    [
      'bad language',
      (t) => (t.subjects[0].videos = [{ ...video, language: 'Hindi' }]),
    ],
    [
      'bad youtubeId',
      (t) => (t.subjects[0].videos = [{ ...video, youtubeId: 12345678901 }]),
    ],
    ['duplicate', (t) => (t.subjects[0].videos = [video, video])],
    [
      'published without video',
      (t) => {
        t.published = true;
        t.subjects[0].videos = [];
        for (const topic of t.subjects[0].topics) topic.videos = [];
      },
    ],
    ['no questions for', (t) => (t.subjects[0].practiceSections = ['maths'])],
    ['bad address part', (t) => (t.branch = { toString: 0 })],
    ['bad id', (t) => (t.id = { toString: 0 })],
    [
      'needs must name earlier',
      (t) => (t.subjects[0].needs = ['power-systems']),
    ],
    ['no name for', (t) => (t.branch = 'mechanical')],
  ];
  for (const [expected, breakIt] of broken) {
    const data = JSON.parse(file);
    breakIt(data.tracks[0]);
    assert.match(governmentPrepErrors(data).join('\n'), new RegExp(expected));
  }
});

test('an emptied catalogue is rejected', () => {
  const errors = governmentPrepErrors({ names: {}, tracks: [] });
  assert.deepEqual(errors, ['file: no tracks']);
});

test('two tracks cannot share an address', () => {
  const data = JSON.parse(file);
  data.tracks.push({ ...data.tracks[0], id: 'copy' });
  assert.match(governmentPrepErrors(data).join('\n'), /address clash/);
});

// The fixture is text extracted from the official PDFs. A dropped, added or
// retyped word in any topic fails here.
test('GATE EE topics hold exactly the official syllabus', () => {
  const squeeze = (text: string) => text.replace(/\s+/g, '');
  const official = readFileSync('tests/fixtures/prep/gate-ee-2027.txt', 'utf8')
    .split(/^## /m)
    .slice(1)
    .map((block) => {
      const [key, ...body] = block.split('\n');
      return [key, squeeze(body.join(' '))];
    });
  const track: Loose = JSON.parse(file).tracks[0];
  assert.deepEqual(
    track.subjects.map((subject: Loose) => [
      subject.key,
      squeeze(subject.topics.map((topic: Loose) => topic.official).join(' ')),
    ]),
    official,
  );
  assert.deepEqual(
    track.subjects.flatMap((s: Loose) => (s.marks ? [[s.key, s.marks]] : [])),
    [
      ['engineering-mathematics', 13],
      ['general-aptitude', 15],
    ],
  );
});

// A question bank topic that nobody linked would silently never be practised.
test('every mock question topic is linked to a syllabus topic', () => {
  const linked = new Set(
    JSON.parse(file).tracks[0].subjects.flatMap((s: Loose) =>
      s.topics.flatMap((t: Loose) => t.practice),
    ),
  );
  const unlinked = [...practice].filter(
    (id) => id.includes('--') && !linked.has(id),
  );
  // "Miscellaneous" fits no single topic; subject practice still includes it.
  assert.deepEqual(unlinked, ['analog-electronics--miscellaneous']);
});

test('good to read links are checked, and a short list', () => {
  const link = {
    type: 'NOTES',
    title: 'Network theorems',
    source: 'NPTEL',
    url: 'https://nptel.ac.in/courses/108105159',
  };
  const errorsFor = (reading: unknown) => {
    const data = JSON.parse(file);
    data.tracks[0].subjects[0].topics[0].reading = reading;
    return governmentPrepErrors(data).join(' ');
  };
  assert.equal(errorsFor([link]), '');
  assert.match(errorsFor([{ ...link, type: 'PDF' }]), /bad type/);
  assert.match(errorsFor([{ ...link, url: 'http://example.org' }]), /bad url/);
  assert.match(errorsFor([{ ...link, source: '' }]), /no source/);
  assert.match(errorsFor([link, link]), /duplicate/);
  const four = [1, 2, 3, 4].map((n) => ({ ...link, url: `${link.url}/${n}` }));
  assert.match(errorsFor(four), /at most 3/);
});

test('topic notes stay short, and a warning needs a source', () => {
  const watch = {
    text: 'Check the end points of the interval too.',
    source: 'Paul’s Online Notes',
    url: 'https://tutorial.math.lamar.edu/Classes/CalcI/AbsExtrema.aspx',
  };
  const notes = { why: 'Short reason.', master: ['Maxima'], watch };
  const errorsFor = (value: unknown) => {
    const data = JSON.parse(file);
    data.tracks[0].subjects[0].topics[0].notes = value;
    return governmentPrepErrors(data).join(' ');
  };
  assert.equal(errorsFor(notes), '');
  assert.equal(errorsFor(null), '');
  assert.equal(errorsFor({ ...notes, watch: null }), '');
  assert.match(
    errorsFor({ ...notes, why: 'x'.repeat(201) }),
    /why is too long/,
  );
  assert.match(errorsFor({ ...notes, master: [] }), /master/);
  assert.match(errorsFor({ ...notes, master: Array(9).fill('a') }), /master/);
  assert.match(errorsFor({ ...notes, master: ['x'.repeat(61)] }), /master/);
  assert.match(
    errorsFor({ ...notes, watch: { ...watch, url: '' } }),
    /bad warning/,
  );
});
