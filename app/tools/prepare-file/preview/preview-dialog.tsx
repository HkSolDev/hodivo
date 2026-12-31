'use client';

// Full-screen look at the result, with a slider to try another size limit.
import { useEffect, useMemo, useRef, useState } from 'react';
import { IconButton } from '@/components/ui/icon-button';
import { formatBytes } from '@/lib/prepare-file/file-types';
import type { Format } from '@/lib/prepare-file/prepare';
import type { Requirements } from '@/lib/prepare-file/requirements';
import { useFilePreparation } from '../use-file-preparation';
import { useObjectUrl } from '../use-object-url';
import { usePreviewPages } from './use-preview-pages';
import styles from './preview-dialog.module.css';

function Picture({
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

export function PreviewDialog({
  files,
  start,
  format,
  separate,
  maximumKB,
  requirements,
  allowResize,
  onDone,
  onClose,
}: {
  files: File[];
  start: number;
  format: Format;
  separate: boolean;
  maximumKB: number;
  requirements: Requirements | null;
  allowResize: boolean;
  onDone: (maximumKB: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const [draft, setDraft] = useState(maximumKB);
  const [zoomed, setZoomed] = useState(false);
  // Separate photos are tried one at a time; a PDF needs all of them.
  const shown = useMemo(
    () => (separate ? [files[index]] : files),
    [files, index, separate],
  );
  const { output, error, invalidate } = useFilePreparation(
    shown,
    format,
    draft,
    requirements,
    allowResize,
    separate,
  );
  const preview = usePreviewPages(output);
  // Never describe a picture that is older than the choice on screen.
  const updating = !error && !preview.error && !preview.current;
  const item = output?.items?.[0];
  const bytes = item?.blob.size ?? output?.blob.size;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function show(next: number) {
    if (next < 0 || next >= files.length || next === index) return;
    invalidate();
    setIndex(next);
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label="Preview"
      onClose={onClose}
    >
      <header className={styles.bar}>
        <IconButton
          icon="close"
          label="Close preview"
          onClick={() => dialog.current?.close()}
        />
        <p aria-live="polite">
          <strong data-testid="preview-size">
            {bytes && !updating ? formatBytes(bytes) : '…'}
          </strong>
          <small>
            {updating
              ? 'Updating…'
              : item?.kept
                ? 'Your original: a new JPG was not smaller'
                : output && bytes! > draft * 1000
                  ? separate && !allowResize
                    ? `Can’t reach ${draft} KB at full width and height`
                    : `Couldn’t reach ${draft} KB`
                  : 'This is what you will download'}
          </small>
        </p>
        <button
          type="button"
          className="button button-primary button-auto"
          onClick={() => {
            if (draft !== maximumKB) onDone(draft);
            dialog.current?.close();
          }}
        >
          Done
        </button>
      </header>

      <div className={styles.stage}>
        {(error || preview.error) && (
          <p role="alert">{error || preview.error}</p>
        )}
        {preview.pages.map((blob, page) => (
          <Picture
            key={page}
            blob={blob}
            label={
              preview.pages.length > 1 ? `Page ${page + 1}` : 'Prepared result'
            }
            current={!separate && page === start}
            zoomed={zoomed}
            onZoom={() => setZoomed(!zoomed)}
          />
        ))}
      </div>

      <footer className={styles.controls}>
        {separate && files.length > 1 && (
          <div className={styles.pager}>
            <IconButton
              icon="left"
              label="Previous photo"
              aria-disabled={index === 0}
              onClick={() => show(index - 1)}
            />
            <span>
              {index + 1} of {files.length}
            </span>
            <IconButton
              icon="right"
              label="Next photo"
              aria-disabled={index === files.length - 1}
              onClick={() => show(index + 1)}
            />
          </div>
        )}
        <label>
          <span>
            {separate ? 'Size limit for each photo' : 'Size limit'}: {draft} KB
          </span>
          <input
            type="range"
            min={5}
            // Preparation accepts nothing above 50,000 KB.
            max={Math.min(50_000, Math.max(1000, maximumKB * 2))}
            step={5}
            value={draft}
            onChange={(event) => {
              invalidate();
              setDraft(Number(event.target.value));
            }}
          />
        </label>
        <button
          type="button"
          className="button button-secondary button-auto"
          aria-pressed={zoomed}
          onClick={() => setZoomed(!zoomed)}
        >
          {zoomed ? 'Fit to screen' : 'Zoom in'}
        </button>
      </footer>
    </dialog>
  );
}
