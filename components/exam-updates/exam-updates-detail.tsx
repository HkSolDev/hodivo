import { recruitmentIssuerLogo } from '../../frontend/job-department-logo';
import { DepartmentLogo } from '../layout/department-logo';
import { PublicResourceLink } from '../auth/public-resource-link';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { JobCard, type PublicJobItem } from '../jobs/job-card';
import { SimilarJobsShelf } from '../jobs/job-detail-section';
import { jobDisplayName, jobPath } from '../jobs/job-sharing';
import type {
  AffiliateOfferLinkItem,
  AffiliateRecommendationItem,
  PublicPaperSummaryItem,
} from '../papers/papers-data';
import { CommunityPrompt } from '../community/community-prompt';
import { AffiliateRecommendationCard } from '../recommendations/affiliate-recommendation-card';
import {
  DisplayAdPlacement,
  ExamUpdatesAdPreview,
} from '../jobs/ad-placement-preview';
import { QualificationPoints } from '../jobs/qualification-points';
import {
  availabilityLabel,
  examUpdateKindLabel,
  examUpdatePublicationDate,
  examUpdateScopeLabel,
  examUpdateStageLabel,
  examUpdateStatusLabel,
  formatExamUpdateDate,
  parseAdmitCardDetails,
  parseResultDetails,
  type AdmitCardDetails,
  type ExamUpdateDetail,
  type ExamUpdateSummary,
  type ResultDetails,
} from './exam-updates-data';
import { pickFreePreparationPaper } from './exam-updates-next-links';
import styles from './exam-updates.module.css';

export interface RecommendedPaperHub {
  examKey: string;
  examName: string;
  paperCount: number;
  latestYear: number | null;
  href: string;
}

interface OfficialAction {
  href: string;
  label: string;
}

function buildActions(
  update: ExamUpdateDetail,
  resultDetails: ResultDetails | null,
  admitDetails: AdmitCardDetails | null,
): {
  primaryActions: OfficialAction[];
  supportingActions: OfficialAction[];
} {
  const primaryActions: OfficialAction[] = [];
  const supportingActions: OfficialAction[] = [];

  if (update.kind === 'RESULT') {
    for (const list of resultDetails?.lists ?? []) {
      primaryActions.push({
        href: list.url,
        label: list.region ? `${list.label} · ${list.region}` : list.label,
      });
    }
    if (resultDetails?.portalUrl) {
      primaryActions.push({
        href: resultDetails.portalUrl,
        label: 'Check result',
      });
    }
    if (resultDetails?.scorecardUrl) {
      const windowParts = [
        resultDetails.scorecardOpens,
        resultDetails.scorecardCloses,
      ].filter(Boolean);
      const suffix = windowParts.length ? ` (${windowParts.join(' – ')})` : '';
      supportingActions.push({
        href: resultDetails.scorecardUrl,
        label: `Scorecard${suffix}`,
      });
    }
    if (resultDetails?.cutoffUrl) {
      supportingActions.push({
        href: resultDetails.cutoffUrl,
        label: 'Cut-off marks',
      });
    }
  } else {
    if (admitDetails?.portalUrl) {
      primaryActions.push({
        href: admitDetails.portalUrl,
        label:
          update.kind === 'CITY_DETAILS'
            ? 'City details portal'
            : 'Download admit card',
      });
    }
    if (admitDetails?.officialHelpUrl) {
      supportingActions.push({
        href: admitDetails.officialHelpUrl,
        label: 'Official help',
      });
    }
  }

  if (primaryActions.length > 0) {
    supportingActions.push({
      href: update.officialNoticeUrl,
      label: 'Official notice',
    });
  } else {
    primaryActions.push({
      href: update.officialNoticeUrl,
      label: 'Official notice',
    });
  }

  return { primaryActions, supportingActions };
}

function parseIsoMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

function compareByTimestamp(
  current: Pick<ExamUpdateSummary, 'officialPublishedAt' | 'publishedAt'>,
  candidate: Pick<ExamUpdateSummary, 'officialPublishedAt' | 'publishedAt'>,
): number | null {
  const currentOfficial = parseIsoMs(current.officialPublishedAt);
  const candidateOfficial = parseIsoMs(candidate.officialPublishedAt);
  if (currentOfficial !== null || candidateOfficial !== null) {
    if (currentOfficial === null || candidateOfficial === null) return null;
    return candidateOfficial - currentOfficial;
  }
  const currentPublished = parseIsoMs(current.publishedAt);
  const candidatePublished = parseIsoMs(candidate.publishedAt);
  if (currentPublished === null || candidatePublished === null) return null;
  return candidatePublished - currentPublished;
}

function isNewerFollowUp(
  current: Pick<ExamUpdateSummary, 'officialPublishedAt' | 'publishedAt'>,
  candidate: Pick<ExamUpdateSummary, 'officialPublishedAt' | 'publishedAt'>,
): boolean {
  const diff = compareByTimestamp(current, candidate);
  return diff !== null && diff > 0;
}

function isStrictlyEarlier(
  current: Pick<ExamUpdateSummary, 'officialPublishedAt' | 'publishedAt'>,
  candidate: Pick<ExamUpdateSummary, 'officialPublishedAt' | 'publishedAt'>,
): boolean {
  const diff = compareByTimestamp(current, candidate);
  return diff !== null && diff < 0;
}

function normalizeStage(stage: string | null | undefined): string | null {
  const trimmed = stage?.trim().toUpperCase();
  return trimmed || null;
}

function isMatchingScopeForResult(
  update: ExamUpdateDetail,
  candidate: ExamUpdateSummary,
): boolean {
  if (
    update.scope === 'LIMITED_OR_UNRESOLVED' ||
    candidate.scope === 'LIMITED_OR_UNRESOLVED'
  ) {
    return false;
  }
  if (candidate.scope === 'RECRUITMENT_WIDE') {
    return true;
  }
  // A post-scoped admit card matches only a post-scoped result with verified linked posts.
  return (
    candidate.scope === 'POST_SCOPED' &&
    update.scope === 'POST_SCOPED' &&
    update.relatedJobs.length > 0
  );
}

function sameRecruitmentCandidates(
  update: ExamUpdateDetail,
): ExamUpdateSummary[] {
  const currentRecruitmentId = update.recruitmentId ?? update.recruitment.id;
  if (!currentRecruitmentId || update.scope === 'LIMITED_OR_UNRESOLVED')
    return [];
  const seenSlugs = new Set<string>();
  const candidates: ExamUpdateSummary[] = [];

  for (const item of update.relatedUpdates ?? []) {
    if (
      item.id === update.id ||
      item.slug === update.slug ||
      item.status !== 'PUBLISHED' ||
      item.scope === 'LIMITED_OR_UNRESOLVED' ||
      (update.scope === 'RECRUITMENT_WIDE' && item.scope !== 'RECRUITMENT_WIDE')
    ) {
      continue;
    }
    if (item.recruitment.id !== currentRecruitmentId) {
      continue;
    }
    if (seenSlugs.has(item.slug)) continue;
    seenSlugs.add(item.slug);
    candidates.push(item);
  }

  return candidates;
}

function noticeTimestampMs(
  item: Pick<ExamUpdateSummary, 'officialPublishedAt' | 'publishedAt'>,
): number {
  return (
    parseIsoMs(item.officialPublishedAt) ?? parseIsoMs(item.publishedAt) ?? 0
  );
}

function pickFollowUpUpdate(
  update: ExamUpdateDetail,
): ExamUpdateSummary | null {
  const candidates = sameRecruitmentCandidates(update);
  if (!candidates.length) return null;

  const correction = candidates.find(
    (item) => item.supersedesUpdateId === update.id,
  );
  if (correction) return correction;

  const newer = candidates.filter((item) => isNewerFollowUp(update, item));
  if (!newer.length) return null;

  return newer[0];
}

function pickEarlierUpdate(update: ExamUpdateDetail): ExamUpdateSummary | null {
  const currentRecruitmentId = update.recruitmentId ?? update.recruitment.id;
  const currentStage = normalizeStage(update.stage);

  const candidates = sameRecruitmentCandidates(update).filter((item) => {
    if (!isStrictlyEarlier(update, item)) return false;

    if (update.kind === 'RESULT') {
      if (item.kind !== 'ADMIT_CARD') return false;
      if (
        !currentRecruitmentId ||
        item.recruitment.id !== currentRecruitmentId
      ) {
        return false;
      }
      const itemStage = normalizeStage(item.stage);
      if (!currentStage || !itemStage || itemStage !== currentStage) {
        return false;
      }
      return isMatchingScopeForResult(update, item);
    }

    return true;
  });
  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    if (update.kind !== 'RESULT') {
      const aResult = a.kind === 'RESULT' ? 1 : 0;
      const bResult = b.kind === 'RESULT' ? 1 : 0;
      if (aResult !== bResult) return bResult - aResult;
    }
    return noticeTimestampMs(b) - noticeTimestampMs(a);
  });

  return candidates[0];
}

function UpdateLinkCard({
  item,
  metaOverride,
}: {
  item: ExamUpdateSummary;
  metaOverride?: string;
}) {
  const stage = examUpdateStageLabel(item.stage);
  const date = examUpdatePublicationDate(item);
  const meta =
    metaOverride ??
    [examUpdateKindLabel(item.kind), stage].filter(Boolean).join(' · ');

  return (
    <li className={styles.card}>
      <Link
        href={`/exam-updates/${encodeURIComponent(item.slug)}`}
        className={styles.rowLink}
      >
        <div className={styles.rowMain}>
          <span className={styles.title}>{item.title}</span>
          {meta ? <span className={styles.stage}>{meta}</span> : null}
        </div>
        {date ? (
          <span className={styles.cardDate}>
            {meta ? (
              <span className={styles.mobileSep} aria-hidden="true">
                {' · '}
              </span>
            ) : null}
            {date.text}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function ExploreRecruitmentSection({ update }: { update: ExamUpdateDetail }) {
  const followUp = pickFollowUpUpdate(update);
  const earlier = followUp ? null : pickEarlierUpdate(update);
  const jobs = update.relatedJobs.slice(0, 2);
  if (!followUp && !earlier && jobs.length === 0) return null;

  const earlierMeta =
    earlier && update.kind === 'RESULT' && earlier.kind === 'ADMIT_CARD'
      ? 'Previous admit card'
      : undefined;

  return (
    <>
      {earlier ? (
        <section
          className={styles.explore}
          aria-labelledby="earlier-in-recruitment"
        >
          <h2 id="earlier-in-recruitment">Earlier in this recruitment</h2>
          <ul className={styles.list}>
            <UpdateLinkCard item={earlier} metaOverride={earlierMeta} />
          </ul>
        </section>
      ) : null}
      {followUp || jobs.length > 0 ? (
        <section
          className={styles.explore}
          aria-labelledby="explore-recruitment"
        >
          <h2 id="explore-recruitment">Explore this recruitment</h2>
          <ul className={styles.list}>
            {followUp ? <UpdateLinkCard item={followUp} /> : null}
            {jobs.map((job) => (
              <li key={job.id} className={styles.card}>
                <Link
                  href={jobPath(job.id, job.slug)}
                  className={styles.rowLink}
                >
                  <div className={styles.rowMain}>
                    <span className={styles.title}>{jobDisplayName(job)}</span>
                    <span className={styles.stage}>
                      {job.organization ?? 'Recruitment details'}
                    </span>
                  </div>
                  <span className={styles.cardDate} aria-hidden="true">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: string | number | null;
}) {
  if (value === null || value === '') return null;
  return <Fact label={label}>{value}</Fact>;
}

function NextStepsDisclosure({
  update,
  resultDetails,
  admitDetails,
}: {
  update: ExamUpdateDetail;
  resultDetails: ResultDetails | null;
  admitDetails: AdmitCardDetails | null;
}) {
  if (update.kind === 'RESULT') {
    const details = resultDetails;
    const hasNextAction = Boolean(
      details?.nextStage ||
      details?.nextStepDeadline ||
      details?.nextSteps?.length ||
      details?.provisionalConditions.length,
    );
    if (!hasNextAction || !details) return null;

    return (
      <details className={styles.disclosure}>
        <summary>What to do next</summary>
        {(details.nextStage || details.nextStepDeadline) && (
          <dl className={styles.facts}>
            <DetailRow label="Next stage" value={details.nextStage} />
            <DetailRow label="Deadline" value={details.nextStepDeadline} />
          </dl>
        )}
        {details.nextSteps?.length ? (
          <div className={styles.lists}>
            <ol>
              {details.nextSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        ) : null}
        {details.provisionalConditions.length ? (
          <p className={styles.note}>
            {details.provisionalConditions.join(' · ')}
          </p>
        ) : null}
      </details>
    );
  }

  const details = admitDetails;
  if (!details) return null;
  const availability = details.availability
    ? availabilityLabel(details.availability)
    : null;
  const hasNextAction = Boolean(
    availability ||
    details.releaseRule ||
    details.schedule ||
    details.requiredDocuments.length ||
    details.reportingInstructions ||
    details.instructions,
  );
  if (!hasNextAction) return null;

  return (
    <details className={styles.disclosure} open>
      <summary>What to do next</summary>
      <dl className={styles.facts}>
        <DetailRow label="Availability" value={availability} />
        <DetailRow label="Release rule" value={details.releaseRule} />
        <DetailRow label="Schedule" value={details.schedule} />
        <DetailRow
          label="Required documents"
          value={details.requiredDocuments.join(', ')}
        />
        <DetailRow
          label="Reporting instructions"
          value={details.reportingInstructions}
        />
      </dl>
      {details.instructions ? (
        <p className={styles.note}>{details.instructions}</p>
      ) : null}
    </details>
  );
}

export function MatchedPaperSection({
  matchedPaper,
  targetStageLabel,
}: {
  matchedPaper: PublicPaperSummaryItem | null;
  targetStageLabel: string | null;
}) {
  if (!matchedPaper) return null;
  return (
    <section className={styles.explore} aria-labelledby="practice-next">
      <h2 id="practice-next">
        Practice for {targetStageLabel ?? matchedPaper.examName}
      </h2>
      <ul className={styles.list}>
        <li className={styles.card}>
          <Link
            href={`/papers/${matchedPaper.examKey}/${matchedPaper.slug}`}
            className={styles.rowLink}
          >
            <div className={styles.rowMain}>
              <span className={styles.title}>
                {targetStageLabel
                  ? `${targetStageLabel} previous-year papers`
                  : `${matchedPaper.examName} previous-year papers`}
              </span>
              <span className={styles.stage}>{matchedPaper.title}</span>
            </div>
            <span className={styles.cardDate} aria-hidden="true">
              →
            </span>
          </Link>
        </li>
      </ul>
    </section>
  );
}

export function RecommendedJobsShelf({
  jobs,
}: {
  jobs: readonly PublicJobItem[];
}) {
  if (!jobs.length) return null;
  return (
    <SimilarJobsShelf
      id="recommended-jobs"
      title="Recommended open jobs"
      viewAllHref="/jobs"
      viewAllLabel="View all open jobs →"
      classNames={{
        section: styles.shelfSection,
        header: styles.shelfHeader,
        actions: styles.shelfActions,
        stepButton: styles.stepButton,
        rail: styles.shelfRail,
      }}
    >
      {jobs.slice(0, 6).map((job) => (
        <JobCard key={job.id} job={job} compact summaryOnly />
      ))}
    </SimilarJobsShelf>
  );
}

export function RecommendedPaperHubsShelf({
  hubs,
}: {
  hubs: readonly RecommendedPaperHub[];
}) {
  if (!hubs.length) return null;
  return (
    <SimilarJobsShelf
      id="recommended-papers"
      title="Previous-year papers"
      viewAllHref="/papers"
      viewAllLabel="View all papers →"
      classNames={{
        section: styles.shelfSection,
        header: styles.shelfHeader,
        actions: styles.shelfActions,
        stepButton: styles.stepButton,
        rail: styles.shelfRail,
      }}
    >
      {hubs.slice(0, 6).map((hub) => (
        <Link key={hub.examKey} href={hub.href} className={styles.paperCard}>
          <span className={styles.paperCardTitle}>{hub.examName}</span>
          <span className={styles.paperCardMeta}>
            {hub.paperCount} previous-year{' '}
            {hub.paperCount === 1 ? 'paper' : 'papers'}
            {hub.latestYear ? ` · ${hub.latestYear}` : ''}
          </span>
        </Link>
      ))}
    </SimilarJobsShelf>
  );
}

export function ExamUpdateDetailView({
  update,
  freePaper = null,
  paidRecommendation = null,
  extraOffers = [],
  recommendedJobs = [],
  recommendedPaperHubs = [],
  recommendedJobsSlot,
  recommendedPaperHubsSlot,
}: {
  update: ExamUpdateDetail;
  freePaper?: PublicPaperSummaryItem | null;
  paidRecommendation?: AffiliateRecommendationItem | null;
  extraOffers?: readonly AffiliateOfferLinkItem[];
  recommendedJobs?: readonly PublicJobItem[];
  recommendedPaperHubs?: readonly RecommendedPaperHub[];
  recommendedJobsSlot?: ReactNode;
  recommendedPaperHubsSlot?: ReactNode;
}) {
  const resultDetails =
    update.kind === 'RESULT' ? parseResultDetails(update.details) : null;
  const admitDetails =
    update.kind !== 'RESULT' ? parseAdmitCardDetails(update.details) : null;
  const matchedPaper = freePaper
    ? pickFreePreparationPaper([freePaper], update, resultDetails)
    : null;
  const targetStageLabel = resultDetails?.nextStage?.trim() || null;
  const showRecommendedJobs =
    update.relatedJobs.length === 0 && recommendedJobs.length > 0;
  const showRecommendedPapers =
    !matchedPaper && recommendedPaperHubs.length > 0;
  const stage = examUpdateStageLabel(update.stage);
  const publicationDate = examUpdatePublicationDate(update);
  const verified = formatExamUpdateDate(update.verifiedAt);
  const { primaryActions, supportingActions } = buildActions(
    update,
    resultDetails,
    admitDetails,
  );

  const metaParts = [
    update.kind !== 'RESULT' ? examUpdateKindLabel(update.kind) : null,
    stage,
    publicationDate?.text,
  ].filter(Boolean);
  const notes = resultDetails?.notes ?? admitDetails?.notes ?? null;
  const isPublishedResult =
    update.kind === 'RESULT' && update.status === 'PUBLISHED';
  const isPublishedAdmitCard =
    update.kind === 'ADMIT_CARD' && update.status === 'PUBLISHED';
  const hasGooglePlacement = isPublishedResult || isPublishedAdmitCard;
  const detailAdPreview =
    !hasGooglePlacement && process.env.NODE_ENV !== 'production' ? (
      <ExamUpdatesAdPreview variant="bottom" />
    ) : null;

  return (
    <article className={styles.page}>
      <nav
        className={`small muted ${styles.breadcrumb}`}
        aria-label="Breadcrumb"
      >
        <Link href="/">Home</Link>
        {' › '}
        <Link href="/exam-updates">Exam updates</Link>
        {' › '}
        <span aria-current="page">{update.title}</span>
      </nav>

      <header className={styles.header}>
        {update.status !== 'PUBLISHED' && (
          <div className={styles.cardHeader}>
            <span className={styles.status}>
              {examUpdateStatusLabel(update.status)}
            </span>
          </div>
        )}
        <h1>
          <DepartmentLogo
            path={recruitmentIssuerLogo(update.recruitment.issuerKey)}
          />
          {update.title}
        </h1>
        {metaParts.length > 0 && (
          <p className={styles.meta}>{metaParts.join(' · ')}</p>
        )}
        {update.summary ? (
          <QualificationPoints
            points={[update.summary]}
            singleClassName={styles.summary}
            listClassName={styles.summary}
            collapsedClassName={styles.summaryCollapsed}
          />
        ) : null}
      </header>

      <section className={styles.actions} aria-label="Official actions">
        {primaryActions.map((action, index) => (
          <PublicResourceLink
            key={`${action.label}-${action.href}`}
            href={action.href}
            target="_blank"
            rel="noopener noreferrer"
            className={
              primaryActions.length === 1 && index === 0
                ? styles.primaryAction
                : styles.action
            }
          >
            {action.label} ↗
          </PublicResourceLink>
        ))}
        {supportingActions.map((action) => (
          <PublicResourceLink
            key={`${action.label}-${action.href}`}
            href={action.href}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.action}
          >
            {action.label} ↗
          </PublicResourceLink>
        ))}
      </section>

      <CommunityPrompt placement="exam-update-detail" />

      {isPublishedResult ? (
        <DisplayAdPlacement placement="result-detail" slotId="7192996555" />
      ) : isPublishedAdmitCard ? (
        <DisplayAdPlacement placement="admit-card-detail" slotId="2196654899" />
      ) : null}

      <NextStepsDisclosure
        update={update}
        resultDetails={resultDetails}
        admitDetails={admitDetails}
      />

      <details className={styles.disclosure} open>
        <summary>Notice information</summary>
        <dl className={styles.facts}>
          <Fact label="Recruitment">{update.recruitment.title}</Fact>
          <Fact label="Cycle">{update.recruitment.cycleLabel}</Fact>
          {update.recruitment.advertisementNumber ? (
            <Fact label="Advertisement">
              {update.recruitment.advertisementNumber}
            </Fact>
          ) : null}
          {resultDetails?.cutoff !== null &&
          resultDetails?.cutoff !== undefined ? (
            <Fact label="Cut-off">{resultDetails.cutoff}</Fact>
          ) : null}
          <Fact label="Scope">{examUpdateScopeLabel(update.scope)}</Fact>
          {verified ? <Fact label="Verified">{verified}</Fact> : null}
          {notes ? <Fact label="Notes">{notes}</Fact> : null}
        </dl>
      </details>

      <ExploreRecruitmentSection update={update} />

      {matchedPaper ? (
        <MatchedPaperSection
          matchedPaper={matchedPaper}
          targetStageLabel={targetStageLabel}
        />
      ) : null}

      {paidRecommendation?.primary?.url ? (
        <AffiliateRecommendationCard
          recommendation={paidRecommendation}
          extraOffers={extraOffers}
          pagePath={`/exam-updates/${update.slug}`}
          pageType="result"
        />
      ) : null}

      {!paidRecommendation?.primary?.url ? detailAdPreview : null}

      {recommendedJobsSlot ??
        (showRecommendedJobs ? (
          <RecommendedJobsShelf jobs={recommendedJobs} />
        ) : null)}

      {paidRecommendation?.primary?.url ? detailAdPreview : null}

      {recommendedPaperHubsSlot ??
        (showRecommendedPapers ? (
          <RecommendedPaperHubsShelf hubs={recommendedPaperHubs} />
        ) : null)}
      {hasGooglePlacement && (
        <DisplayAdPlacement placement="exam-update-detail-promo" />
      )}
    </article>
  );
}
