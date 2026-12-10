'use client';

import { track } from '@vercel/analytics';
import React, { useEffect, useRef, useState } from 'react';
import {
  COMMUNITY_PLATFORMS,
  getCommunityPrompt,
  type CommunityPlatform,
} from '../../frontend/community-links';
import { SocialIcon } from './social-icon';
import styles from './community-prompt.module.css';

export interface CommunityPromptProps {
  placement: string;
  variant?: 'feed' | 'card' | 'stacked';
  nowMs?: number;
  className?: string;
  dismissible?: boolean;
  onDismiss?: () => void;
}

export function CommunityPrompt({
  placement,
  variant = 'card',
  nowMs,
  className,
  dismissible = false,
  onDismiss,
}: CommunityPromptProps) {
  const [platform, setPlatform] = useState<CommunityPlatform>(() =>
    nowMs !== undefined ? getCommunityPrompt(nowMs) : COMMUNITY_PLATFORMS[0],
  );
  const [dismissed, setDismissed] = useState(false);
  const linkRef = useRef<HTMLAnchorElement | null>(null);
  const trackedRef = useRef(false);

  useEffect(() => {
    if (nowMs === undefined) {
      setPlatform(getCommunityPrompt(Date.now()));
    }
  }, [nowMs]);

  useEffect(() => {
    const node = linkRef.current;
    if (
      !node ||
      dismissed ||
      trackedRef.current ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((entry) => entry.isIntersecting) &&
          !trackedRef.current
        ) {
          trackedRef.current = true;
          track('community_prompt_impression', {
            platform: platform.platform,
            placement,
          });
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [dismissed, placement, platform.platform]);

  if (dismissed) {
    return null;
  }

  const classes = [
    styles.prompt,
    variant === 'feed' ? styles.feed : '',
    variant === 'stacked' ? styles.stacked : '',
    dismissible ? styles.dismissible : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const link = (
    <a
      ref={linkRef}
      href={platform.href}
      target="_blank"
      rel="noopener noreferrer"
      className={classes}
      data-community-prompt={platform.platform}
      data-community-placement={placement}
      onClick={() => {
        track('community_prompt_click', {
          platform: platform.platform,
          placement,
        });
      }}
    >
      <span className={styles.lead}>
        <span className={styles.iconBadge}>
          <SocialIcon platform={platform.platform} className={styles.icon} />
        </span>
        <span className={styles.text}>{platform.text}</span>
      </span>
      <span className={styles.action}>
        {platform.actionLabel} <span aria-hidden="true">↗</span>
      </span>
    </a>
  );

  if (!dismissible) {
    return link;
  }

  return (
    <div className={styles.wrapper}>
      {link}
      <button
        type="button"
        className={styles.dismissButton}
        aria-label="Dismiss community prompt"
        onClick={() => {
          setDismissed(true);
          onDismiss?.();
        }}
      >
        ×
      </button>
    </div>
  );
}
