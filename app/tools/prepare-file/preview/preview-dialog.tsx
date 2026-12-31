'use client';

// Full-screen look at the result, with a slider to try another size limit.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { IconButton } from '@/components/ui/icon-button';
import { formatBytes } from '@/lib/prepare-file/file-types';
import type { JoinLayout } from '@/lib/prepare-file/join-layout';
import type { Format } from '@/lib/prepare-file/prepare';
import type { Requirements } from '@/lib/prepare-file/requirements';
import { useFilePreparation } from '../use-file-preparation';
import { idFor } from '../image-order/file-id';
import { CropEditor } from './crop-editor';
import { Picture } from './picture';
import { usePreviewPages } from './use-preview-pages';
import styles from './preview-dialog.module.css';

export function PreviewDialog({
  files,
  start,
  format,
  separate,
  join,
  maximumKB,
  requirements,
  allowResize,
  onDone,
  onCrop,
  onClose,
}: {
  files: File[];
  start: number;
  format: Format;
  separate: boolean;
  join: JoinLayout | 'auto' | null;
  maximumKB: number;
  requirements: Requirements | null;
  allowResize: boolean;
  onDone: (maximumKB: number) => void;
  onCrop: (index: number, file: File) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const [draft, setDraft] = useState(maximumKB);
  const [zoomed, setZoomed] = useState(false);
  // The photo being cropped, if any.
  const [cropping, setCropping] = useState<number | null>(null);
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
    join,
  );
  const preview = usePreviewPages(output);
  // Never describe a picture that is older than the choice on screen.
  const updating = !error && !preview.error && !preview.current;
  const item = output?.items?.[0];
  const bytes = item?.blob.size ?? output?.blob.size;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const onePhoto = separate || files.length === 1;

  // Back from cropping, focus returns to the button that opened it.
  const lastCrop = useRef<number>(null);
  useEffect(() => {
    if (cropping !== null) {
      lastCrop.current = cropping;
    } else if (lastCrop.current !== null) {
      const buttons =
        dialog.current?.querySelectorAll<HTMLButtonElement>(
          'button[data-crop]',
        );
      buttons?.[onePhoto ? 0 : lastCrop.current]?.focus();
      lastCrop.current = null;
    }
  });

  function show(next: number) {
    if (next < 0 || next >= files.length || next === index) return;
    invalidate();
    setIndex(next);
  }

  // A PDF made from photos has one page each; a chosen PDF cannot be cropped.
  // By name too: some phones hand over photos without a type.
  // A joined page is not one photo, so it has nothing to crop.
  const canCrop =
    !join &&
    files[0].type !== 'application/pdf' &&
    !/\.pdf$/i.test(files[0].name);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label="Preview"
      onClose={onClose}
      // Escape leaves the crop screen first.
      onCancel={(event) => {
        if (cropping === null) return;
        event.preventDefault();
        setCropping(null);
      }}
    >
      {cropping !== null ? (
        <CropEditor
          // Start again if the photo changes underneath.
          key={idFor(files[cropping])}
          file={files[cropping]}
          onCancel={() => setCropping(null)}
          onDone={(cropped) => {
            if (cropped !== files[cropping]) {
              invalidate();
              onCrop(cropping, cropped);
            }
            setCropping(null);
          }}
        />
      ) : (
        <>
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
              <Fragment key={page}>
                <Picture
                  blob={blob}
                  label={
                    preview.pages.length > 1
                      ? `Page ${page + 1}`
                      : 'Prepared result'
                  }
                  current={!separate && page === start}
                  zoomed={zoomed}
                  onZoom={() => setZoomed(!zoomed)}
                />
                {canCrop && !onePhoto && (
                  <button
                    type="button"
                    className={`button button-secondary button-auto ${styles.pageCrop}`}
                    data-crop
                    onClick={() => setCropping(page)}
                  >
                    Crop page {page + 1}
                  </button>
                )}
              </Fragment>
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
                {separate ? 'Size limit for each photo' : 'Size limit'}: {draft}{' '}
                KB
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
            <div className={styles.pager}>
              {canCrop && onePhoto && (
                <button
                  type="button"
                  className="button button-secondary button-auto"
                  data-crop
                  onClick={() => setCropping(separate ? index : 0)}
                >
                  Crop
                </button>
              )}
              <button
                type="button"
                className="button button-secondary button-auto"
                aria-pressed={zoomed}
                onClick={() => setZoomed(!zoomed)}
              >
                {zoomed ? 'Fit to screen' : 'Zoom in'}
              </button>
            </div>
          </footer>
        </>
      )}
    </dialog>
  );
}
