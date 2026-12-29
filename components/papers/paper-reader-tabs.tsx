'use client';

import React, { useRef, useState, useSyncExternalStore } from 'react';
import { SignInDialog } from '../auth/sign-in-dialog';
import { useWorkspace } from '../providers/workspace-provider';
import {
  answerKeyStatusLabel,
  paperReaderPdfUrl,
  type PublicPaperDetailItem,
} from './papers-data';
import { PdfCanvasViewer } from './pdf-canvas-viewer';
import styles from './papers.module.css';

type PaperTab = 'question' | 'answer';

function subscribeToLocation(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
}

function readReturnTab(): PaperTab {
  return new URLSearchParams(window.location.search).get('document') ===
    'answer'
    ? 'answer'
    : 'question';
}

function defaultTab(): PaperTab {
  return 'question';
}

export function PaperReaderTabs({
  paper,
  guestPreview,
}: {
  paper: PublicPaperDetailItem;
  guestPreview: boolean;
}) {
  const [selectedTab, setActiveTab] = useState<PaperTab | null>(null);
  const returnTab = useSyncExternalStore(
    subscribeToLocation,
    readReturnTab,
    defaultTab,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const { accountName, sessionChecked } = useWorkspace();
  // Sign-in papers carry only our own PDF route, which is a relative address.
  const hasQuestionPaper = Boolean(
    paperReaderPdfUrl(
      paper.questionPaperReaderUrl,
      paper.questionPaperR2Url,
      paper.questionPaperOfficialUrl ?? null,
    ),
  );
  const hasAnswerKey = Boolean(
    paperReaderPdfUrl(
      paper.answerKeyReaderUrl,
      paper.answerKeyR2Url,
      paper.answerKeyOfficialUrl ?? null,
    ),
  );
  if (!hasQuestionPaper && !hasAnswerKey) return null;

  const activeTab =
    hasQuestionPaper && hasAnswerKey
      ? (selectedTab ?? returnTab)
      : hasQuestionPaper
        ? 'question'
        : 'answer';

  const canPreview = guestPreview || (sessionChecked && accountName !== null);
  const returnPath = `/papers/${paper.examKey}/${paper.slug}?document=${activeTab}`;

  return (
    <div>
      {hasQuestionPaper && hasAnswerKey ? (
        <div
          className={styles.tabs}
          role="tablist"
          aria-label="Paper documents"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'question'}
            className="control-pill"
            onClick={() => setActiveTab('question')}
          >
            Question paper
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'answer'}
            className="control-pill"
            onClick={() => setActiveTab('answer')}
          >
            Answer key ({answerKeyStatusLabel(paper.answerKeyStatus)})
          </button>
        </div>
      ) : null}

      {!canPreview ? (
        <div className={styles.card}>
          {sessionChecked ? (
            <>
              <button
                type="button"
                className="button button-primary"
                onClick={() => dialog.current?.showModal()}
              >
                Sign in to read this PDF
              </button>
              <SignInDialog
                dialog={dialog}
                title="Read this PDF"
                message="Sign in to read this document on Hodivo."
                returnPath={returnPath}
                children={null}
              />
            </>
          ) : (
            <p role="status">Checking sign-in…</p>
          )}
        </div>
      ) : activeTab === 'question' ? (
        <PdfCanvasViewer
          key="question"
          inlineOnly
          showDownload={false}
          readerUrl={paper.questionPaperReaderUrl}
          url={paper.questionPaperR2Url}
          officialUrl={paper.questionPaperOfficialUrl}
          sizeBytes={paper.questionPaperSizeBytes}
          label={`${paper.title} question paper`}
        />
      ) : (
        <PdfCanvasViewer
          key="answer"
          inlineOnly
          showDownload={false}
          readerUrl={paper.answerKeyReaderUrl}
          url={paper.answerKeyR2Url}
          officialUrl={paper.answerKeyOfficialUrl}
          sizeBytes={paper.answerKeySizeBytes}
          label={`${paper.title} answer key`}
        />
      )}
    </div>
  );
}
