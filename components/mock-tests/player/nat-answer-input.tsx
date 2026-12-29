import React from 'react';
import styles from '../mock-tests.module.css';
import {
  NAT_MAX_LENGTH,
  normalizeNatInput,
  parseNatAnswer,
} from '../../../src/lib/mock-test-nat';

function isNatPartialToken(trimmed: string): boolean {
  return (
    trimmed === '-' ||
    trimmed === '+' ||
    trimmed === '.' ||
    trimmed === '-.' ||
    trimmed === '+.'
  );
}

function getNatValidationHint(
  raw: string,
): { tone: 'neutral' | 'error'; message: string } | null {
  const trimmed = normalizeNatInput(raw);
  if (trimmed === null) return null;
  if (parseNatAnswer(raw) !== null) return null;
  if (isNatPartialToken(trimmed)) {
    return { tone: 'neutral', message: 'Finish entering a valid number.' };
  }
  return {
    tone: 'error',
    message: 'Use digits, optional sign, and decimal point only.',
  };
}

export function NatAnswerInput({
  questionId,
  questionNumber,
  value,
  onChange,
}: {
  questionId: string;
  questionNumber: number;
  value: string;
  onChange: (nextValue: string) => void;
}) {
  const inputId = `nat-answer-${questionId}`;
  const hintId = `nat-hint-${questionId}`;
  const statusId = `nat-status-${questionId}`;
  const hint = getNatValidationHint(value);

  return (
    <div className={styles.natField}>
      <label htmlFor={inputId} className={styles.natLabel}>
        Numerical answer
      </label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        maxLength={NAT_MAX_LENGTH}
        className={styles.natInput}
        value={value}
        placeholder="e.g. 14 or -3.25"
        aria-label={`Question ${questionNumber} numerical answer`}
        aria-describedby={hint ? `${hintId} ${statusId}` : hintId}
        aria-invalid={hint?.tone === 'error' ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={hintId} className={styles.natHint}>
        Enter a decimal number (no units or commas).
      </p>
      {hint ? (
        <p
          id={statusId}
          role={hint.tone === 'error' ? 'alert' : 'status'}
          className={
            hint.tone === 'error'
              ? styles.natFeedbackError
              : styles.natFeedbackNeutral
          }
        >
          {hint.message}
        </p>
      ) : null}
    </div>
  );
}
