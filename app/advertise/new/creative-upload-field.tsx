import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ACCEPTED_IMAGE_ACCEPT,
  type AdSizeConfig,
  type AdUploadSummary,
} from '@/lib/advertise/ad-sizes';
import styles from './ad-editor.module.css';

interface CreativeUploadFieldProps {
  size: AdSizeConfig;
  upload: AdUploadSummary | null;
  error: string;
  imagePrompt?: string;
  onSelectFile: (file: File | null) => void;
  onRemove: () => void;
}

export function CreativeUploadField({
  size,
  upload,
  error,
  imagePrompt,
  onSelectFile,
  onRemove,
}: CreativeUploadFieldProps) {
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [promptState, setPromptState] = useState<'idle' | 'copied' | 'error'>(
    'idle',
  );
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  async function handleCopyPrompt() {
    if (!imagePrompt) return;
    try {
      await navigator.clipboard.writeText(imagePrompt);
      setPromptState('copied');
    } catch {
      setPromptState('error');
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      setPromptState('idle');
    }, 2000);
  }

  const copyButton = imagePrompt ? (
    <button
      type="button"
      className="button button-secondary"
      aria-label={`Copy AI image prompt for ${size.label.toLowerCase()}`}
      onClick={() => void handleCopyPrompt()}
    >
      {promptState === 'copied'
        ? 'Prompt copied'
        : promptState === 'error'
          ? 'Copy failed'
          : 'Copy AI prompt'}
    </button>
  ) : null;

  return (
    <div className={styles.uploadSlot}>
      <div className={styles.uploadHeader}>
        <label htmlFor={inputId} className={styles.uploadTitle}>
          {size.label}
        </label>
        <span className={styles.uploadSpec}>{size.specLabel}</span>
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        name={`creative-${size.id}`}
        accept={ACCEPTED_IMAGE_ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          onSelectFile(file);
          event.currentTarget.value = '';
        }}
      />

      {upload ? (
        <div className={styles.uploadPreviewRow}>
          <img
            src={upload.url}
            alt=""
            className={styles.uploadThumb}
            width={48}
            height={48}
          />
          <span className={styles.uploadFileName}>{upload.name}</span>
          <div className={styles.uploadActions}>
            <button
              type="button"
              className="button button-secondary"
              aria-label={`Replace ${size.label.toLowerCase()} image`}
              aria-describedby={error ? errorId : undefined}
              onClick={() => inputRef.current?.click()}
            >
              Replace
            </button>
            <button
              type="button"
              className="button button-secondary"
              aria-label={`Remove ${size.label.toLowerCase()} image`}
              onClick={onRemove}
            >
              Remove
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.uploadActions}>
            <button
              type="button"
              className="button button-secondary"
              aria-label={`Add image for ${size.label.toLowerCase()}`}
              aria-describedby={error ? errorId : undefined}
              onClick={() => inputRef.current?.click()}
            >
              Add image
            </button>
            {copyButton}
          </div>
          {imagePrompt && (
            <p className={styles.previewHint}>
              No image? Copy the AI prompt for this exact size, create it in
              ChatGPT or Gemini, then upload it here.
            </p>
          )}
        </>
      )}

      {error && (
        <p id={errorId} role="alert" className={styles.fieldError}>
          {error}
        </p>
      )}
    </div>
  );
}
