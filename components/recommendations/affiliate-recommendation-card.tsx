'use client';

import React, { useEffect, useRef } from 'react';
import { track } from '@vercel/analytics';
import {
  affiliateResourceCategory,
  type AffiliateOfferLinkItem,
  type AffiliateRecommendationItem,
} from '../papers/papers-data';
import { affiliateProviderPriority } from '@/frontend/affiliate-provider-priority';
import styles from './affiliate-recommendation-card.module.css';

const FORBIDDEN_PROVIDER_NAME_RE =
  /\b(?:amazon|examatlas|testbook|bookchor|test\s*series\s*pro|testseriespro|physics\s*wallah|pw)\b/i;

export interface AffiliateRecommendationCardProps {
  recommendation: AffiliateRecommendationItem | null | undefined;
  extraOffers?: readonly AffiliateOfferLinkItem[];
  pagePath: string;
  pageType: 'paper' | 'job' | 'result' | 'admit-card';
  embedded?: boolean;
  hideHeading?: boolean;
  compactSingleOffer?: boolean;
  feed?: boolean;
  stageLabel?: string | null;
}

function compactCtaLabel(category: 'Books' | 'Test Series' | 'Course'): string {
  if (category === 'Test Series') return 'View test series ↗';
  if (category === 'Course') return 'View course ↗';
  return 'View book ↗';
}

function compactBenefitCopy(
  category: 'Books' | 'Test Series' | 'Course',
  stageLabel: string | null | undefined,
): string {
  const target = stageLabel ? `for ${stageLabel}` : 'for the next stage';
  if (category === 'Test Series') return `Timed mock practice ${target}`;
  if (category === 'Course') return `Structured preparation ${target}`;
  return `Focused study book ${target}`;
}

function isPrepBookFallback(offer: AffiliateOfferLinkItem): boolean {
  return (
    offer.isSearchFallback && offer.ctaLabel === 'Browse preparation books'
  );
}

function compactSubtitle(offer: AffiliateOfferLinkItem): string | null {
  if (isPrepBookFallback(offer)) {
    return 'Interview, aptitude & preparation guides';
  }
  if (offer.isSearchFallback) {
    return 'Solved papers & latest exam guide';
  }
  if (offer.providerKey === 'bookchor') {
    return 'Affordable paperbacks & exam books';
  }
  if (offer.isFree) {
    return 'Free mock test with solutions';
  }
  return null;
}

function accordionTitleForOffer(
  offer: AffiliateOfferLinkItem,
  category: 'Books' | 'Test Series' | 'Course',
): string {
  if (offer.url.includes('/practice-tests/')) return 'Practice tests';
  if (offer.resourceType === 'EBOOK') return 'Ebooks';
  if (isPrepBookFallback(offer)) return 'Preparation books';
  if (category === 'Test Series') return 'Mock tests';
  if (category === 'Course') return 'Online courses';
  return 'Previous year papers';
}

function standardCtaLabel(
  offer: AffiliateOfferLinkItem,
  category: 'Books' | 'Test Series' | 'Course',
): string {
  if (isPrepBookFallback(offer)) return 'Explore study books →';
  if (offer.ctaLabel && !FORBIDDEN_PROVIDER_NAME_RE.test(offer.ctaLabel)) {
    return `${offer.ctaLabel} →`;
  }
  if (offer.providerKey === 'amazon' && offer.isSearchFallback) {
    return 'Check previous year papers →';
  }
  if (offer.providerKey === 'bookchor') {
    return 'Browse exam books →';
  }
  if (offer.isSearchFallback) return 'Check previous year papers →';
  if (offer.url.includes('/practice-tests/')) return 'Start practice test →';
  if (offer.resourceType === 'EBOOK') return 'View ebook →';
  if (category === 'Test Series') {
    return offer.isFree ? 'Start free mock test →' : 'Start mock test →';
  }
  if (category === 'Course') return 'View course →';
  return 'View previous year papers →';
}

function feedCtaLabel(
  offer: AffiliateOfferLinkItem,
  category: 'Books' | 'Test Series' | 'Course',
): string {
  if (offer.ctaLabel && !FORBIDDEN_PROVIDER_NAME_RE.test(offer.ctaLabel)) {
    return `${offer.ctaLabel} ↗`;
  }
  if (offer.providerKey === 'amazon' && offer.isSearchFallback) {
    return 'Check previous year papers ↗';
  }
  if (offer.providerKey === 'bookchor') {
    return 'Browse exam books ↗';
  }
  if (offer.url.includes('/practice-tests/')) return 'Start practice test ↗';
  if (offer.resourceType === 'EBOOK') return 'View ebook ↗';
  if (category === 'Test Series') {
    return offer.isFree ? 'Start free mock test ↗' : 'View mock tests ↗';
  }
  if (category === 'Course') return 'View course ↗';
  return 'View previous year papers ↗';
}

function offerSubtitle(offer: AffiliateOfferLinkItem): string | null {
  if (isPrepBookFallback(offer)) {
    return 'Interview, aptitude & preparation guides';
  }
  if (offer.isSearchFallback) {
    return 'Solved papers & latest exam guide';
  }
  if (offer.providerKey === 'bookchor') {
    return 'Affordable paperbacks & exam books';
  }
  if (offer.isFree) {
    return 'Free full-length mock test with solutions';
  }
  return null;
}

export function AffiliateRecommendationCard({
  recommendation,
  extraOffers = [],
  pagePath,
  pageType,
  embedded = false,
  hideHeading = false,
  compactSingleOffer = false,
  feed = false,
  stageLabel = null,
}: AffiliateRecommendationCardProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const trackedImpressionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!recommendation?.primary?.url) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const impressionKey = `${pagePath}::${recommendation.primary.id}`;
    if (trackedImpressionsRef.current.has(impressionKey)) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
          if (!timer && !trackedImpressionsRef.current.has(impressionKey)) {
            timer = setTimeout(() => {
              if (!trackedImpressionsRef.current.has(impressionKey)) {
                trackedImpressionsRef.current.add(impressionKey);
                track('affiliate_impression', {
                  page: pagePath,
                  pageType,
                  mode: recommendation.mode,
                  provider: recommendation.primary.provider,
                  offerId: recommendation.primary.id,
                });
              }
              observer.disconnect();
            }, 1000);
          }
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: 0.5 },
    );

    observer.observe(node);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [pagePath, pageType, recommendation]);

  if (!recommendation?.primary?.url) {
    return null;
  }

  function handleOutboundClick(offer: AffiliateOfferLinkItem) {
    if (!recommendation) return;
    track('affiliate_outbound_click', {
      page: pagePath,
      pageType,
      mode: recommendation.mode,
      provider: offer.provider,
      offerId: offer.id,
      isSearchFallback: offer.isSearchFallback,
    });
  }

  if (compactSingleOffer || feed) {
    const offer = recommendation.primary;
    if (offer.isSearchFallback && !feed) return null;
    const href = offer.url;
    if (!href) return null;
    const category = affiliateResourceCategory(offer);
    const headingText = feed
      ? 'Study resource'
      : stageLabel
        ? `Recommended for ${stageLabel}`
        : 'Recommended resource';

    return (
      <aside
        ref={containerRef}
        className={feed ? styles.feed : styles.section}
        aria-label={headingText}
        data-affiliate-mode={recommendation.mode}
        data-affiliate-provider={offer.provider}
      >
        {!hideHeading ? (
          <h2 className={feed ? styles.feedLabel : styles.heading}>
            {headingText}
          </h2>
        ) : null}
        <div className={styles.accordionBody}>
          <div className={styles.row}>
            <div className={styles.rowContent}>
              {!feed && (
                <p className={styles.subtitle}>
                  {compactBenefitCopy(category, stageLabel)}
                </p>
              )}
              <p className={styles.title}>{offer.title}</p>
              {compactSubtitle(offer) ? (
                <p className={styles.subtitle}>{compactSubtitle(offer)}</p>
              ) : null}
            </div>
            <a
              className={styles.cta}
              href={href}
              target="_blank"
              rel="noopener noreferrer sponsored"
              onClick={() => handleOutboundClick(offer)}
            >
              {feed ? feedCtaLabel(offer, category) : compactCtaLabel(category)}
            </a>
          </div>
        </div>
      </aside>
    );
  }

  const seenIds = new Set<string>();
  const offers: AffiliateOfferLinkItem[] = [];
  const candidates: AffiliateOfferLinkItem[] = [
    recommendation.primary,
    ...(recommendation.secondaryOffers ?? []),
    ...extraOffers,
    ...(recommendation.mode === 'MIXED' && recommendation.contextualSearch
      ? [recommendation.contextualSearch]
      : []),
  ];
  for (const candidate of candidates) {
    if (!candidate?.url || seenIds.has(candidate.id)) continue;
    seenIds.add(candidate.id);
    offers.push(candidate);
  }
  offers.sort(
    (a, b) =>
      affiliateProviderPriority(b.providerKey) -
      affiliateProviderPriority(a.providerKey),
  );

  return (
    <aside
      ref={containerRef}
      className={
        embedded ? `${styles.section} ${styles.embedded}` : styles.section
      }
      aria-label="Recommended study resources"
      data-affiliate-mode={recommendation.mode}
      data-affiliate-provider={recommendation.primary.provider}
    >
      {!hideHeading ? (
        <h2 className={styles.heading}>Recommended study resources</h2>
      ) : null}

      <div className={styles.accordionStack}>
        {offers.map((offer, index) => {
          const category = affiliateResourceCategory(offer);
          return (
            <details
              key={offer.id}
              className={styles.accordion}
              open={index === 0}
            >
              <summary className={styles.summary}>
                <span>{accordionTitleForOffer(offer, category)}</span>
                <svg
                  className={styles.chevron}
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </summary>
              <div className={styles.accordionBody}>
                <div className={styles.row}>
                  <div className={styles.rowContent}>
                    <div className={styles.meta}>
                      <span className={styles.categoryBadge}>{category}</span>
                      {offer.isFree ? (
                        <span className={styles.categoryBadge}>Free</span>
                      ) : null}
                    </div>
                    <p className={styles.title}>{offer.title}</p>
                    {offerSubtitle(offer) ? (
                      <p className={styles.subtitle}>{offerSubtitle(offer)}</p>
                    ) : null}
                  </div>

                  <a
                    className={styles.cta}
                    href={offer.url}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    onClick={() => handleOutboundClick(offer)}
                  >
                    {standardCtaLabel(offer, category)}
                  </a>
                </div>
              </div>
            </details>
          );
        })}
      </div>
    </aside>
  );
}
