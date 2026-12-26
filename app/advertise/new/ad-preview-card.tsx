import React from 'react';
import type {
  AdFormat,
  AdSizeConfig,
  ResolvedArtwork,
} from '@/lib/advertise/ad-sizes';
import styles from './ad-editor.module.css';

interface AdPreviewCardProps {
  size: AdSizeConfig;
  format: AdFormat;
  headline: string;
  description: string;
  businessName: string;
  destinationHostname: string;
  artwork: ResolvedArtwork | null;
  isSelected: boolean;
  onUseSize: () => void;
}

export function AdPreviewCard({
  size,
  format,
  headline,
  description,
  businessName,
  destinationHostname,
  artwork,
  isSelected,
  onUseSize,
}: AdPreviewCardProps) {
  const displayHeadline = headline.trim() || 'Your ad headline appears here';
  const displayDescription = description.trim();
  const displayBusiness = businessName.trim();
  const mediaClass =
    size.id === 'tall' ? styles.previewMediaTall : styles.previewMediaBanner;

  return (
    <div className={styles.previewCardWrap}>
      {!isSelected && (
        <div className={styles.unselectedBanner}>
          <span>{size.label} is not selected.</span>
          <button
            type="button"
            className={`button button-secondary ${styles.useSizeButton}`}
            onClick={onUseSize}
          >
            Use this size
          </button>
        </div>
      )}

      <article
        className={`${styles.previewCard} ${
          size.id === 'tall'
            ? styles.previewWidthTall
            : size.id === 'compact'
              ? styles.previewWidthCompact
              : styles.previewWidthWide
        }`}
        aria-label={`${size.label} advertisement preview`}
      >
        <div className={styles.previewTopRow}>
          <span className={styles.advertisementLabel}>Advertisement</span>
          {displayBusiness && (
            <span className={styles.previewBusiness}>{displayBusiness}</span>
          )}
        </div>

        {format === 'image' && (
          <div className={styles.previewArtworkBlock}>
            {artwork ? (
              <>
                <img
                  src={artwork.url}
                  alt={displayBusiness || displayHeadline}
                  className={`${styles.previewImage} ${mediaClass}`}
                />
                {artwork.isCroppedFallback && (
                  <p className={styles.cropSourceNote}>
                    Showing {artwork.sourceLabel} image (cropped)
                  </p>
                )}
              </>
            ) : (
              <div className={`${styles.previewPlaceholder} ${mediaClass}`}>
                <span>
                  Upload a PNG, JPEG, or WebP image to preview {size.label}.
                </span>
              </div>
            )}
          </div>
        )}

        <div className={styles.previewCopy}>
          <h3 className={styles.previewHeadline}>{displayHeadline}</h3>
          {displayDescription && (
            <p className={styles.previewDescription}>{displayDescription}</p>
          )}
          <p className={styles.previewHost}>
            {destinationHostname || 'example.com'}
          </p>
        </div>
      </article>
    </div>
  );
}
