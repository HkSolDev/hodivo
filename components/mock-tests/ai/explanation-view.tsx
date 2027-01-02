import React from 'react';
import type { ExplanationContent } from '../../../src/lib/mock-ai/explanation';
import { MathText } from './math-text';
import styles from './ai.module.css';

export type AiOption = { id: string; text: string };

const LABELS = {
  en: {
    idea: 'Idea:',
    analogy: 'Think of it like:',
    answer: 'Answer:',
    pick: 'Your pick',
    remember: 'Remember:',
  },
  hi: {
    idea: 'मुख्य बात:',
    analogy: 'ऐसे समझिए:',
    answer: 'उत्तर:',
    pick: 'आपका उत्तर',
    remember: 'याद रखें:',
  },
};

const pickedFirst = <T extends { id: string }>(
  rows: readonly T[],
  picked: readonly string[],
) =>
  [...rows].sort(
    (a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id)),
  );

export function ExplanationView({
  content,
  options,
  picked,
  visibleSteps,
  language = 'en',
}: {
  content: ExplanationContent;
  options: readonly AiOption[];
  picked: readonly string[];
  visibleSteps: number;
  language?: 'en' | 'hi';
}) {
  const labels = LABELS[language];
  const done = visibleSteps >= content.steps.length;
  const textOf = (id: string) => options.find((o) => o.id === id)?.text ?? id;

  return (
    <>
      <p className={styles.idea}>
        <strong>{labels.idea}</strong> <MathText text={content.idea} />
      </p>
      {content.analogy ? (
        <p className={styles.remember}>
          <strong>{labels.analogy}</strong> <MathText text={content.analogy} />
        </p>
      ) : null}
      <ol className={styles.steps}>
        {content.steps.slice(0, visibleSteps).map((step, index) => (
          <li key={index}>
            <MathText text={step} />
          </li>
        ))}
      </ol>
      {done ? (
        <>
          {content.options.length === 0 ? (
            <p>
              <strong>{labels.answer}</strong>{' '}
              <MathText text={content.finalAnswer} />
            </p>
          ) : (
            <ul className={styles.options}>
              {pickedFirst(content.options, picked).map((option) => (
                <li key={option.id} data-correct={option.correct}>
                  <strong>
                    <span aria-hidden="true">
                      {option.correct ? '✓ ' : '✗ '}
                    </span>
                    <MathText text={textOf(option.id)} />
                  </strong>
                  {picked.includes(option.id) ? (
                    <span className={styles.tag}>{labels.pick}</span>
                  ) : null}
                  <span className="sr-only">
                    {option.correct ? ' (correct)' : ' (wrong)'}
                  </span>
                  <div>
                    <MathText text={option.why} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className={styles.remember}>
            <strong>{labels.remember}</strong>{' '}
            <MathText text={content.remember} />
          </p>
        </>
      ) : null}
    </>
  );
}
