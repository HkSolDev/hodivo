'use client';

import dynamic from 'next/dynamic';
import React, { useRef, useState } from 'react';
import type { ClientMockQuestion } from '../../../src/lib/mock-tests';
import {
  questionInLanguage,
  savedQuestionLanguage,
} from '../player/use-question-language';
import { PanelSkeleton } from './loading';
import styles from './ai.module.css';

// Downloaded on first open, so the results page does not carry KaTeX for everyone.
const ExplanationPanel = dynamic(
  () => import('./explanation-panel').then((module) => module.ExplanationPanel),
  { loading: PanelSkeleton },
);
const ChatPanel = dynamic(
  () => import('./chat-panel').then((module) => module.ChatPanel),
  { loading: PanelSkeleton },
);

/** The two windows under a reviewed question. */
export function QuestionHelp({
  examKey,
  setSlug,
  attemptId,
  question,
  picked,
}: {
  examKey: string;
  setSlug: string;
  attemptId: string;
  question: ClientMockQuestion;
  picked: readonly string[];
}) {
  // Hidden keeps the panel mounted, so reopening costs nothing and keeps the steps.
  const [card, setCard] = useState<'closed' | 'open' | 'hidden'>('closed');
  const explainOpener = useRef<HTMLButtonElement>(null);
  const explaining = card === 'open';
  const [chatting, setChatting] = useState(false);
  const chatOpener = useRef<HTMLButtonElement>(null);
  // The card on screen, so the chat can answer "explain step 2".
  const shownExplanation = useRef<string | undefined>(undefined);
  const parts = [question, ...question.options];
  if (parts.some((part) => part.diagramUrl || part.diagramSvg)) return null;
  // Read on opening: the student's "My language" choice from the test.
  const language =
    (card !== 'closed' || chatting) && question.translations?.hi
      ? savedQuestionLanguage()
      : 'en';
  const target = { examKey, setSlug, attemptId, questionId: question.id };

  return (
    <div className={styles.help}>
      <div className={styles.openers}>
        <button
          ref={explainOpener}
          type="button"
          className="button button-secondary button-auto"
          aria-expanded={explaining}
          onClick={() => setCard(explaining ? 'hidden' : 'open')}
        >
          {explaining ? 'Hide explanation' : 'Explain this'}
        </button>
        <button
          ref={chatOpener}
          type="button"
          className="button button-secondary button-auto"
          aria-expanded={chatting}
          onClick={() => setChatting(!chatting)}
        >
          Ask a question
        </button>
      </div>
      {card !== 'closed' ? (
        <div hidden={!explaining}>
          <ExplanationPanel
            onHide={() => {
              setCard('hidden');
              // Brings the student back to the question they were on.
              explainOpener.current?.focus();
            }}
            target={target}
            options={questionInLanguage(question, language).options}
            language={language}
            picked={picked}
            onShow={(id) => {
              shownExplanation.current = id;
            }}
          />
        </div>
      ) : null}
      {chatting ? (
        <ChatPanel
          target={target}
          language={language}
          shownExplanation={shownExplanation}
          onClose={() => {
            setChatting(false);
            chatOpener.current?.focus();
          }}
        />
      ) : null}
    </div>
  );
}
