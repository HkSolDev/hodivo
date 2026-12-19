'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { CreateAdButton } from '../create-ad-button';
import {
  AD_SIZES,
  BUSINESS_NAME_MAX_LENGTH,
  DESCRIPTION_MAX_LENGTH,
  HEADLINE_MAX_LENGTH,
  extractHostname,
  getAdSizeById,
  resolvePreviewArtwork,
  validateBusinessName,
  validateDescription,
  validateDestinationUrl,
  validateHeadline,
  validateImageFile,
  type AdFormat,
  type AdSizeId,
  type AdUploadSummary,
} from './ad-sizes';
import { AdPreviewCard } from './ad-preview-card';
import { CreativeUploadField } from './creative-upload-field';
import styles from './ad-editor.module.css';

interface AdEditorWorkspaceProps {
  initialFormat?: AdFormat;
}

const INITIAL_SELECTED_SIZES: Record<AdSizeId, boolean> = {
  tall: true,
  compact: false,
  wide: false,
};

const INITIAL_UPLOADS: Record<AdSizeId, AdUploadSummary | null> = {
  tall: null,
  compact: null,
  wide: null,
};

const INITIAL_UPLOAD_ERRORS: Record<AdSizeId, string> = {
  tall: '',
  compact: '',
  wide: '',
};

export function AdEditorWorkspace({
  initialFormat = 'image',
}: AdEditorWorkspaceProps) {
  const baseId = useId();
  const [format, setFormat] = useState<AdFormat>(initialFormat);
  const [headline, setHeadline] = useState('');
  const [destinationUrl, setDestinationUrl] = useState('');
  const [description, setDescription] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [touched, setTouched] = useState({
    headline: false,
    destinationUrl: false,
    description: false,
    businessName: false,
  });
  const [selectedSizes, setSelectedSizes] = useState<Record<AdSizeId, boolean>>(
    INITIAL_SELECTED_SIZES,
  );
  const [activePreviewSize, setActivePreviewSize] = useState<AdSizeId>('tall');
  const [uploads, setUploads] =
    useState<Record<AdSizeId, AdUploadSummary | null>>(INITIAL_UPLOADS);
  const [uploadErrors, setUploadErrors] = useState<Record<AdSizeId, string>>(
    INITIAL_UPLOAD_ERRORS,
  );

  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;

  useEffect(() => {
    return () => {
      for (const upload of Object.values(uploadsRef.current)) {
        if (upload) {
          URL.revokeObjectURL(upload.url);
        }
      }
    };
  }, []);

  function handleSelectFile(sizeId: AdSizeId, file: File | null) {
    if (!file) return;
    const error = validateImageFile(file);
    if (error) {
      setUploadErrors((prev) => ({ ...prev, [sizeId]: error }));
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    setUploadErrors((prev) => ({ ...prev, [sizeId]: '' }));
    setUploads((prev) => {
      const previous = prev[sizeId];
      if (previous) {
        URL.revokeObjectURL(previous.url);
      }
      return {
        ...prev,
        [sizeId]: { url: nextUrl, name: file.name },
      };
    });
  }

  function handleRemoveFile(sizeId: AdSizeId) {
    setUploadErrors((prev) => ({ ...prev, [sizeId]: '' }));
    setUploads((prev) => {
      const previous = prev[sizeId];
      if (previous) {
        URL.revokeObjectURL(previous.url);
      }
      return {
        ...prev,
        [sizeId]: null,
      };
    });
  }

  function handleTabKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) {
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % AD_SIZES.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + AD_SIZES.length) % AD_SIZES.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = AD_SIZES.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    const nextSize = AD_SIZES[nextIndex];
    setActivePreviewSize(nextSize.id);
    const nextButton = document.getElementById(`${baseId}-tab-${nextSize.id}`);
    nextButton?.focus();
  }

  const headlineError = touched.headline ? validateHeadline(headline) : '';
  const destinationError = touched.destinationUrl
    ? validateDestinationUrl(destinationUrl)
    : '';
  const descriptionError = touched.description
    ? validateDescription(description)
    : '';
  const businessError = touched.businessName
    ? validateBusinessName(businessName)
    : '';

  const destinationHostname = extractHostname(destinationUrl);
  const activeSizeConfig = getAdSizeById(activePreviewSize);
  const resolvedArtwork =
    format === 'image'
      ? resolvePreviewArtwork(activePreviewSize, uploads)
      : null;

  return (
    <div className={styles.editorLayout}>
      <div className={styles.editorFormColumn}>
        <section
          className={styles.sectionCard}
          aria-labelledby={`${baseId}-details-heading`}
        >
          <h2 id={`${baseId}-details-heading`} className={styles.sectionTitle}>
            Ad details
          </h2>

          <fieldset className={styles.formatFieldset}>
            <legend className={styles.formatLegend}>Ad format</legend>
            <div className={styles.formatOptions}>
              <label className={styles.formatOption}>
                <input
                  type="radio"
                  name="adFormat"
                  value="image"
                  checked={format === 'image'}
                  onChange={() => setFormat('image')}
                />
                <span>Image ad</span>
              </label>
              <label className={styles.formatOption}>
                <input
                  type="radio"
                  name="adFormat"
                  value="text"
                  checked={format === 'text'}
                  onChange={() => setFormat('text')}
                />
                <span>Text ad</span>
              </label>
            </div>
          </fieldset>

          <div className={styles.fieldPair}>
            <div className={styles.fieldGroup}>
              <div className={styles.labelRow}>
                <label htmlFor={`${baseId}-headline`} className={styles.label}>
                  Headline
                </label>
                <span className={styles.counter}>
                  {headline.length}/{HEADLINE_MAX_LENGTH}
                </span>
              </div>
              <input
                id={`${baseId}-headline`}
                type="text"
                name="headline"
                maxLength={HEADLINE_MAX_LENGTH}
                required
                placeholder="SSC CGL 2026 mock test series"
                value={headline}
                aria-invalid={headlineError ? 'true' : undefined}
                aria-describedby={
                  headlineError ? `${baseId}-headline-error` : undefined
                }
                onChange={(event) => setHeadline(event.target.value)}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, headline: true }))
                }
              />
              {headlineError && (
                <p
                  id={`${baseId}-headline-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {headlineError}
                </p>
              )}
            </div>

            <div className={styles.fieldGroup}>
              <div className={styles.labelRow}>
                <label htmlFor={`${baseId}-business`} className={styles.label}>
                  Business name{' '}
                  <span className={styles.optionalTag}>Optional</span>
                </label>
                <span className={styles.counter}>
                  {businessName.length}/{BUSINESS_NAME_MAX_LENGTH}
                </span>
              </div>
              <input
                id={`${baseId}-business`}
                type="text"
                name="businessName"
                autoComplete="organization"
                maxLength={BUSINESS_NAME_MAX_LENGTH}
                placeholder="Example Academy"
                value={businessName}
                aria-invalid={businessError ? 'true' : undefined}
                aria-describedby={
                  businessError ? `${baseId}-business-error` : undefined
                }
                onChange={(event) => setBusinessName(event.target.value)}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, businessName: true }))
                }
              />
              {businessError && (
                <p
                  id={`${baseId}-business-error`}
                  role="alert"
                  className={styles.fieldError}
                >
                  {businessError}
                </p>
              )}
            </div>
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor={`${baseId}-destination`} className={styles.label}>
              Destination link
            </label>
            <input
              id={`${baseId}-destination`}
              type="url"
              name="destination"
              required
              placeholder="https://example.com"
              pattern="https://.+"
              value={destinationUrl}
              aria-invalid={destinationError ? 'true' : undefined}
              aria-describedby={
                destinationError
                  ? `${baseId}-destination-help ${baseId}-destination-error`
                  : `${baseId}-destination-help`
              }
              onChange={(event) => setDestinationUrl(event.target.value)}
              onBlur={() =>
                setTouched((prev) => ({ ...prev, destinationUrl: true }))
              }
            />
            <p id={`${baseId}-destination-help`} className={styles.fieldHelp}>
              Use the HTTPS page people visit from your ad.
            </p>
            {destinationError && (
              <p
                id={`${baseId}-destination-error`}
                role="alert"
                className={styles.fieldError}
              >
                {destinationError}
              </p>
            )}
          </div>

          <div className={styles.fieldGroup}>
            <div className={styles.labelRow}>
              <label htmlFor={`${baseId}-description`} className={styles.label}>
                Description <span className={styles.optionalTag}>Optional</span>
              </label>
              <span className={styles.counter}>
                {description.length}/{DESCRIPTION_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id={`${baseId}-description`}
              name="description"
              rows={3}
              maxLength={DESCRIPTION_MAX_LENGTH}
              className={styles.textarea}
              placeholder="Short summary of what candidates get."
              value={description}
              aria-invalid={descriptionError ? 'true' : undefined}
              aria-describedby={
                descriptionError ? `${baseId}-description-error` : undefined
              }
              onChange={(event) => setDescription(event.target.value)}
              onBlur={() =>
                setTouched((prev) => ({ ...prev, description: true }))
              }
            />
            {descriptionError && (
              <p
                id={`${baseId}-description-error`}
                role="alert"
                className={styles.fieldError}
              >
                {descriptionError}
              </p>
            )}
          </div>
        </section>

        {format === 'image' && (
          <section
            className={styles.sectionCard}
            aria-labelledby={`${baseId}-images-heading`}
          >
            <h2 id={`${baseId}-images-heading`} className={styles.sectionTitle}>
              Ad images
            </h2>
            <p className={styles.sectionIntro}>
              Upload a PNG, JPEG, or WebP image. One image is enough to preview
              all shapes, or upload separate artwork per size.
            </p>
            <div className={styles.uploadList}>
              {AD_SIZES.map((size) => (
                <CreativeUploadField
                  key={size.id}
                  size={size}
                  upload={uploads[size.id]}
                  error={uploadErrors[size.id]}
                  onSelectFile={(file) => handleSelectFile(size.id, file)}
                  onRemove={() => handleRemoveFile(size.id)}
                />
              ))}
            </div>
          </section>
        )}
      </div>

      <div className={styles.previewControls}>
        <section
          className={styles.sectionCard}
          aria-labelledby={`${baseId}-sizes-heading`}
        >
          <h2 id={`${baseId}-sizes-heading`} className={styles.sectionTitle}>
            Ad sizes
          </h2>
          <p className={styles.sectionIntro}>
            Choose the card sizes you want to include.
          </p>
          <div className={styles.sizeTiles}>
            {AD_SIZES.map((size) => (
              <label key={size.id} className={styles.sizeTile}>
                <input
                  type="checkbox"
                  name={`size-${size.id}`}
                  checked={selectedSizes[size.id]}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelectedSizes((prev) => ({
                      ...prev,
                      [size.id]: checked,
                    }));
                  }}
                />
                <span className={styles.sizeTileBody}>
                  <span className={styles.sizeTileTitle}>{size.label}</span>
                  <span className={styles.sizeTileMeta}>{size.specLabel}</span>
                  <span className={styles.sizeTileNote}>
                    {size.placementNote}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <aside
          className={`${styles.sectionCard} ${styles.previewColumn}`}
          aria-labelledby={`${baseId}-preview-heading`}
        >
          <div className={styles.previewHeader}>
            <h2
              id={`${baseId}-preview-heading`}
              className={styles.sectionTitle}
            >
              Ad preview
            </h2>
            <span className={styles.previewHint}>Preview only</span>
          </div>

          <div
            role="tablist"
            aria-label="Preview ad size"
            className={styles.previewTabs}
          >
            {AD_SIZES.map((size, index) => {
              const isActive = activePreviewSize === size.id;
              return (
                <button
                  key={size.id}
                  id={`${baseId}-tab-${size.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`${baseId}-panel-${size.id}`}
                  tabIndex={isActive ? 0 : -1}
                  className={`${styles.previewTab} ${
                    isActive ? styles.previewTabActive : ''
                  }`.trim()}
                  onClick={() => setActivePreviewSize(size.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  <span className={styles.tabLabelFull}>{size.label}</span>
                  <span className={styles.tabLabelShort}>
                    {size.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            id={`${baseId}-panel-${activePreviewSize}`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${activePreviewSize}`}
            className={styles.previewPanel}
          >
            <AdPreviewCard
              size={activeSizeConfig}
              format={format}
              headline={headline}
              description={description}
              businessName={businessName}
              destinationHostname={destinationHostname}
              artwork={resolvedArtwork}
              isSelected={selectedSizes[activePreviewSize]}
              onUseSize={() =>
                setSelectedSizes((prev) => ({
                  ...prev,
                  [activePreviewSize]: true,
                }))
              }
            />
          </div>

          <p className={styles.previewFootnote}>
            Preview only. Your text and images stay in this browser tab.
          </p>
        </aside>
      </div>
    </div>
  );
}

export function AdEditor() {
  const { accountName, sessionChecked } = useWorkspace();

  if (!sessionChecked) return <p role="status">Checking your sign-in…</p>;
  if (accountName === null) return <CreateAdButton inEditor />;

  return <AdEditorWorkspace />;
}
