import React from 'react';
import { ActionButton } from '../ui/action-button';
import styles from './advertise-placement-link.module.css';

export type AdvertisePlacement = 'inline' | 'sidebar' | 'bottom';

const advertisePlacementCopy: Record<
  AdvertisePlacement,
  { title: string; detail?: string }
> = {
  inline: { title: 'Show your ad here from ₹1' },
  sidebar: {
    title: 'Promote on Hodivo',
    detail:
      'YouTube channel, app, website, coaching, or product. Live right after payment.',
  },
  bottom: {
    title: 'Got something to promote?',
    detail:
      'Show your YouTube channel, app, website, coaching, or product across Hodivo from ₹1. Goes live right after payment — pause anytime.',
  },
};

export function AdvertisePlacementPromo({
  placement = 'inline',
  className,
  titleClassName,
  detailClassName,
}: {
  placement?: AdvertisePlacement;
  className?: string;
  titleClassName?: string;
  detailClassName?: string;
}) {
  const { title, detail } = advertisePlacementCopy[placement];
  const adaptsToWidth = placement === 'inline';
  const wideCopy = advertisePlacementCopy.bottom;
  return (
    <div className={[styles.promo, className].filter(Boolean).join(' ')}>
      <p className={titleClassName}>
        {adaptsToWidth ? (
          <>
            <span className={styles.compactCopy}>{title}</span>
            <span className={styles.wideCopy}>{wideCopy.title}</span>
          </>
        ) : (
          title
        )}
      </p>
      {detail && <p className={detailClassName}>{detail}</p>}
      {adaptsToWidth && (
        <p
          className={[styles.wideCopy, detailClassName]
            .filter(Boolean)
            .join(' ')}
        >
          {wideCopy.detail}
        </p>
      )}
      <ActionButton href="/advertise">Advertise from ₹1</ActionButton>
    </div>
  );
}
