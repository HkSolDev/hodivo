import React, { useEffect, useRef, useState } from 'react';
import type {
  ExplainResult,
  ExplanationView as Explanation,
} from '../../../src/lib/mock-ai/explanations';
import { ExplanationView, type AiOption } from './explanation-view';
import { PanelSkeleton, TypingDots } from './loading';
import { useAiRequest, type AiTarget } from './use-ai-request';
import styles from './ai.module.css';

const MESSAGES: Record<Exclude<ExplainResult['status'], 'ready'>, string> = {
  writing: 'It is being written. Try again in a few seconds.',
  checking: 'The answer for this question is being checked.',
  failed: 'The AI could not explain this just now. Please try again.',
  unavailable: 'New explanations are not available right now.',
  diagram: 'Explanations for diagram questions are coming later.',
};

const REASONS = [
  ['wrong', 'Wrong'],
  ['hard', 'Hard to follow'],
  ['long', 'Too long'],
] as const;

export function ExplanationPanel({
  target,
  options,
  picked,
  language,
  onShow,
  onHide,
}: {
  target: AiTarget;
  options: readonly AiOption[];
  picked: readonly string[];
  language: 'en' | 'hi';
  onShow: (id: string) => void;
  onHide: () => void;
}) {
  const { send, busy, error } = useAiRequest(target);
  const [explanation, setExplanation] = useState<Explanation | null>(null);
  const [canAsk, setCanAsk] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [steps, setSteps] = useState(1);
  const [loading, setLoading] = useState(false);
  const [askReason, setAskReason] = useState(false);
  const seen = useRef<string[]>([]);
  const loaded = useRef(false);

  async function load() {
    setLoading(true);
    const result = await send<ExplainResult>('explain', {
      seen: seen.current,
      language,
    });
    setLoading(false);
    if (!result) return;
    if (result.status !== 'ready') return setNotice(MESSAGES[result.status]);
    const { id } = result.explanation;
    seen.current = [...seen.current.filter((other) => other !== id), id];
    setExplanation(result.explanation);
    onShow(id);
    setCanAsk(result.canAsk);
    setNotice(null);
    setSteps(1);
    setAskReason(false);
  }

  useEffect(() => {
    // Once, even when React mounts twice in development.
    if (loaded.current) return;
    loaded.current = true;
    void load();
  });

  async function vote(helpful: boolean, reason?: string) {
    if (!explanation) return;
    const counts = await send<Partial<Explanation>>('explanation-vote', {
      explanationId: explanation.id,
      helpful,
      reason,
    });
    if (!counts) return;
    setExplanation({ ...explanation, ...counts });
    setAskReason(!helpful && !reason);
  }

  const total = explanation?.content.steps.length ?? 0;

  return (
    <section className={styles.panel} aria-label="Explanation" aria-busy={busy}>
      {/* Stays on screen while a long card scrolls by. */}
      <div className={styles.panelTop}>
        <strong>Explanation</strong>
        <button type="button" className={styles.chip} onClick={onHide}>
          Hide
        </button>
      </div>
      {explanation ? (
        <>
          <ExplanationView
            content={explanation.content}
            options={options}
            picked={picked}
            visibleSteps={steps}
            language={language}
          />
          {steps < total ? (
            <div className={styles.actions}>
              <button
                type="button"
                className="button button-primary button-auto"
                onClick={() => setSteps(steps + 1)}
              >
                Show next step ({steps} of {total})
              </button>
              <button
                type="button"
                className="button button-secondary button-auto"
                onClick={() => setSteps(total)}
              >
                Show all
              </button>
            </div>
          ) : (
            <div className={styles.actions}>
              <span>Was this helpful?</span>
              <button
                type="button"
                className={styles.chip}
                aria-pressed={explanation.myVote === true}
                aria-label={`Helpful, ${explanation.upCount} so far`}
                disabled={busy}
                onClick={() => void vote(true)}
              >
                👍 {explanation.upCount}
              </button>
              <button
                type="button"
                className={styles.chip}
                aria-pressed={explanation.myVote === false}
                aria-label={`Not helpful, ${explanation.downCount} so far`}
                disabled={busy}
                onClick={() => void vote(false)}
              >
                👎 {explanation.downCount}
              </button>
            </div>
          )}
          {askReason ? (
            <div className={styles.actions}>
              <span>What was wrong?</span>
              {REASONS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={styles.chip}
                  disabled={busy}
                  onClick={() => void vote(false, value)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      {loading && !explanation ? (
        <>
          <TypingDots label="Writing the explanation" />
          <PanelSkeleton />
        </>
      ) : null}
      {error || notice ? (
        <p className="notice" role="status">
          {error ?? notice}
        </p>
      ) : null}
      {canAsk || ((error || notice) && !explanation) ? (
        <button
          type="button"
          className="button button-secondary button-auto"
          disabled={busy}
          onClick={() => void load()}
        >
          {loading ? (
            <TypingDots label="Writing another explanation" />
          ) : explanation ? (
            'Explain it differently'
          ) : (
            'Try again'
          )}
        </button>
      ) : null}
    </section>
  );
}
