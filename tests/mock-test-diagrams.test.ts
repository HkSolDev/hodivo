import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Fastify from 'fastify';
import {
  MAX_DIAGRAM_SVG_LENGTH,
  pickSafeOptionalDiagramFields,
  resolveDiagramImageSrc,
  sanitizeDiagramSvg,
  sanitizeDiagramUrl,
} from '../src/lib/mock-test-diagrams.js';
import { validateCuratedPaperImportPayload } from '../src/lib/mock-test-importer.js';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts.js';
import { registerMockTestRoutes } from '../src/routes/mock-tests.js';
import type { ClientMockTestSet } from '../src/lib/mock-tests.js';
import { QuestionDiagram } from '../components/mock-tests/question-diagram.js';
import { MockTestResultsView } from '../components/mock-tests/mock-test-practice.js';
import { noExamRows } from './no-exam-rows.js';

const CLEAN_SVG =
  '<svg viewBox="0 0 120 60" xmlns="http://www.w3.org/2000/svg"><circle cx="30" cy="30" r="20" stroke="#111" fill="none"/></svg>';

test('URL sanitization accepts safe HTTPS CDN, root-relative, and localhost URLs and rejects unsafe/blocked URLs', () => {
  assert.equal(
    sanitizeDiagramUrl(
      'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
    ),
    'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
  );
  assert.equal(sanitizeDiagramUrl('/mock-tests/q1.svg'), '/mock-tests/q1.svg');
  const originalNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';
    assert.equal(
      sanitizeDiagramUrl('http://localhost:3000/q1.png'),
      'http://localhost:3000/q1.png',
    );
    assert.equal(
      sanitizeDiagramUrl('http://127.0.0.1:8080/q1.png'),
      'http://127.0.0.1:8080/q1.png',
    );

    process.env.NODE_ENV = 'production';
    assert.throws(() => sanitizeDiagramUrl('http://localhost:3000/q1.png'));
    assert.throws(() => sanitizeDiagramUrl('http://127.0.0.1:8080/q1.png'));
    assert.throws(() => sanitizeDiagramUrl('http://[::1]:3000/q1.png'));

    delete process.env.NODE_ENV;
    assert.throws(() => sanitizeDiagramUrl('http://localhost:3000/q1.png'));
    assert.throws(() => sanitizeDiagramUrl('http://127.0.0.1:8080/q1.png'));

    process.env.NODE_ENV = 'test';
    assert.equal(
      sanitizeDiagramUrl('http://localhost:3000/q1.png'),
      'http://localhost:3000/q1.png',
    );
    assert.equal(
      sanitizeDiagramUrl('https://files.hodivo.app/mock-tests/q1.png'),
      'https://files.hodivo.app/mock-tests/q1.png',
    );
    assert.equal(
      sanitizeDiagramUrl('/mock-tests/q1.svg'),
      '/mock-tests/q1.svg',
    );
  } finally {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  }

  const rejectedUrls = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.com/x.png',
    'https://user:pass@example.com/a.png',
    'https://@example.com/a.png',
    'https://:@example.com/a.png',
    '/../evil',
    '/mock-tests/../secret',
    '/mock-tests/%2e%2e/secret',
    'http://example.com/a.png',
    'https://cdn.testbook.com/a.png',
    'https://www.careerpower.in/a.png',
  ];
  for (const url of rejectedUrls) {
    assert.throws(
      () => sanitizeDiagramUrl(url),
      `Expected rejection for ${url}`,
    );
  }
});

test('SVG sanitization accepts clean SVG and rejects unsafe elements, attributes, external refs, and oversized payloads', () => {
  assert.equal(sanitizeDiagramSvg(CLEAN_SVG), CLEAN_SVG);

  const unsafeSvgs = [
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:script>alert(1)</s:script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:foreignObject><div>x</div></s:foreignObject></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:style>rect{fill:red}</s:style></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="href" to="https://evil.com/x.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><animate attributeName="x" from="0" to="10" dur="1s"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><animateTransform attributeName="transform" type="rotate"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><animateMotion path="M0,0 L10,10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle cx="10" cy="10" r="5"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><circle cx="10" cy="10" r="5"/></a></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:red}</style><rect width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" style="fill:url(https&#x3a;//evil.com/x.svg#a)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" style="background:url(/api/secret)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" style="fill:url(data:image/svg+xml,<svg/>)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" style="fill:\\75rl(https://evil.com/a)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.com/x.png" width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="/api/auth/session" width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="ftp://evil.com/x.png" width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://evil.com/x.png" width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image src="https://evil.com/x.png" width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="url(https://evil.com/x)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" filter="url(https://evil.com/x)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" clip-path="url(https://evil.com/x)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" mask="url(https://evil.com/x)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" stroke="url(https://evil.com/x)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 L10 10" marker-end="url(https://evil.com/x)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="&#x75;rl(https&#x3a;//evil.com/x)"/></svg>',
  ];
  for (const svg of unsafeSvgs) {
    assert.throws(
      () => sanitizeDiagramSvg(svg),
      `Expected SVG rejection for ${svg}`,
    );
  }

  // Harmless local fragment refs and simple inline styles are allowed.
  const localRefSvg =
    '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g1"/><marker id="arrow"/></defs><use href="#g1"/><rect width="10" height="10" fill="url(#grad1)" style="fill:url(#g1);stroke:#111"/><path d="M0 0 L10 10" marker-end="url(#arrow)"/><text>url(not-an-attr)</text></svg>';
  assert.equal(sanitizeDiagramSvg(localRefSvg), localRefSvg);

  assert.equal(MAX_DIAGRAM_SVG_LENGTH, 32_768);
  const oversizedSvg = `<svg xmlns="http://www.w3.org/2000/svg"><path d="${'M0 0 '.repeat(7000)}"/></svg>`;
  assert.ok(Buffer.byteLength(oversizedSvg, 'utf8') > 32_768);
  assert.throws(() => sanitizeDiagramSvg(oversizedSvg));

  // Oversized raw SVG comment (>32 KB before stripping) must be rejected.
  const oversizedCommentSvg = `<!--${'x'.repeat(33_000)}--><svg xmlns="http://www.w3.org/2000/svg"><circle cx="5" cy="5" r="2"/></svg>`;
  assert.ok(Buffer.byteLength(oversizedCommentSvg, 'utf8') > 32_768);
  assert.throws(() => sanitizeDiagramSvg(oversizedCommentSvg));

  // Malformed out-of-range numeric character references must not throw RangeError.
  const malformedEntitySvg =
    '<svg xmlns="http://www.w3.org/2000/svg"><text>&#x99999999; &#999999999;</text></svg>';
  assert.equal(sanitizeDiagramSvg(malformedEntitySvg), malformedEntitySvg);

  // resolveDiagramImageSrc returns null on invalid values without throwing.
  assert.equal(
    resolveDiagramImageSrc({ diagramUrl: 'javascript:alert(1)' }),
    null,
  );
  assert.equal(
    resolveDiagramImageSrc({
      diagramSvg: '<svg><script>alert(1)</script></svg>',
    }),
    null,
  );
  assert.equal(resolveDiagramImageSrc({}), null);

  // pickSafeOptionalDiagramFields omits invalid diagram fields without throwing.
  assert.deepEqual(
    pickSafeOptionalDiagramFields({
      diagramUrl: 'javascript:alert(1)',
      diagramSvg: '<svg><script>alert(1)</script></svg>',
      diagramAlt: '   Safe alt   ',
    }),
    { diagramAlt: 'Safe alt' },
  );
  assert.deepEqual(
    pickSafeOptionalDiagramFields({
      diagramUrl: 'https://files.hodivo.app/mock-tests/q1.png',
      diagramAlt: '   ',
    }),
    { diagramUrl: 'https://files.hodivo.app/mock-tests/q1.png' },
  );
});

function buildSamplePaperPayload(overrides?: {
  question?: Record<string, unknown>;
  options?: Array<Record<string, unknown>>;
}) {
  return {
    paper: {
      exam: {
        groupId: 'gate',
        groupLabel: 'GATE',
        examKey: 'gate-ee',
        examName: 'GATE Electrical (EE)',
      },
      sourcePaper: {
        sourcePaperId: 'gate-ee-2020',
        setSlug: '2020',
        title: 'GATE EE 2020',
        examCycleYear: 2020,
        stageId: 'gate-ee',
        stageLabel: 'GATE EE',
        paperTypeId: 'ee',
        paperTypeLabel: 'Electrical Engineering',
        sittingDate: '2020-02-08',
        shift: '09:30-12:30',
        verificationStatus: 'verified',
      },
      questionIds: ['gate-ee-2020-q12'],
      questions: [
        {
          id: 'gate-ee-2020-q12',
          sourcePaperId: 'gate-ee-2020',
          sourceQuestionNumber: 12,
          sectionId: 'electrical-circuits',
          topicId: 'rlc-circuits',
          language: 'en',
          prompt: 'Find the transfer function of the circuit shown below.',
          diagramUrl:
            'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
          diagramAlt: 'RLC circuit diagram',
          options: overrides?.options ?? [
            {
              id: 'a',
              text: '',
              diagramSvg: CLEAN_SVG,
              diagramAlt: 'Waveform A',
            },
            { id: 'b', text: 'Option B text' },
          ],
          correctOptionId: 'a',
          answerSource: 'official_final',
          explanation: 'Matches waveform A.',
          ...(overrides?.question ?? {}),
        },
      ],
    },
  };
}

test('Importer validation accepts question diagramUrl and diagram-only options, and rejects unsafe or empty options', () => {
  const valid = validateCuratedPaperImportPayload(buildSamplePaperPayload());
  assert.equal(
    valid.paper.questions[0]?.diagramUrl,
    'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
  );

  // Unsafe question SVG
  assert.throws(() =>
    validateCuratedPaperImportPayload(
      buildSamplePaperPayload({
        question: {
          diagramUrl: undefined,
          diagramSvg: '<svg><script>alert(1)</script></svg>',
        },
      }),
    ),
  );

  // Blocked question URL
  assert.throws(() =>
    validateCuratedPaperImportPayload(
      buildSamplePaperPayload({
        question: {
          diagramUrl: 'https://cdn.testbook.com/q12.png',
        },
      }),
    ),
  );

  // Unsafe option SVG
  assert.throws(() =>
    validateCuratedPaperImportPayload(
      buildSamplePaperPayload({
        options: [
          {
            id: 'a',
            text: '',
            diagramSvg:
              '<svg onload="alert(1)"><circle cx="5" cy="5" r="2"/></svg>',
          },
          { id: 'b', text: 'B' },
        ],
      }),
    ),
  );

  // Blocked option URL
  assert.throws(() =>
    validateCuratedPaperImportPayload(
      buildSamplePaperPayload({
        options: [
          {
            id: 'a',
            text: '',
            diagramUrl: 'https://www.careerpower.in/opt-a.png',
          },
          { id: 'b', text: 'B' },
        ],
      }),
    ),
  );

  // Empty option text without any diagram
  assert.throws(() =>
    validateCuratedPaperImportPayload(
      buildSamplePaperPayload({
        options: [
          { id: 'a', text: '   ' },
          { id: 'b', text: 'B' },
        ],
      }),
    ),
  );
});

test('DB store and Fastify routes preserve question & option diagrams, strip answers/explanations, and omit undefined/null diagram keys on plain options', async () => {
  const questionRow = {
    id: 'gate-ee-2020-q12',
    sourcePaperId: 'gate-ee-2020',
    sourceQuestionNumber: 12,
    section: 'electrical-circuits',
    topic: 'rlc-circuits',
    language: 'en',
    prompt: 'Identify the circuit response.',
    diagramUrl: 'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
    diagramSvg: null,
    diagramAlt: 'RLC circuit diagram',
    options: [
      {
        id: 'a',
        text: '',
        diagramSvg: CLEAN_SVG,
        diagramAlt: 'Waveform A',
      },
      { id: 'b', text: 'Plain text option' },
    ],
    correctOptionId: 'a',
    correctOptionIds: [],
    explanation: 'Secret explanation',
    answerSource: 'official_final',
  };

  let createdAttemptData: Record<string, unknown> | null = null;
  const setRow = {
    id: 'gate-ee:2020',
    examKey: 'gate-ee',
    setSlug: '2020',
    title: 'GATE EE 2020',
    questionIds: ['gate-ee-2020-q12'],
    ruleVersionId: null,
    isCountOnly: true,
  };

  const mockedPrisma = {
    mockTestExam: noExamRows,
    mockTestSet: {
      findUnique: async () => setRow,
      findMany: async () => [setRow],
    },
    mockQuestion: {
      findMany: async () => [questionRow],
    },
    examRuleVersion: {
      findUnique: async () => null,
      findMany: async () => [],
    },
    mockTestAttempt: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        createdAttemptData = data;
        return {
          id: 'attempt-diag-1',
          ...data,
        };
      },
      findUnique: async () => ({
        id: 'attempt-diag-1',
        ownerToken: 'user:test-user',
        set: { examKey: 'gate-ee' },
        questionIds: ['gate-ee-2020-q12'],
        questionSnapshots: createdAttemptData?.questionSnapshots ?? [
          {
            id: questionRow.id,
            sourcePaperId: questionRow.sourcePaperId,
            sourceQuestionNumber: questionRow.sourceQuestionNumber,
            officialQuestionId: null,
            questionType: 'single-choice',
            sectionId: questionRow.section,
            topicId: questionRow.topic,
            language: questionRow.language,
            prompt: questionRow.prompt,
            diagramUrl: questionRow.diagramUrl,
            diagramAlt: questionRow.diagramAlt,
            options: questionRow.options,
            correctOptionId: questionRow.correctOptionId,
            correctOptionIds: [],
            explanation: questionRow.explanation,
            answerSource: questionRow.answerSource,
          },
        ],
        selections: {},
        status: 'in_progress',
        result: null,
        createdAt: new Date(),
        priorAttemptId: null,
        ruleVersion: null,
      }),
    },
    $transaction: async (
      fn: (tx: unknown) => Promise<unknown>,
    ): Promise<unknown> =>
      fn({
        mockTestAttempt: {
          create: mockedPrisma.mockTestAttempt.create,
        },
        syncOutbox: {
          create: async () => ({ id: 'outbox-1' }),
        },
      }),
  };

  const store = createMockTestDbAttemptStore(
    mockedPrisma as unknown as Parameters<
      typeof createMockTestDbAttemptStore
    >[0],
  );

  // The overview has labels. Only a started attempt carries diagrams.
  const clientSet = await store.getSetForClient('gate-ee', '2020');
  assert.ok(clientSet);
  assert.equal('questions' in clientSet, false);
  const attempt = await store.startAttempt({
    examKey: 'gate-ee',
    setSlug: '2020',
    ownerToken: 'diagram-owner',
  });
  assert.ok(attempt);
  const clientQ = attempt.questions[0]!;
  assert.equal(
    clientQ.diagramUrl,
    'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
  );
  assert.equal(clientQ.diagramAlt, 'RLC circuit diagram');
  assert.equal('diagramSvg' in clientQ, false);
  assert.equal('correctOptionId' in clientQ, false);
  assert.equal('explanation' in clientQ, false);
  assert.deepEqual(clientQ.options[0], {
    id: 'a',
    text: '',
    diagramSvg: CLEAN_SVG,
    diagramAlt: 'Waveform A',
  });
  assert.deepEqual(clientQ.options[1], {
    id: 'b',
    text: 'Plain text option',
  });
  assert.equal('diagramUrl' in clientQ.options[1]!, false);
  assert.equal('diagramSvg' in clientQ.options[1]!, false);
  assert.equal('diagramAlt' in clientQ.options[1]!, false);

  // 2. startAttempt & resumeAttempt via Fastify routes
  const auth = {
    api: {
      getSession: async () => ({
        user: { id: 'test-user', email: 'student@example.com' },
        session: {
          id: 'test-session',
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];

  const app = Fastify();
  try {
    registerMockTestRoutes(
      app,
      auth,
      mockedPrisma as unknown as Parameters<typeof registerMockTestRoutes>[2],
      mockedPrisma as unknown as Parameters<typeof registerMockTestRoutes>[3],
    );

    const setRes = await app.inject('/api/mock-tests/gate-ee/2020');
    assert.equal(setRes.statusCode, 200);
    assert.doesNotMatch(
      setRes.body,
      /Secret explanation|correctOptionId|correctOptionIds|answerMatchMode|natMin|natMax/,
    );

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/mock-tests/gate-ee/2020/start',
    });
    assert.equal(startRes.statusCode, 200);
    const started = startRes.json();
    assert.equal(
      started.questions[0].diagramUrl,
      'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
    );
    assert.deepEqual(started.questions[0].options[1], {
      id: 'b',
      text: 'Plain text option',
    });
    assert.doesNotMatch(
      startRes.body,
      /correctOptionId|correctOptionIds|Secret explanation|answerMatchMode|natMin|natMax/,
    );

    const resumeRes = await app.inject(
      '/api/mock-tests/gate-ee/2020/attempt?attemptId=attempt-diag-1',
    );
    assert.equal(resumeRes.statusCode, 200);
    const resumed = resumeRes.json();
    assert.equal(
      resumed.questions[0].diagramUrl,
      'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
    );
    assert.deepEqual(resumed.questions[0].options[0], {
      id: 'a',
      text: '',
      diagramSvg: CLEAN_SVG,
      diagramAlt: 'Waveform A',
    });
    assert.deepEqual(resumed.questions[0].options[1], {
      id: 'b',
      text: 'Plain text option',
    });
    assert.doesNotMatch(
      resumeRes.body,
      /correctOptionId|correctOptionIds|Secret explanation|answerMatchMode|natMin|natMax/,
    );
  } finally {
    await app.close();
  }
});

test('UI rendering displays question and option diagrams safely and provides accessible labels for diagram-only options', () => {
  const clientSet: ClientMockTestSet = {
    examKey: 'gate-ee',
    examName: 'GATE Electrical (EE)',
    setSlug: '2020',
    kind: 'source-paper',
    title: 'GATE EE 2020',
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    examCycleYear: 2020,
    sittingDate: '2020-02-08',
    shift: '09:30-12:30',
    verificationStatus: 'verified',
    previewNote: 'Untimed practice.',
    questionCount: 1,
    questions: [
      {
        id: 'gate-ee-2020-q12',
        sourcePaperId: 'gate-ee-2020',
        sourceQuestionNumber: 12,
        sectionId: 'electrical-circuits',
        sectionLabel: 'Electrical Circuits',
        topicId: 'rlc-circuits',
        topicLabel: 'RLC Circuits',
        prompt: 'Identify the waveform.',
        diagramUrl: 'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
        diagramAlt: 'RLC circuit diagram',
        options: [
          {
            id: 'a',
            text: '',
            diagramSvg: CLEAN_SVG,
            diagramAlt: 'Waveform A',
          },
          { id: 'b', text: 'Sine wave' },
        ],
      },
    ],
  };

  const questionDiagramHtml = renderToStaticMarkup(
    React.createElement(QuestionDiagram, {
      diagramUrl: 'https://files.hodivo.app/mock-tests/gate-ee-2020-q12.png',
      diagramAlt: 'RLC circuit diagram',
    }),
  );
  assert.match(
    questionDiagramHtml,
    /^<span class="diagramFrame diagramQuestion"><img[^>]*src="https:\/\/files\.hodivo\.app\/mock-tests\/gate-ee-2020-q12\.png"[^>]*alt="RLC circuit diagram"[^>]*\/><\/span>$/,
  );
  assert.doesNotMatch(questionDiagramHtml, /<div\b/i);

  const optionDiagramHtml = renderToStaticMarkup(
    React.createElement(QuestionDiagram, {
      diagramSvg: CLEAN_SVG,
      diagramAlt: 'Waveform A',
      variant: 'option',
    }),
  );
  assert.match(
    optionDiagramHtml,
    /<span class="diagramFrame diagramOption"><img[^>]*src="data:image\/svg\+xml;charset=utf-8,[^"]+"[^>]*alt="Waveform A"/,
  );
  assert.doesNotMatch(optionDiagramHtml, /<script/i);

  const resultsHtml = renderToStaticMarkup(
    React.createElement(MockTestResultsView, {
      set: clientSet,
      result: {
        examKey: 'gate-ee',
        setSlug: '2020',
        title: 'GATE EE 2020',
        counts: { correct: 0, incorrect: 1, skipped: 0 },
        retryQuestionIds: ['gate-ee-2020-q12'],
        review: [
          {
            id: 'gate-ee-2020-q12',
            sourceQuestionNumber: 12,
            sectionId: 'electrical-circuits',
            sectionLabel: 'Electrical Circuits',
            topicId: 'rlc-circuits',
            topicLabel: 'RLC Circuits',
            selectedOptionId: 'a',
            derivedAnswerOptionId: 'b',
            answerSource: 'official_final',
            explanation: 'B is correct.',
            status: 'incorrect',
          },
        ],
      },
    }),
  );
  assert.match(
    resultsHtml,
    /<img[^>]*src="https:\/\/files\.hodivo\.app\/mock-tests\/gate-ee-2020-q12\.png"[^>]*alt="RLC circuit diagram"/,
  );
  assert.match(resultsHtml, /A\. \[Diagram: Waveform A\]/);
  assert.match(
    resultsHtml,
    /<img[^>]*src="data:image\/svg\+xml;charset=utf-8,[^"]+"[^>]*alt="Waveform A"/,
  );

  // optionLabel ignores whitespace-only diagramAlt and rejected diagramUrl.
  const badOptionSet: ClientMockTestSet = {
    ...clientSet,
    questions: [
      {
        ...clientSet.questions[0]!,
        options: [
          {
            id: 'a',
            text: '',
            diagramUrl: 'javascript:alert(1)',
            diagramAlt: '   ',
          },
          {
            id: 'b',
            text: '',
            diagramSvg: CLEAN_SVG,
            diagramAlt: '   ',
          },
        ],
      },
    ],
  };
  const badOptionResultsHtml = renderToStaticMarkup(
    React.createElement(MockTestResultsView, {
      set: badOptionSet,
      result: {
        examKey: 'gate-ee',
        setSlug: '2020',
        title: 'GATE EE 2020',
        counts: { correct: 0, incorrect: 1, skipped: 0 },
        retryQuestionIds: ['gate-ee-2020-q12'],
        review: [
          {
            id: 'gate-ee-2020-q12',
            sourceQuestionNumber: 12,
            sectionId: 'electrical-circuits',
            sectionLabel: 'Electrical Circuits',
            topicId: 'rlc-circuits',
            topicLabel: 'RLC Circuits',
            selectedOptionId: 'a',
            derivedAnswerOptionId: 'b',
            answerSource: 'official_final',
            explanation: 'B is correct.',
            status: 'incorrect',
          },
        ],
      },
    }),
  );
  assert.doesNotMatch(badOptionResultsHtml, /A\. \[Diagram/);
  assert.match(badOptionResultsHtml, /B\. \[Diagram option\]/);

  // Results view also renders the diagram when an option has BOTH text and a diagram.
  const mixedOptionSet: ClientMockTestSet = {
    ...clientSet,
    questions: [
      {
        ...clientSet.questions[0]!,
        options: [
          { id: 'a', text: 'Plain option' },
          {
            id: 'b',
            text: 'Wave B',
            diagramSvg: CLEAN_SVG,
            diagramAlt: 'Waveform B',
          },
        ],
      },
    ],
  };
  const mixedOptionResultsHtml = renderToStaticMarkup(
    React.createElement(MockTestResultsView, {
      set: mixedOptionSet,
      result: {
        examKey: 'gate-ee',
        setSlug: '2020',
        title: 'GATE EE 2020',
        counts: { correct: 0, incorrect: 1, skipped: 0 },
        retryQuestionIds: ['gate-ee-2020-q12'],
        review: [
          {
            id: 'gate-ee-2020-q12',
            sourceQuestionNumber: 12,
            sectionId: 'electrical-circuits',
            sectionLabel: 'Electrical Circuits',
            topicId: 'rlc-circuits',
            topicLabel: 'RLC Circuits',
            selectedOptionId: 'a',
            derivedAnswerOptionId: 'b',
            answerSource: 'official_final',
            explanation: 'B is correct.',
            status: 'incorrect',
          },
        ],
      },
    }),
  );
  assert.match(mixedOptionResultsHtml, /B\. Wave B/);
  assert.match(
    mixedOptionResultsHtml,
    /<span class="diagramFrame diagramReviewOption"><img[^>]*src="data:image\/svg\+xml;charset=utf-8,[^"]+"[^>]*alt="Waveform B"/,
  );
});
