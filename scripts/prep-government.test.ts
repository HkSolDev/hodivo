import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { governmentPrepErrors } from '../lib/prep/government.js';

// Broken copies are edited freely, so they stay untyped.
type Loose = ReturnType<typeof JSON.parse>;
const file = readFileSync('content/prep/government.json', 'utf8');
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
    [
      'bad language',
      (t) => (t.subjects[0].videos = [{ ...video, language: 'Hindi' }]),
    ],
    [
      'bad youtubeId',
      (t) => (t.subjects[0].videos = [{ ...video, youtubeId: 12345678901 }]),
    ],
    ['duplicate', (t) => (t.subjects[0].videos = [video, video])],
    ['published without video', (t) => (t.published = true)],
    ['known subject keys', (t) => (t.jobs[0].covers = ['machines'])],
    ['no evidence', (t) => (t.jobs[0].evidence = '')],
    ['bad approvedOn', (t) => (t.jobs[0].approvedOn = '2026-02-30')],
    ['bad evidenceUrl', (t) => (t.jobs[0].evidenceUrl = 'https://?')],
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
