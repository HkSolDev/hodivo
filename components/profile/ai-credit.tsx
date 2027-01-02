'use client';

import React from 'react';
import { ActionButton } from '../ui/action-button';
import { useAiUsage } from './use-ai-usage';

/** What the AI tutor allows: chat is counted per day, explanations are not. */
export function AiCredit() {
  const usage = useAiUsage();

  // Nothing to show is better than an error for a side panel.
  if (!usage) return null;

  return (
    <section id="ai-tutor" className="panel" aria-labelledby="ai-credit-title">
      <h2 id="ai-credit-title">
        AI tutor <span className="badge">Beta</span>
      </h2>
      <p>
        <strong>Chat messages:</strong> {usage.left} of {usage.perDay} left
        today
      </p>
      <meter
        min={0}
        max={usage.perDay}
        value={usage.left}
        aria-label="Chat messages left today"
        style={{ width: '100%' }}
      />
      <p className="small muted">Resets at midnight India time.</p>
      <p>
        <strong>Explanations:</strong> no daily limit
      </p>
      <p className="small muted">Up to 3 to choose from on each question.</p>
      <ActionButton href="/mock-tests">Take a mock test</ActionButton>
    </section>
  );
}
