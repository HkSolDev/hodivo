import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { processCroppedPaper } from '../tools/mock-test-extractor/upload.js';

function createTempDir(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-upload-seo-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function writeCroppedFixture(
  dir: string,
  sourcePaperOverrides: Record<string, unknown>,
  omitSeoTitle = false,
): string {
  const sourcePaper: Record<string, unknown> = {
    sourcePaperId: 'sample-exam-2026-p1',
    setSlug: '2026-paper-1',
    title: 'Sample Exam 2026 Paper 1',
    examCycleYear: 2026,
    stageId: 'paper-1',
    stageLabel: 'Paper 1',
    paperTypeId: 'main',
    paperTypeLabel: 'Main',
    sittingDate: '2026-02-01',
    shift: 'Morning',
    verificationStatus: 'pending',
    ...sourcePaperOverrides,
  };
  if (omitSeoTitle) {
    delete sourcePaper.seoTitle;
  }

  const inputPath = path.join(dir, 'cropped.json');
  fs.writeFileSync(
    inputPath,
    JSON.stringify({
      exam: {
        groupId: 'engineering',
        groupLabel: 'Engineering',
        examKey: 'sample-exam',
        examName: 'Sample Exam',
      },
      sourcePaper,
      questions: [
        {
          id: 'sample-exam-2026-p1-q1',
          sourcePaperId: 'sample-exam-2026-p1',
          sourceQuestionNumber: 1,
          sectionId: 'core',
          topicId: 'circuits',
          language: 'en',
          prompt: 'Which component stores energy in a magnetic field?',
          questionType: 'single-choice',
          options: [
            { id: 'a', text: 'Inductor' },
            { id: 'b', text: 'Resistor' },
          ],
          correctOptionId: 'a',
          answerSource: 'official_final',
          explanation: 'An inductor stores energy in its magnetic field.',
        },
      ],
    }),
    'utf8',
  );
  return inputPath;
}

test('processCroppedPaper preserves valid seoTitle in dry-run output payload', async (t) => {
  const dir = createTempDir(t);
  const inputPath = writeCroppedFixture(dir, {
    seoTitle: '  Sample Exam 2026 Paper 1 Mock Test  ',
  });

  const result = await processCroppedPaper({ inputPath, dryRun: true });
  assert.equal(
    result.payload.paper.sourcePaper.seoTitle,
    'Sample Exam 2026 Paper 1 Mock Test',
  );
});

test('processCroppedPaper keeps omitted seoTitle omitted', async (t) => {
  const dir = createTempDir(t);
  const inputPath = writeCroppedFixture(dir, {}, true);

  const result = await processCroppedPaper({ inputPath, dryRun: true });
  assert.equal('seoTitle' in result.payload.paper.sourcePaper, false);
});

test('processCroppedPaper preserves explicit seoTitle: null as null', async (t) => {
  const dir = createTempDir(t);
  const inputPath = writeCroppedFixture(dir, { seoTitle: null });

  const result = await processCroppedPaper({ inputPath, dryRun: true });
  assert.equal('seoTitle' in result.payload.paper.sourcePaper, true);
  assert.equal(result.payload.paper.sourcePaper.seoTitle, null);
});

test('processCroppedPaper rejects invalid seoTitle values clearly', async (t) => {
  const dir = createTempDir(t);

  const cases: ReadonlyArray<{
    name: string;
    seoTitle: unknown;
    expectedPattern: RegExp;
  }> = [
    {
      name: 'longer than 60 characters',
      seoTitle:
        'Sample Exam 2026 Paper 1 Complete Online Mock Test With Answers',
      expectedPattern: /60 characters or fewer/,
    },
    {
      name: 'question count suffix',
      seoTitle: 'Sample Exam 2026 Mock Test (61 questions)',
      expectedPattern: /question count suffix/,
    },
    {
      name: 'contains derived',
      seoTitle: 'Sample Exam 2026 Derived Mock Test',
      expectedPattern: /"derived"/,
    },
    {
      name: 'repeated consecutive word',
      seoTitle: 'Sample Exam Exam 2026 Mock Test',
      expectedPattern: /repeat consecutive word "exam"/,
    },
    {
      name: 'non-string value',
      seoTitle: 123,
      expectedPattern: /must be a string or null/,
    },
  ];

  for (const testCase of cases) {
    const inputPath = writeCroppedFixture(dir, {
      seoTitle: testCase.seoTitle,
    });
    await assert.rejects(
      () => processCroppedPaper({ inputPath, dryRun: true }),
      testCase.expectedPattern,
      `Expected rejection for case: ${testCase.name}`,
    );
  }
});
