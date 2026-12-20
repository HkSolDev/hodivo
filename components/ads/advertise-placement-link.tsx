import React from 'react';
import styles from './advertise-placement-link.module.css';

export type AdvertisePlacement = 'inline' | 'sidebar' | 'bottom';

const advertisePlacementCopy: Record<
  AdvertisePlacement,
  { title: string; detail?: string }
> = {
  inline: { title: 'Your ad could appear here' },
  sidebar: {
    title: 'Reach exam aspirants',
    detail: 'Showcase your course, service, or study material.',
  },
  bottom: {
    title: 'Have something exam aspirants would find useful?',
    detail: 'See how it could appear on Hodivo.',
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
      <a className="button" href="/advertise">
        Preview your ad
      </a>
    </div>
  );
}
