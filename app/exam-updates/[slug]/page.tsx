import { cache, Suspense } from 'react';
import { jsonLdHtml } from '@/lib/json-ld';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  examUpdateArticleJsonLd,
  examUpdateDetailMetadata,
  fetchExamUpdateDetail,
  isValidExamUpdateSlug,
  parseResultDetails,
  type ExamUpdateDetail,
  type ResultDetails,
} from '../../../components/exam-updates/exam-updates-data';
import {
  DEFAULT_PRODUCTION_ORIGIN,
  trustedPublicOrigin,
} from '../../../components/jobs/job-sharing';
import {
  ExamUpdateDetailView,
  MatchedPaperSection,
  RecommendedJobsShelf,
  RecommendedPaperHubsShelf,
  type RecommendedPaperHub,
} from '../../../components/exam-updates/exam-updates-detail';
import {
  isFinalSelectionStage,
  pickFreePreparationPaper,
  resolveVerifiedExamKey,
} from '../../../components/exam-updates/exam-updates-next-links';
import type { JobsApiResponse } from '../../../components/jobs/catalogue-grid';
import { fetchPublicJobsRevalidated } from '../../../components/jobs/jobs-server-cache';
import {
  fetchPaperHub,
  fetchPaperHubs,
} from '../../../components/papers/papers-data';
import { resolveAffiliateRecommendation } from '../../../src/lib/affiliate-recommendations';

export const revalidate = 28800;

export function generateStaticParams() {
  return [];
}

function relevanceTokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !/^\d{4}$/.test(t));
}

function tokenMatchScore(haystack: string, tokens: readonly string[]): number {
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (lower.includes(token)) score += 1;
  }
  return score;
}

function inferEbookMatch(tokens: readonly string[]): {
  examKey: string;
  stageOrPaper: string | null;
} | null {
  const joined = tokens.join(' ');
  if (
    joined.includes('sbi') ||
    joined.includes('ibps') ||
    joined.includes('bank')
  ) {
    return { examKey: 'sbi-clerk', stageOrPaper: 'prelims' };
  }
  if (
    joined.includes('ctet') ||
    joined.includes('stet') ||
    joined.includes('kvs') ||
    joined.includes('tet') ||
    joined.includes('teacher') ||
    joined.includes('pgt') ||
    joined.includes('tgt')
  ) {
    return { examKey: 'ctet', stageOrPaper: 'paper 1' };
  }
  if (joined.includes('bpsc') || joined.includes('bihar')) {
    return { examKey: 'bpsc-tre', stageOrPaper: null };
  }
  return null;
}

function inferTestSeriesMatch(tokens: readonly string[]): {
  examKey: string;
  stageOrPaper: string | null;
} | null {
  const joined = tokens.join(' ');
  if (joined.includes('rrb') || joined.includes('railway')) {
    return { examKey: 'rrb-ntpc', stageOrPaper: 'cbt 1' };
  }
  if (joined.includes('ibps') || joined.includes('bank')) {
    return { examKey: 'ibps-rrb-clerk', stageOrPaper: null };
  }
  if (joined.includes('cpo')) {
    return { examKey: 'ssc-cpo', stageOrPaper: null };
  }
  if (joined.includes('chsl')) {
    return { examKey: 'ssc-chsl', stageOrPaper: 'tier 1' };
  }
  if (joined.includes('cgl')) {
    return { examKey: 'ssc-cgl', stageOrPaper: 'tier 1' };
  }
  if (joined.includes('mts')) {
    return { examKey: 'ssc-mts', stageOrPaper: null };
  }
  if (joined.includes('gd')) {
    return { examKey: 'ssc-gd', stageOrPaper: null };
  }
  if (joined.includes('epfo') || joined.includes('apfc')) {
    return { examKey: 'upsc-epfo', stageOrPaper: null };
  }
  if (joined.includes('cds')) {
    return { examKey: 'upsc-cds', stageOrPaper: null };
  }
  if (joined.includes('civil') && joined.includes('upsc')) {
    return { examKey: 'upsc-cse', stageOrPaper: null };
  }
  return null;
}

const loadExamUpdate = cache(async (slug: string) =>
  fetchExamUpdateDetail(slug),
);

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  if (!isValidExamUpdateSlug(slug)) {
    return {
      title: 'Exam update not found',
      robots: { index: false, follow: false },
    };
  }
  const update = await loadExamUpdate(slug);
  if (!update) {
    return {
      title: 'Exam update not found',
      robots: { index: false, follow: false },
    };
  }
  return examUpdateDetailMetadata(update, process.env.SITE_URL);
}

async function RecommendedJobsSection({
  queryTokens,
}: {
  queryTokens: readonly string[];
}) {
  const jobsResult = await fetchPublicJobsRevalidated<JobsApiResponse>(
    1,
    {
      q: '',
      qualification: '',
      sort: 'newest',
      status: 'open',
    },
    28800,
  ).catch(() => null);

  const recommendedJobs = (jobsResult?.data ?? [])
    .slice()
    .sort((a, b) => {
      const scoreDiff =
        tokenMatchScore(`${b.postName} ${b.organization ?? ''}`, queryTokens) -
        tokenMatchScore(`${a.postName} ${a.organization ?? ''}`, queryTokens);
      return scoreDiff;
    })
    .slice(0, 6);

  return <RecommendedJobsShelf jobs={recommendedJobs} />;
}

async function PaperPreparationSection({
  update,
  resultDetails,
  verifiedExamKey,
  queryTokens,
}: {
  update: ExamUpdateDetail;
  resultDetails: ResultDetails | null;
  verifiedExamKey: string | null;
  queryTokens: readonly string[];
}) {
  let freePaper = null;
  if (verifiedExamKey && update.kind === 'RESULT') {
    const hub = await fetchPaperHub(verifiedExamKey).catch(() => null);
    if (hub?.papers?.length) {
      freePaper = pickFreePreparationPaper(hub.papers, update, resultDetails);
    }
  }

  const matchedPaper = freePaper
    ? pickFreePreparationPaper([freePaper], update, resultDetails)
    : null;
  if (matchedPaper) {
    return (
      <MatchedPaperSection
        matchedPaper={matchedPaper}
        targetStageLabel={resultDetails?.nextStage?.trim() || null}
      />
    );
  }

  const hubsResult = await fetchPaperHubs().catch(() => null);
  const recommendedPaperHubs: RecommendedPaperHub[] = (hubsResult?.hubs ?? [])
    .filter((hub) => hub.paperCount > 0)
    .slice()
    .sort((a, b) => {
      const scoreDiff =
        tokenMatchScore(`${b.examName} ${b.examKey}`, queryTokens) -
        tokenMatchScore(`${a.examName} ${a.examKey}`, queryTokens);
      if (scoreDiff !== 0) return scoreDiff;
      return b.paperCount - a.paperCount;
    })
    .slice(0, 6)
    .map((hub) => ({
      examKey: hub.examKey,
      examName: hub.examName,
      paperCount: hub.paperCount,
      latestYear: hub.latestYear,
      href: `/papers/${hub.examKey}`,
    }));

  return <RecommendedPaperHubsShelf hubs={recommendedPaperHubs} />;
}

export default async function ExamUpdateDetailPage(props: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await props.params;
  if (!isValidExamUpdateSlug(slug)) {
    notFound();
  }

  const update = await loadExamUpdate(slug);
  if (update === null) {
    notFound();
  }
  if (update === undefined) {
    throw new Error('Exam update temporarily unavailable');
  }

  const resultDetails =
    update.kind === 'RESULT' ? parseResultDetails(update.details) : null;
  const verifiedExamKey = resolveVerifiedExamKey(update);
  const queryTokens = relevanceTokens(
    `${update.recruitment.title} ${update.title}`,
  );

  const isResult = update.kind === 'RESULT';
  const nextStage = resultDetails?.nextStage?.trim();
  const baseRecommendation =
    isResult &&
    (!verifiedExamKey || !nextStage || isFinalSelectionStage(update.stage))
      ? null
      : resolveAffiliateRecommendation({
          examKey: verifiedExamKey,
          examName: update.recruitment.title,
          title: update.title,
          stageOrPaper: isResult ? nextStage : update.stage,
          requireExactStage: isResult,
        });

  let paidRecommendation = baseRecommendation;
  if (baseRecommendation?.mode === 'AUTO') {
    const fallbackMatch = inferTestSeriesMatch(queryTokens);
    const familySeries = fallbackMatch
      ? resolveAffiliateRecommendation({
          examKey: fallbackMatch.examKey,
          examName: update.recruitment.title,
          title: update.title,
          stageOrPaper: fallbackMatch.stageOrPaper,
        })
      : null;
    if (familySeries && !familySeries.primary.isSearchFallback) {
      paidRecommendation = {
        mode: 'MIXED',
        primary: familySeries.primary,
        ...(familySeries.secondaryOffers?.length
          ? { secondaryOffers: familySeries.secondaryOffers }
          : {}),
        contextualSearch: baseRecommendation.primary,
      };
    }
  }

  const extraOffers = [];
  const practiceSet = isResult
    ? null
    : resolveAffiliateRecommendation({ examKey: 'current-affairs' });
  if (practiceSet && !practiceSet.primary.isSearchFallback) {
    extraOffers.push(practiceSet.primary);
  }
  const ebookMatch = isResult ? null : inferEbookMatch(queryTokens);
  if (ebookMatch) {
    const ebookRec = resolveAffiliateRecommendation({
      examKey: ebookMatch.examKey,
      stageOrPaper: ebookMatch.stageOrPaper,
    });
    if (
      ebookRec &&
      !ebookRec.primary.isSearchFallback &&
      ebookRec.primary.resourceType === 'EBOOK'
    ) {
      extraOffers.push(ebookRec.primary);
    }
  }

  const origin =
    trustedPublicOrigin(process.env.SITE_URL, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  const articleJsonLd = examUpdateArticleJsonLd(update, origin);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml(articleJsonLd),
        }}
      />
      <ExamUpdateDetailView
        update={update}
        paidRecommendation={paidRecommendation}
        extraOffers={extraOffers}
        recommendedJobsSlot={
          update.relatedJobs.length === 0 ? (
            <Suspense fallback={null}>
              <RecommendedJobsSection queryTokens={queryTokens} />
            </Suspense>
          ) : null
        }
        recommendedPaperHubsSlot={
          <Suspense fallback={null}>
            <PaperPreparationSection
              update={update}
              resultDetails={resultDetails}
              verifiedExamKey={verifiedExamKey}
              queryTokens={queryTokens}
            />
          </Suspense>
        }
      />
    </>
  );
}
