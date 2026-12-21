'use client';

import React, { useState } from 'react';
import {
  answerKeyStatusLabel,
  safePaperPdfUrl,
  type PublicPaperDetailItem,
} from './papers-data';
import { PdfCanvasViewer } from './pdf-canvas-viewer';
import styles from './papers.module.css';

export function PaperReaderTabs({ paper }: { paper: PublicPaperDetailItem }) {
  const [selectedTab, setActiveTab] = useState<'question' | 'answer'>(
    'question',
  );
  const hasQuestionPaper = Boolean(
    safePaperPdfUrl(paper.questionPaperReaderUrl) ||
    safePaperPdfUrl(paper.questionPaperR2Url) ||
    safePaperPdfUrl(paper.questionPaperOfficialUrl),
  );
  const hasAnswerKey = Boolean(
    safePaperPdfUrl(paper.answerKeyReaderUrl) ||
    safePaperPdfUrl(paper.answerKeyR2Url) ||
    safePaperPdfUrl(paper.answerKeyOfficialUrl),
  );
  if (!hasQuestionPaper && !hasAnswerKey) return null;

  const activeTab =
    hasQuestionPaper && hasAnswerKey
      ? selectedTab
      : hasQuestionPaper
        ? 'question'
        : 'answer';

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

      {activeTab === 'question' ? (
        <PdfCanvasViewer
          key="question"
          inlineOnly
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
