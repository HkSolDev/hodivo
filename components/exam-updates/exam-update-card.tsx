import React from 'react';
import Link from 'next/link';
import { recruitmentIssuerLogo } from '../../frontend/job-department-logo';
import { CommunityPrompt } from '../community/community-prompt';
import { DisplayAdPlacement } from '../jobs/ad-placement-preview';
import overview from '../jobs/home-overview.module.css';
import { DepartmentLogo } from '../layout/department-logo';
import type { AffiliateRecommendationItem } from '../papers/papers-data';
import { AffiliateRecommendationCard } from '../recommendations/affiliate-recommendation-card';
import {
  examUpdateKindLabel,
  examUpdatePublicationDate,
  examUpdateStageLabel,
  examUpdateStatusLabel,
  type ExamUpdateSummary,
} from './exam-updates-data';
import styles from './exam-updates.module.css';

export function ExamUpdateCard({
  update,
  showKindBadge,
  preview = false,
}: {
  update: ExamUpdateSummary;
  showKindBadge: boolean;
  preview?: boolean;
}) {
  const logoPath = recruitmentIssuerLogo(update.recruitment.issuerKey);
  const stage = examUpdateStageLabel(update.stage);
  const publicationDate = examUpdatePublicationDate(update);
  const showBadges = showKindBadge || update.status !== 'PUBLISHED';
  const href = `/exam-updates/${encodeURIComponent(update.slug)}`;
  const badges = showBadges && (
    <div className={styles.cardHeader}>
      {showKindBadge && (
        <span className={styles.kind}>{examUpdateKindLabel(update.kind)}</span>
      )}
      {update.status !== 'PUBLISHED' && (
        <span className={styles.status}>
          {examUpdateStatusLabel(update.status)}
        </span>
      )}
    </div>
  );

  if (preview) {
    return (
      <li>
        <Link href={href} className={overview.row}>
          {badges}
          <h3 className={overview.title}>
            <DepartmentLogo path={logoPath} />
            {update.title}
          </h3>
          {(stage || publicationDate) && (
            <div className={overview.meta}>
              {stage && <span className={overview.details}>{stage}</span>}
              {publicationDate && (
                <span className={overview.date}>{publicationDate.text}</span>
              )}
            </div>
          )}
        </Link>
      </li>
    );
  }

  return (
    <li className={styles.card}>
      <Link href={href} className={styles.rowLink}>
        <div className={styles.rowMain}>
          {badges}
          <h2 className={styles.title}>
            <DepartmentLogo path={logoPath} />
            {update.title}
          </h2>
          {stage && <span className={styles.stage}>{stage}</span>}
        </div>
        {publicationDate && (
          <span className={styles.cardDate}>
            {stage && (
              <span className={styles.mobileSep} aria-hidden="true">
                {' · '}
              </span>
            )}
            {publicationDate.text}
          </span>
        )}
      </Link>
    </li>
  );
}

export function ExamUpdateFeedRow({
  update,
  pageType,
  adSlotId,
  showCommunityPrompt = false,
  recommendation,
  showAd = false,
  houseAd = false,
}: {
  update: ExamUpdateSummary;
  pageType: 'result' | 'admit-card';
  adSlotId: string;
  showCommunityPrompt?: boolean;
  recommendation?: AffiliateRecommendationItem;
  showAd?: boolean;
  houseAd?: boolean;
}) {
  return (
    <>
      <ExamUpdateCard
        update={update}
        showKindBadge={update.kind === 'CITY_DETAILS'}
      />
      {showCommunityPrompt && (
        <li data-community-card>
          <CommunityPrompt
            placement={`exam-updates-${pageType}-feed`}
            variant="feed"
          />
        </li>
      )}
      {recommendation && (
        <li data-study-resource>
          <AffiliateRecommendationCard
            recommendation={recommendation}
            pagePath="/exam-updates"
            pageType={pageType}
            feed
          />
        </li>
      )}
      {showAd && (
        <DisplayAdPlacement
          placement="exam-updates-feed"
          slotId={adSlotId}
          houseAd={houseAd}
        />
      )}
    </>
  );
}
