import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MathText } from '../components/mock-tests/ai/math-text.js';
import { QuestionHelp } from '../components/mock-tests/ai/question-help.js';
import { ExplanationView } from '../components/mock-tests/ai/explanation-view.js';

const options = [
  { id: 'a', text: 'First option' },
  { id: 'b', text: 'Second option' },
];
const question = {
  id: 'q1',
  sourcePaperId: 'paper',
  sourceQuestionNumber: 1,
  sectionId: 'section',
  sectionLabel: 'Section',
  topicId: 'topic',
  topicLabel: 'Topic',
  prompt: 'A question',
  options,
};

test('MathText renders formulas and escapes HTML', () => {
  const html = renderToStaticMarkup(
    React.createElement(MathText, {
      text: 'Solve $x^2$ <script>alert(1)</script>',
    }),
  );
  assert.match(html, /Solve/);
  assert.match(html, /class="katex/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script/);
});

test('question help offers both actions only for questions without diagrams', () => {
  const render = (item: typeof question) =>
    renderToStaticMarkup(
      React.createElement(QuestionHelp, {
        examKey: 'exam',
        setSlug: 'set',
        attemptId: 'attempt',
        question: item,
        picked: 'b',
      }),
    );
  const html = render(question);
  assert.match(html, /Explain this/);
  assert.match(html, /Ask a question/);
  for (const diagram of [
    { diagramUrl: '/diagram.png' },
    { diagramSvg: '<svg />' },
  ]) {
    assert.equal(render({ ...question, ...diagram }), '');
    assert.equal(
      render({ ...question, options: [{ ...options[0]!, ...diagram }] }),
      '',
    );
  }
});

test('explanation reveals steps before options and remember, with the pick first', () => {
  const content = {
    idea: 'Core idea',
    steps: ['First step', 'Second step'],
    options: [
      { id: 'a', correct: true, why: 'First reason' },
      { id: 'b', correct: false, why: 'Second reason' },
    ],
    finalAnswer: 'First option',
    remember: 'Remember this',
  };
  const render = (visibleSteps: number) =>
    renderToStaticMarkup(
      React.createElement(ExplanationView, {
        content,
        options,
        picked: 'b',
        visibleSteps,
      }),
    );
  const partial = render(1);
  assert.match(partial, /Core idea/);
  assert.match(partial, /First step/);
  assert.doesNotMatch(
    partial,
    /Second step|First reason|Second reason|Remember this/,
  );

  const complete = render(2);
  assert.match(complete, /Second step/);
  assert.match(complete, /First reason/);
  assert.match(complete, /Second reason/);
  assert.match(complete, /Remember this/);
  assert.ok(
    complete.indexOf('Second reason') < complete.indexOf('First reason'),
  );
});
