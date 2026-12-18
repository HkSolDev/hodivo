import { readFile } from 'node:fs/promises';

const readJson = async (path) =>
  JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

const paper = await readJson(
  '../content/mock-tests/papers/upsc-epfo-2023-apfc.json',
);
const rule = await readJson(
  '../content/mock-tests/rules/upsc-epfo-rt-2023-v1.json',
);

const fixtureId = 'local-epfo-timer-check';
const durationSeconds = 60;
Object.assign(paper.sourcePaper, {
  sourcePaperId: fixtureId,
  setSlug: fixtureId,
  title: 'Local timer check · 60 seconds',
});
paper.questions = paper.questions.slice(0, 3).map((question, index) => ({
  ...question,
  id: `${fixtureId}-q${index + 1}`,
  sourcePaperId: fixtureId,
}));
paper.questionIds = paper.questions.map(({ id }) => id);

Object.assign(rule, {
  id: fixtureId,
  paperTypeId: fixtureId,
  version: 'local-expiry-1',
  overallDurationSeconds: durationSeconds,
  sourceReference: 'Local test timer based on the EPFO 2023 marking rule',
});

const token = (
  await readFile(new URL('../.hodivo-dev-token', import.meta.url), 'utf8')
).trim();
const response = await fetch(
  'http://127.0.0.1:8081/api/admin/import-mock-tests',
  {
    method: 'POST',
    redirect: 'error',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      paper,
      rule,
      mode: 'rule-bound',
      ruleVersionId: rule.id,
    }),
  },
);

if (!response.ok) {
  throw new Error(
    `Local fixture import failed (${response.status}): ${await response.text()}`,
  );
}

console.log(
  `http://localhost:8080/mock-tests/${paper.exam.examKey}/${paper.sourcePaper.setSlug}`,
);
