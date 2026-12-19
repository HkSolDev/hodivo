import React, { useId, useRef } from 'react';
import {
  ACCEPTED_IMAGE_ACCEPT,
  type AdSizeConfig,
  type AdUploadSummary,
} from './ad-sizes';
import styles from './ad-editor.module.css';

interface CreativeUploadFieldProps {
  size: AdSizeConfig;
  upload: AdUploadSummary | null;
  error: string;
  onSelectFile: (file: File | null) => void;
  onRemove: () => void;
}

export function CreativeUploadField({
  size,
  upload,
  error,
  onSelectFile,
  onRemove,
}: CreativeUploadFieldProps) {
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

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
        aria-describedby={error ? errorId : undefined}
        className={upload ? styles.visuallyHiddenInput : styles.fileInput}
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          onSelectFile(file);
          if (!file) {
            event.target.value = '';
          }
        }}
      />

      {upload && (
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
              onClick={() => inputRef.current?.click()}
            >
              Replace
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                if (inputRef.current) {
                  inputRef.current.value = '';
                }
                onRemove();
              }}
            >
              Remove
            </button>
          </div>
        </div>
      )}

      {error && (
        <p id={errorId} role="alert" className={styles.fieldError}>
          {error}
        </p>
      )}
    </div>
  );
}
