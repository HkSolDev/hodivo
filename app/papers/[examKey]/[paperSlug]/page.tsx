import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  answerKeyStatusLabel,
  safePaperPdfUrl,
  fetchPaperDetail,
  isValidPaperSlugSegment,
  normalizePreviewQuestions,
  paperBreadcrumbJsonLd,
  paperDetailMetadata,
} from '../../../../components/papers/papers-data';
import sscGdPaper from '../../../../content/exam-papers/ssc-gd-2025-02-07-shift-1.json';
import { fetchMockTestExamPage } from '../../../../components/mock-tests/mock-test-data';
import { PdfCanvasViewer } from '../../../../components/papers/pdf-canvas-viewer';
import { PaperReaderTabs } from '../../../../components/papers/paper-reader-tabs';
import { JobCard } from '../../../../components/jobs/job-card';
import { CommunityPrompt } from '../../../../components/community/community-prompt';
import { AffiliateRecommendationCard } from '../../../../components/recommendations/affiliate-recommendation-card';
import { resolveAffiliateRecommendation } from '../../../../src/lib/affiliate-recommendations';
import styles from '../../../../components/papers/papers.module.css';

export const revalidate = 28800;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata(props: {
  params: Promise<{ examKey: string; paperSlug: string }>;
}): Promise<Metadata> {
  const { examKey, paperSlug } = await props.params;
  if (
    !isValidPaperSlugSegment(examKey) ||
    !isValidPaperSlugSegment(paperSlug)
  ) {
    return {
      title: 'Not Found | Hodivo',
      robots: { index: false, follow: false },
    };
  }
  const detail = await fetchPaperDetail(examKey, paperSlug);
  if (!detail) {
    return {
      title: 'Not Found | Hodivo',
      robots: { index: false, follow: false },
    };
  }
  return paperDetailMetadata(detail.paper);
}

export default async function PaperDetailPage(props: {
  params: Promise<{ examKey: string; paperSlug: string }>;
}) {
  const { examKey, paperSlug } = await props.params;
  if (
    !isValidPaperSlugSegment(examKey) ||
    !isValidPaperSlugSegment(paperSlug)
  ) {
    notFound();
  }

  const detail = await fetchPaperDetail(examKey, paperSlug);
  if (!detail) {
    notFound();
  }

  const { paper, jobs } = detail;
  const recommendation =
    detail.recommendation ??
    resolveAffiliateRecommendation({
      examKey: paper.examKey,
      examName: paper.examName,
      paperSlug: paper.slug,
      title: paper.title,
      stageOrPaper: paper.stageOrPaper,
    });
  const officialQuestionUrl = safePaperPdfUrl(paper.questionPaperOfficialUrl);
  const isSscGdSourcePaper =
    paper.examKey === sscGdPaper.examKey && paper.slug === sscGdPaper.slug;
  const isReproducedPdf =
    isSscGdSourcePaper &&
    officialQuestionUrl === sscGdPaper.questionPaperOfficialUrl;
  const useInlineViewer = isReproducedPdf && !paper.questionPaperR2Url;
  const matchingMock = isSscGdSourcePaper
    ? (await fetchMockTestExamPage(paper.examKey)).data?.sourcePapers.find(
        (source) => source.setSlug === sscGdPaper.mockSetSlug,
      )
    : undefined;
  const officialAnswerUrl = safePaperPdfUrl(paper.answerKeyOfficialUrl);
  const previewQuestions = normalizePreviewQuestions(paper.previewQuestions);
  const breadcrumb = paperBreadcrumbJsonLd([
    { name: 'Home', path: '/' },
    { name: 'Previous year papers', path: '/papers' },
    { name: paper.examName, path: `/papers/${paper.examKey}` },
    { name: paper.title, path: `/papers/${paper.examKey}/${paper.slug}` },
  ]);

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }}
      />
      <nav
        className={`small muted ${styles.breadcrumb}`}
        aria-label="Breadcrumb"
      >
        <Link href="/">Home</Link>
        {' › '}
        <Link href="/papers">Previous year papers</Link>
        {' › '}
        <Link href={`/papers/${paper.examKey}`}>{paper.examName}</Link>
        {' › '}
        <span aria-current="page">{paper.title}</span>
      </nav>

      <header className={styles.header}>
        <h1>{paper.title}</h1>
        <div className={styles.metaRow}>
          <span>{paper.examName}</span>
          <span>· {paper.year}</span>
          {paper.stageOrPaper ? <span>· {paper.stageOrPaper}</span> : null}
          {safePaperPdfUrl(paper.answerKeyR2Url) || officialAnswerUrl ? (
            <span className={styles.badge}>
              {answerKeyStatusLabel(paper.answerKeyStatus)}
            </span>
          ) : null}
        </div>
      </header>

      <dl className={styles.facts}>
        <div>
          <dt>Exam</dt>
          <dd>{paper.examName}</dd>
        </div>
        <div>
          <dt>Year</dt>
          <dd>{paper.year}</dd>
        </div>
        {paper.language ? (
          <div>
            <dt>Language</dt>
            <dd>{paper.language}</dd>
          </div>
        ) : null}
        {typeof paper.questionCount === 'number' ? (
          <div>
            <dt>Questions</dt>
            <dd>{paper.questionCount}</dd>
          </div>
        ) : null}
        {typeof paper.durationMinutes === 'number' ? (
          <div>
            <dt>Duration</dt>
            <dd>{paper.durationMinutes} min</dd>
          </div>
        ) : null}
        {typeof paper.maxMarks === 'number' ? (
          <div>
            <dt>Max marks</dt>
            <dd>{paper.maxMarks}</dd>
          </div>
        ) : null}
      </dl>

      {matchingMock ? (
        <div className={styles.mockAction}>
          <Link
            href={`/mock-tests/${paper.examKey}/${matchingMock.setSlug}`}
            className="button button-primary"
          >
            Try this mock test
          </Link>
          {paper.questionCount &&
          matchingMock.questionCount < paper.questionCount ? (
            <span className="muted">
              {matchingMock.questionCount} of {paper.questionCount} questions
              available
            </span>
          ) : null}
        </div>
      ) : null}

      {(!useInlineViewer && officialQuestionUrl) || officialAnswerUrl ? (
        <div className={styles.officialLinks}>
          {!useInlineViewer && officialQuestionUrl ? (
            <a
              href={officialQuestionUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {isReproducedPdf
                ? 'Open question paper PDF'
                : 'Official question paper'}
            </a>
          ) : null}
          {officialAnswerUrl ? (
            <a
              href={officialAnswerUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Official answer key
            </a>
          ) : null}
        </div>
      ) : null}

      {useInlineViewer ? (
        <>
          <PdfCanvasViewer
            url={sscGdPaper.viewerPdfUrl}
            label="SSC GD question paper PDF"
            inlineOnly
          />
          {paper.answerKeyR2Url || officialAnswerUrl ? (
            <PaperReaderTabs
              paper={{ ...paper, questionPaperOfficialUrl: null }}
            />
          ) : (
            <p className="muted">
              Question paper reproduction · Official final key pending
              verification
            </p>
          )}
        </>
      ) : (
        <PaperReaderTabs paper={paper} />
      )}

      <CommunityPrompt placement="paper-detail" />

      <AffiliateRecommendationCard
        recommendation={recommendation}
        pagePath={`/papers/${paper.examKey}/${paper.slug}`}
        pageType="paper"
      />

      {previewQuestions.length > 0 ? (
        <section className={styles.section}>
          <h2>Sample questions from this paper</h2>
          <ol className={styles.questionList}>
            {previewQuestions.map((item) => (
              <li key={item.number}>
                <span>{item.prompt}</span>
                {item.topic ? (
                  <span className="small muted"> ({item.topic})</span>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {jobs.length > 0 ? (
        <section className={styles.section}>
          <h2>Related {paper.examName} notifications</h2>
          <div className={styles.hubGrid}>
            {jobs.map((job) => (
              <JobCard key={job.id} job={job} compact />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
