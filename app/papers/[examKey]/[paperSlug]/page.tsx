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
import { formatJobDate, JobCard } from '../../../../components/jobs/job-card';
import {
  jobDisplayName,
  jobPath,
} from '../../../../components/jobs/job-sharing';
import { HistoricalCutoffsCard } from '../../../../components/jobs/historical-cutoffs-card';
import { JobPapersCard } from '../../../../components/papers/job-papers-card';
import {
  jobFacts,
  languageName,
  officialCutoffs,
  pickLinkedJob,
} from '../../../../components/papers/paper-page-data';
import { fetchJobDetail } from '../../../jobs/[id]/job-detail-data';
import { findCourseForPapers } from '../../../../lib/prep/api';
import { coursePath } from '../../../../lib/prep/progress';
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
  // The paper's own job wins: another recruitment's deadline and cutoffs above
  // this paper would read as if they belonged to it.
  const linked = pickLinkedJob(jobs) ?? pickLinkedJob(hub?.jobs ?? []);
  const [mockExam, course, linkedDetail] = await Promise.all([
    fetchMockTestExamPage(paper.examKey),
    findCourseForPapers(paper.examKey),
    linked ? fetchJobDetail(linked.job.id, revalidate) : null,
  ]);
  const cutoffs = officialCutoffs(
    linkedDetail?.status === 'ok'
      ? linkedDetail.job.reviewedDetails?.historical_cutoffs
      : null,
  );
  // Only SSC GD has a mock known to be this very shift. Elsewhere the link is
  // to the mocks filed under the same exam, and says no more than that.
  const sourcePapers = mockExam.data?.sourcePapers ?? [];
  const matchingMock = isSscGdSourcePaper
    ? sourcePapers.find((source) => source.setSlug === sscGdPaper.mockSetSlug)
    : undefined;
  const hasExamMocks = !isSscGdSourcePaper && sourcePapers.length > 0;
  const otherPapers = (hub?.papers ?? []).filter(
    (other) => other.slug !== paper.slug,
  );
  const otherJobs = jobs.filter((job) => job.id !== linked?.job.id);
  const lastDate = formatJobDate(linked?.job.applicationLastDate ?? null);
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

      {linked ? (
        <section className={`${styles.card} ${styles.jobCard}`}>
          <p className="small muted">
            {linked.closed ? 'Applications are closed. ' : null}
            {lastDate
              ? `Last date to apply: ${lastDate}`
              : 'Last date to apply is not specified.'}
          </p>
          <h2>{jobDisplayName(linked.job)}</h2>
          <dl className={styles.jobFacts}>
            {jobFacts(linked.job).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <Link
            href={jobPath(linked.job.id, linked.job.slug)}
            className={`button button-auto ${linked.closed ? 'button-secondary' : 'button-primary'}`}
          >
            View job
          </Link>
        </section>
      ) : null}

      {cutoffs.length > 0 ? (
        <div className={styles.cutoffs}>
          <HistoricalCutoffsCard items={cutoffs} />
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

      <section className={styles.section}>
        <h2>About this paper</h2>
        <dl className={styles.facts}>
          <div>
            <dt>Exam</dt>
            <dd>{paper.examName}</dd>
          </div>
          <div>
            <dt>Year</dt>
            <dd>{paper.year}</dd>
          </div>
          {paper.stageOrPaper ? (
            <div>
              <dt>Stage</dt>
              <dd>{paper.stageOrPaper}</dd>
            </div>
          ) : null}
          {paper.language ? (
            <div>
              <dt>Language</dt>
              <dd>{languageName(paper.language)}</dd>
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
      </section>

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

      {otherPapers.length > 0 ? (
        <section className={styles.section}>
          <h2>More {paper.examName} papers</h2>
          <JobPapersCard papers={otherPapers} examKey={paper.examKey} />
        </section>
      ) : null}

      {matchingMock || hasExamMocks || course ? (
        <section className={styles.section}>
          <h2>Practise and prepare</h2>
          <div className={styles.mockAction}>
            {matchingMock ? (
              <Link
                href={`/mock-tests/${paper.examKey}/${matchingMock.setSlug}`}
                className="button button-secondary"
              >
                Try this mock test
              </Link>
            ) : null}
            {matchingMock &&
            paper.questionCount &&
            matchingMock.questionCount < paper.questionCount ? (
              <span className="muted">
                {matchingMock.questionCount} of {paper.questionCount} questions
                available
              </span>
            ) : null}
            {hasExamMocks ? (
              <Link
                href={`/mock-tests/${paper.examKey}`}
                className="button button-secondary"
              >
                {paper.examName} mock tests
              </Link>
            ) : null}
            {course ? (
              <Link
                href={`/prepare/government/${coursePath(course)}`}
                className="button button-secondary"
              >
                Preparation course
              </Link>
            ) : null}
          </div>
        </section>
      ) : null}

      {otherJobs.length > 0 ? (
        <section className={styles.section}>
          <h2>Related {paper.examName} notifications</h2>
          <div className={styles.hubGrid}>
            {otherJobs.map((job) => (
              <JobCard key={job.id} job={job} compact />
            ))}
          </div>
        </section>
      ) : null}

      <div className={styles.adBuffer}>
        <DisplayAdPlacement placement="paper-detail" slotId={PAPERS_AD_SLOT} />
      </div>

      <CommunityPrompt placement="paper-detail" />

      <AffiliateRecommendationCard
        recommendation={recommendation}
        pagePath={`/papers/${paper.examKey}/${paper.slug}`}
        pageType="paper"
      />

      {previewQuestions.length + jobs.length >= 3 && (
        <div className={styles.adBuffer}>
          <DisplayAdPlacement placement="paper-detail-promo" />
        </div>
      )}
    </div>
  );
}
