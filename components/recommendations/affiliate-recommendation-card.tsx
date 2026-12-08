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
  pagePath: string;
  pageType: 'paper' | 'job';
  embedded?: boolean;
  hideHeading?: boolean;
}

function accordionTitleForCategory(
  category: 'Books' | 'Test Series' | 'Course',
): string {
  if (category === 'Test Series') return 'Test series';
  if (category === 'Course') return 'Online courses';
  return 'Books & ebooks';
}

function offerSubtitle(offer: AffiliateOfferLinkItem): string {
  if (offer.isSearchFallback) {
    return `Previous year solved papers & practice sets on ${offer.provider}`;
  }
  return `Recommended study resource on ${offer.provider}`;
}

export function AffiliateRecommendationCard({
  recommendation,
  pagePath,
  pageType,
  embedded = false,
  hideHeading = false,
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

  const offers: AffiliateOfferLinkItem[] = [recommendation.primary];
  if (recommendation.mode === 'MIXED' && recommendation.contextualSearch) {
    offers.push(recommendation.contextualSearch);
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
                <span>{accordionTitleForCategory(category)}</span>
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
                    {offer.isSearchFallback
                      ? `Browse on ${offer.provider} →`
                      : `View on ${offer.provider} →`}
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
