'use client';

import React, { useEffect, useRef } from 'react';
import { track } from '@vercel/analytics';
import {
  affiliateResourceCategory,
  type AffiliateOfferLinkItem,
  type AffiliateRecommendationItem,
} from '../papers/papers-data';
import styles from './affiliate-recommendation-card.module.css';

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

function commissionDisclosure(offer: AffiliateOfferLinkItem): string {
  if (offer.providerKey === 'amazon') {
    return 'As an Amazon Associate, Hodivo earns from qualifying purchases.';
  }
  return 'Affiliate link — Hodivo may earn a commission at no extra cost.';
}

function accordionTitleForOffer(
  offer: AffiliateOfferLinkItem,
  category: 'Books' | 'Test Series' | 'Course',
): string {
  if (offer.url.includes('/practice-tests/')) return 'Practice tests';
  if (offer.resourceType === 'EBOOK') return 'Ebooks';
  if (category === 'Test Series') return 'Test series';
  if (category === 'Course') return 'Online courses';
  return 'Books & ebooks';
}

function standardCtaLabel(
  offer: AffiliateOfferLinkItem,
  category: 'Books' | 'Test Series' | 'Course',
): string {
  if (offer.isSearchFallback) return `Browse on ${offer.provider} →`;
  if (offer.url.includes('/practice-tests/')) return 'Start practice test →';
  if (offer.resourceType === 'EBOOK') return 'View ebook →';
  if (category === 'Test Series') return 'Start mock test →';
  if (category === 'Course') return 'View course →';
  return `View on ${offer.provider} →`;
}

function offerSubtitle(offer: AffiliateOfferLinkItem): string {
  if (offer.isSearchFallback) {
    return `Previous year solved papers & practice sets on ${offer.provider}`;
  }
  return `Recommended study resource on ${offer.provider}`;
}

function regularResourceUrl(offer: AffiliateOfferLinkItem): string | null {
  const url = new URL(offer.url);
  if (url.hostname === 'amzn.to') return null;
  const search =
    offer.providerKey === 'amazon' && url.pathname === '/s'
      ? url.searchParams.get('k')
      : null;
  url.search = '';
  url.hash = '';
  if (search) url.searchParams.set('k', search);
  return url.href;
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
    if (feed || !recommendation?.primary?.url) return;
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
  }, [feed, pagePath, pageType, recommendation]);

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
    const href = feed ? regularResourceUrl(offer) : offer.url;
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
              {!feed && (
                <p className={styles.subtitle}>
                  {`${offer.provider} · ${commissionDisclosure(offer)}`}
                </p>
              )}
            </div>
            <a
              className={styles.cta}
              href={href}
              target="_blank"
              rel={
                feed ? 'noopener noreferrer' : 'noopener noreferrer sponsored'
              }
              onClick={feed ? undefined : () => handleOutboundClick(offer)}
            >
              {feed
                ? `${category === 'Test Series' ? 'Try' : 'View'} on ${offer.provider} ↗`
                : compactCtaLabel(category)}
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
                      <span className={styles.providerText}>
                        {offer.provider}
                      </span>
                      {offer.isFree ? (
                        <span className={styles.categoryBadge}>Free</span>
                      ) : null}
                    </div>
                    <p className={styles.title}>{offer.title}</p>
                    <p className={styles.subtitle}>{offerSubtitle(offer)}</p>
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
