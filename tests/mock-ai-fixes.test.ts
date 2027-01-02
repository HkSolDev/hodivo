import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MathText } from '../components/mock-tests/ai/math-text.js';
import { chatInstructions } from '../src/lib/mock-ai/chat.js';
import {
  agreesWithKey,
  parseExplanation,
} from '../src/lib/mock-ai/explanation.js';

const card = {
  idea: 'idea',
  steps: ['step'],
  remember: 'rule',
  finalAnswer: '42',
  options: [],
};

test('parseExplanation trims spaces inside option brackets', () => {
  const parsed = parseExplanation(
    JSON.stringify({
      ...card,
      options: [{ id: '( b )', correct: true, why: 'right' }],
    }),
  );
  assert.equal(parsed?.options[0]?.id, 'b');
});

test('agreesWithKey rejects an invented wrong option', () => {
  const question = {
    prompt: 'Question',
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correctOptionId: 'b',
  } as Parameters<typeof agreesWithKey>[0];
  assert.equal(
    agreesWithKey(question, {
      ...card,
      options: [
        { id: 'a', correct: false, why: 'wrong' },
        { id: 'b', correct: true, why: 'right' },
        { id: 'c', correct: false, why: 'invented' },
      ],
    }),
    false,
  );
});

test('chatInstructions includes the numeric card answer', () => {
  const question = {
    prompt: 'Question',
    questionType: 'NAT',
    options: [],
    natMin: 42,
    natMax: 42,
  } as Parameters<typeof agreesWithKey>[0];
  const instructions = chatInstructions(
    { question, picked: undefined, fingerprint: 'x' },
    card,
  );
  assert.match(instructions, /Final answer: 42/);
});

test('MathText renders ASCII and CRLF fences without the tag', () => {
  for (const text of ['```ASCII\ndiagram\n```', '```ASCII\r\ndiagram\r\n```']) {
    const html = renderToStaticMarkup(React.createElement(MathText, { text }));
    const pre = html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/);
    assert.ok(pre);
    assert.equal(pre[1], 'diagram');
    assert.doesNotMatch(html, /ASCII/);
  }
});
