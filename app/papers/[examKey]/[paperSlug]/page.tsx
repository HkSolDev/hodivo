import { paperExamIssuerLogo } from '../../../../frontend/job-department-logo';
import { DepartmentLogo } from '../../../../components/layout/department-logo';
import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  answerKeyStatusLabel,
  safePaperPdfUrl,
  fetchPaperDetail,
  fetchPaperHub,
  isValidPaperSlugSegment,
  normalizePreviewQuestions,
  paperBreadcrumbJsonLd,
  paperDetailMetadata,
} from '../../../../components/papers/papers-data';
import sscGdPaper from '../../../../content/exam-papers/ssc-gd-2025-02-07-shift-1.json';
import { fetchMockTestExamPage } from '../../../../components/mock-tests/mock-test-data';
import { PaperReaderTabs } from '../../../../components/papers/paper-reader-tabs';
import { withSignedPaperReaderUrls } from '../../../../components/papers/paper-pdf-proxy';
import { openPaperSlug } from '../../../../components/papers/paper-hub-order';
import { JobCard } from '../../../../components/jobs/job-card';
import { CommunityPrompt } from '../../../../components/community/community-prompt';
import { AffiliateRecommendationCard } from '../../../../components/recommendations/affiliate-recommendation-card';
import { PAPERS_AD_SLOT } from '../../../../components/ads/adsense';
import { DisplayAdPlacement } from '../../../../components/jobs/ad-placement-preview';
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
  const [detail, hub] = await Promise.all([
    fetchPaperDetail(examKey, paperSlug),
    fetchPaperHub(examKey),
  ]);
  if (!detail) {
    return {
      title: 'Not Found | Hodivo',
      robots: { index: false, follow: false },
    };
  }
  const metadata = paperDetailMetadata(detail.paper);
  // Hide only when the list loaded: a short outage must not cache noindex on
  // the open paper.
  return !hub || openPaperSlug(hub.papers) === paperSlug
    ? metadata
    : { ...metadata, robots: { index: false, follow: true } };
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

  const [detail, hub] = await Promise.all([
    fetchPaperDetail(examKey, paperSlug),
    fetchPaperHub(examKey),
  ]);
  if (!detail) {
    notFound();
  }
  const guestPreview = openPaperSlug(hub?.papers ?? []) === paperSlug;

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
  const useReproducedPdf = isReproducedPdf && !paper.questionPaperR2Url;
  const matchingMock = isSscGdSourcePaper
    ? (await fetchMockTestExamPage(paper.examKey)).data?.sourcePapers.find(
        (source) => source.setSlug === sscGdPaper.mockSetSlug,
      )
    : undefined;
  const officialAnswerUrl = safePaperPdfUrl(paper.answerKeyOfficialUrl);
  const hasAnswerKey =
    safePaperPdfUrl(paper.answerKeyReaderUrl) ||
    safePaperPdfUrl(paper.answerKeyR2Url) ||
    officialAnswerUrl;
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
        <h1>
          <DepartmentLogo path={paperExamIssuerLogo(paper.examKey)} />
          {paper.title}
        </h1>
        <div className={styles.metaRow}>
          <span>{paper.examName}</span>
          <span>· {paper.year}</span>
          {paper.stageOrPaper ? <span>· {paper.stageOrPaper}</span> : null}
          {hasAnswerKey ? (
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

      {officialAnswerUrl && <p className="muted">Official answer key</p>}
      <PaperReaderTabs
        guestPreview={guestPreview}
        paper={withSignedPaperReaderUrls(
          useReproducedPdf
            ? {
                ...paper,
                questionPaperR2Url: sscGdPaper.viewerPdfUrl,
                questionPaperOfficialUrl: null,
              }
            : paper,
          guestPreview,
        )}
      />
      {useReproducedPdf && !hasAnswerKey && (
        <p className="muted">
          {paper.questionPaperReaderUrl
            ? 'Question paper reproduction available as a fallback'
            : 'Question paper reproduction'}{' '}
          · Official final key pending verification
        </p>
      )}

      <div className={styles.adBuffer}>
        <DisplayAdPlacement placement="paper-detail" slotId={PAPERS_AD_SLOT} />
      </div>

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
      {previewQuestions.length + jobs.length >= 3 && (
        <div className={styles.adBuffer}>
          <DisplayAdPlacement placement="paper-detail-promo" />
        </div>
      )}
    </div>
  );
}
