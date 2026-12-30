import React from 'react';
import { HodivoDirectAdCard } from '@/components/ads/hodivo-direct-ad';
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
        className={
          size.id === 'tall'
            ? styles.previewWidthTall
            : size.id === 'compact'
              ? styles.previewWidthCompact
              : styles.previewWidthWide
        }
        aria-label={`${size.label} advertisement preview`}
      >
        <p className={styles.advertisementLabel}>Sponsored</p>
        <HodivoDirectAdCard
          preview
          size={size.id}
          delivery={{
            deliveryId: '',
            imageUrl: format === 'image' ? (artwork?.url ?? null) : null,
            headline: headline.trim() || 'Your ad headline appears here',
            description: description.trim(),
            businessName: businessName.trim(),
            destinationHostname: destinationHostname || 'example.com',
          }}
        />
        {format === 'image' && (
          <p className={styles.cropSourceNote}>
            {!artwork
              ? `Upload a PNG, JPEG, or WebP image to preview ${size.label}.`
              : artwork.isFallback &&
                `Showing your ${artwork.sourceLabel} image`}
          </p>
        )}
      </article>
    </div>
  );
}
