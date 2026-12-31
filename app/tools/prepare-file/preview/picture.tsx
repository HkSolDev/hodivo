'use client';

// One picture in the preview; tap to zoom.
import { useRef } from 'react';
import { useObjectUrl } from '../use-object-url';
import styles from './preview-dialog.module.css';

export function Picture({
  blob,
  label,
  current,
  zoomed,
  onZoom,
}: {
  blob: Blob;
  label: string;
  current: boolean;
  zoomed: boolean;
  onZoom: () => void;
}) {
  const url = useObjectUrl(blob);
  const image = useRef<HTMLImageElement>(null);
  return url ? (
    <img
      ref={image}
      src={url}
      alt={label}
      className={zoomed ? styles.zoomed : undefined}
      onClick={onZoom}
      // A PDF opens at the page that was tapped.
      onLoad={() => {
        if (current) image.current?.scrollIntoView({ block: 'nearest' });
      }}
    />
  ) : null;
}
