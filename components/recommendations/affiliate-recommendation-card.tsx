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

  const { primary, contextualSearch } = recommendation;

  const category = affiliateResourceCategory(primary);

  return (
    <aside
      ref={containerRef}
      className={embedded ? `${styles.section} ${styles.embedded}` : styles.section}
      aria-label="Recommended study resources"
      data-affiliate-mode={recommendation.mode}
      data-affiliate-provider={primary.provider}
    >
      {!hideHeading ? (
        <h3 className={styles.heading}>Recommended study resources</h3>
      ) : null}

      <div className={styles.row}>
        <div className={styles.rowContent}>
          <div className={styles.meta}>
            <span className={styles.categoryBadge}>{category}</span>
            <span className={styles.providerText}>{primary.provider}</span>
          </div>
          <p className={styles.title}>{primary.title}</p>
          <p className={styles.subtitle}>{offerSubtitle(primary)}</p>
        </div>

        <a
          className={styles.cta}
          href={primary.url}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={() => handleOutboundClick(primary)}
        >
          {primary.isSearchFallback
            ? `Browse on ${primary.provider} →`
            : `View on ${primary.provider} →`}
        </a>
      </div>

      {recommendation.mode === 'MIXED' && contextualSearch ? (
        <div className={styles.footerRow}>
          <a
            className={styles.exploreLink}
            href={contextualSearch.url}
            target="_blank"
            rel="noopener noreferrer sponsored"
            onClick={() => handleOutboundClick(contextualSearch)}
          >
            Explore more {contextualSearch.title} on {contextualSearch.provider} →
          </a>
        </div>
      ) : null}
    </aside>
  );
}
