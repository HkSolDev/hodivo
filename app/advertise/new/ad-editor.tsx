'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  compressAdImage,
  persistAdDraft,
  readAdDraftResponse,
  type SavedAd,
} from '@/lib/advertise/ad-draft-client';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { CreateAdButton } from '../create-ad-button';
import {
  AD_SIZES,
  buildAdImagePrompt,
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
} from '@/lib/advertise/ad-sizes';
import { AdPreviewCard } from './ad-preview-card';
import { CampaignSetup } from './campaign-setup';
import { CreativeUploadField } from './creative-upload-field';
import styles from './ad-editor.module.css';

interface AdEditorWorkspaceProps {
  draftId?: string;
  initialDraft?: SavedAd;
  initialFormat?: AdFormat;
  prefillEmail?: string;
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
  draftId,
  initialDraft,
  initialFormat = 'image',
  prefillEmail,
}: AdEditorWorkspaceProps) {
  const baseId = useId();
  const [format, setFormat] = useState<AdFormat>(
    initialDraft?.format ?? initialFormat,
  );
  const [headline, setHeadline] = useState(initialDraft?.headline ?? '');
  const [destinationUrl, setDestinationUrl] = useState(
    initialDraft?.destinationUrl ?? '',
  );
  const [description, setDescription] = useState(
    initialDraft?.description ?? '',
  );
  const [businessName, setBusinessName] = useState(
    initialDraft?.businessName ?? '',
  );
  const [touched, setTouched] = useState({
    headline: false,
    destinationUrl: false,
    description: false,
    businessName: false,
  });
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [selectedSizes, setSelectedSizes] = useState<Record<AdSizeId, boolean>>(
    initialDraft
      ? {
          tall: initialDraft.sizes.includes('tall'),
          compact: initialDraft.sizes.includes('compact'),
          wide: initialDraft.sizes.includes('wide'),
        }
      : INITIAL_SELECTED_SIZES,
  );
  const [activePreviewSize, setActivePreviewSize] = useState<AdSizeId>(
    initialDraft?.sizes[0] ?? 'tall',
  );
  const [uploads, setUploads] = useState<
    Record<AdSizeId, AdUploadSummary | null>
  >(() => {
    const savedUploads = { ...INITIAL_UPLOADS };
    for (const { id } of AD_SIZES) {
      const url = initialDraft?.artwork[id];
      if (url) savedUploads[id] = { url, name: 'Saved artwork' };
    }
    return savedUploads;
  });
  const saveId = useRef(draftId);
  const [saving, setSaving] = useState<'draft' | 'continue' | null>(null);
  const [showCampaignSetup, setShowCampaignSetup] = useState(false);
  const [campaignAmount, setCampaignAmount] = useState('1.00');
  const [saveNotice, setSaveNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const [uploadErrors, setUploadErrors] = useState<Record<AdSizeId, string>>(
    INITIAL_UPLOAD_ERRORS,
  );

  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;
  const jobIdRef = useRef<Record<AdSizeId, number>>({
    tall: 0,
    compact: 0,
    wide: 0,
  });
  const abortRef = useRef<Record<AdSizeId, AbortController | null>>({
    tall: null,
    compact: null,
    wide: null,
  });
  const pendingCompressionRef = useRef<
    Record<AdSizeId, Promise<string | null> | null>
  >({
    tall: null,
    compact: null,
    wide: null,
  });
  const isMountedRef = useRef(true);

  function revokeBlobUrl(url: string | undefined) {
    if (url?.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
  }

  useEffect(() => {
    isMountedRef.current = true;
    const abortControllers = abortRef.current;
    return () => {
      isMountedRef.current = false;
      for (const { id } of AD_SIZES) {
        abortControllers[id]?.abort();
        abortControllers[id] = null;
      }
      for (const upload of Object.values(uploadsRef.current)) {
        revokeBlobUrl(upload?.url);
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

    const jobId = ++jobIdRef.current[sizeId];
    abortRef.current[sizeId]?.abort();
    const controller = new AbortController();
    abortRef.current[sizeId] = controller;

    const previewUrl = URL.createObjectURL(file);
    setUploadErrors((prev) => ({ ...prev, [sizeId]: '' }));
    setUploads((prev) => {
      revokeBlobUrl(prev[sizeId]?.url);
      return {
        ...prev,
        [sizeId]: { url: previewUrl, name: file.name },
      };
    });

    const compression = (async (): Promise<string | null> => {
      try {
        const dataUrl = await compressAdImage(file, controller.signal);
        if (!isMountedRef.current || jobIdRef.current[sizeId] !== jobId) {
          return null;
        }
        setUploads((prev) => {
          if (prev[sizeId]?.url === previewUrl) {
            revokeBlobUrl(previewUrl);
          }
          return {
            ...prev,
            [sizeId]: { url: dataUrl, name: file.name },
          };
        });
        return dataUrl;
      } catch (err) {
        if (
          isMountedRef.current &&
          jobIdRef.current[sizeId] === jobId &&
          !controller.signal.aborted
        ) {
          const message =
            err instanceof Error
              ? err.message
              : 'Could not prepare the selected image.';
          setUploads((prev) => {
            if (prev[sizeId]?.url === previewUrl) {
              revokeBlobUrl(previewUrl);
            }
            return {
              ...prev,
              [sizeId]: null,
            };
          });
          setUploadErrors((prev) => ({ ...prev, [sizeId]: message }));
        }
        return null;
      } finally {
        if (jobIdRef.current[sizeId] === jobId) {
          pendingCompressionRef.current[sizeId] = null;
          abortRef.current[sizeId] = null;
        }
      }
    })();

    pendingCompressionRef.current[sizeId] = compression;
  }

  function handleRemoveFile(sizeId: AdSizeId) {
    jobIdRef.current[sizeId] += 1;
    abortRef.current[sizeId]?.abort();
    abortRef.current[sizeId] = null;
    pendingCompressionRef.current[sizeId] = null;
    setUploadErrors((prev) => ({ ...prev, [sizeId]: '' }));
    setUploads((prev) => {
      revokeBlobUrl(prev[sizeId]?.url);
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

  // Smoothly scrolls to and focuses the first invalid control or section.
  function focusInvalidTarget(elementId: string) {
    const el = document.getElementById(elementId);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus();
  }

  // Validates form fields in visual order and persists the draft when valid.
  async function saveDraft(continueToSetup: boolean) {
    const sizes = AD_SIZES.filter(({ id }) => selectedSizes[id]).map(
      ({ id }) => id,
    );
    const hasUpload = Object.values(uploads).some(Boolean);
    const firstInvalidId = validateHeadline(headline)
      ? `${baseId}-headline`
      : validateBusinessName(businessName)
        ? `${baseId}-business`
        : validateDestinationUrl(destinationUrl)
          ? `${baseId}-destination`
          : validateDescription(description)
            ? `${baseId}-description`
            : format === 'image' && !hasUpload
              ? `${baseId}-images-section`
              : !sizes.length
                ? `${baseId}-sizes-section`
                : '';

    if (firstInvalidId) {
      setSubmitAttempted(true);
      setTouched({
        headline: true,
        destinationUrl: true,
        description: true,
        businessName: true,
      });
      setSaveNotice('');
      setSaveError('');
      focusInvalidTarget(firstInvalidId);
      return;
    }

    setSaving(continueToSetup ? 'continue' : 'draft');
    setSaveError('');
    setSaveNotice('');
    try {
      const resolvedUploads: Record<AdSizeId, AdUploadSummary | null> = {
        ...uploads,
      };
      if (format === 'image') {
        const snapshotJobIds: Record<AdSizeId, number> = {
          ...jobIdRef.current,
        };
        for (const { id } of AD_SIZES) {
          const currentUpload = resolvedUploads[id];
          if (!currentUpload) continue;
          const pending = pendingCompressionRef.current[id];
          if (pending) {
            const dataUrl = await pending;
            if (
              !isMountedRef.current ||
              jobIdRef.current[id] !== snapshotJobIds[id]
            ) {
              return;
            }
            if (!dataUrl) {
              setSaveError('Fix the image error before saving.');
              focusInvalidTarget(`${baseId}-images-section`);
              return;
            }
            resolvedUploads[id] = {
              url: dataUrl,
              name: currentUpload.name,
            };
          }
        }
      }

      saveId.current ??= crypto.randomUUID();
      await persistAdDraft(
        saveId.current,
        {
          format,
          headline,
          destinationUrl,
          description,
          businessName,
          sizes,
        },
        resolvedUploads,
      );
      if (!isMountedRef.current) return;
      window.history.replaceState(
        null,
        '',
        `/advertise/new?draft=${saveId.current}`,
      );
      if (continueToSetup) setShowCampaignSetup(true);
      else setSaveNotice('Draft saved.');
    } catch (error) {
      if (isMountedRef.current) {
        setSaveError(
          error instanceof Error ? error.message : 'Could not save your ad.',
        );
      }
    } finally {
      if (isMountedRef.current) {
        setSaving(null);
      }
    }
  }

  const headlineError =
    touched.headline || submitAttempted ? validateHeadline(headline) : '';
  const destinationError =
    touched.destinationUrl || submitAttempted
      ? validateDestinationUrl(destinationUrl)
      : '';
  const descriptionError =
    touched.description || submitAttempted
      ? validateDescription(description)
      : '';
  const businessError =
    touched.businessName || submitAttempted
      ? validateBusinessName(businessName)
      : '';
  const imagesError =
    submitAttempted &&
    format === 'image' &&
    !Object.values(uploads).some(Boolean)
      ? 'Add an image for your ad.'
      : '';
  const sizesError =
    submitAttempted && !AD_SIZES.some(({ id }) => selectedSizes[id])
      ? 'Select at least one card size.'
      : '';

  const destinationHostname = extractHostname(destinationUrl);
  const activeSizeConfig = getAdSizeById(activePreviewSize);
  const resolvedArtwork =
    format === 'image'
      ? resolvePreviewArtwork(activePreviewSize, uploads)
      : null;

  if (showCampaignSetup && saveId.current) {
    return (
      <CampaignSetup
        draftId={saveId.current}
        amount={campaignAmount}
        onAmountChange={setCampaignAmount}
        onBack={() => setShowCampaignSetup(false)}
        prefillEmail={prefillEmail}
      />
    );
  }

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
            id={`${baseId}-images-section`}
            tabIndex={-1}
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
            {imagesError && (
              <p role="alert" className={styles.fieldError}>
                {imagesError}
              </p>
            )}
            <div className={styles.uploadList}>
              {AD_SIZES.map((size) => (
                <CreativeUploadField
                  key={size.id}
                  size={size}
                  upload={uploads[size.id]}
                  error={uploadErrors[size.id]}
                  imagePrompt={buildAdImagePrompt(size.id, {
                    headline,
                    description,
                    businessName,
                    destinationUrl,
                  })}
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
          id={`${baseId}-sizes-section`}
          tabIndex={-1}
          className={styles.sectionCard}
          aria-labelledby={`${baseId}-sizes-heading`}
        >
          <h2 id={`${baseId}-sizes-heading`} className={styles.sectionTitle}>
            Ad sizes
          </h2>
          <p className={styles.sectionIntro}>
            Choose the card sizes you want to include.
          </p>
          {sizesError && (
            <p role="alert" className={styles.fieldError}>
              {sizesError}
            </p>
          )}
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
            Your edits stay in this browser tab until you save.
          </p>
          <div className={styles.draftActions}>
            <button
              className={`button ${styles.continueButton}`}
              type="button"
              onClick={() => void saveDraft(true)}
              disabled={saving !== null}
            >
              {saving === 'continue' ? 'Saving…' : 'Continue'}
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void saveDraft(false)}
              disabled={saving !== null}
            >
              {saving === 'draft' ? 'Saving…' : 'Save draft for later'}
            </button>
          </div>
          {saveNotice && (
            <p role="status" className={styles.saveNotice}>
              {saveNotice}
            </p>
          )}
          {saveError && (
            <div role="alert" className={styles.saveAlert}>
              <svg
                className={styles.alertIcon}
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="8"
                  cy="8"
                  r="6.25"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <path
                  d="M8 4.75V8.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <circle cx="8" cy="11.25" r="0.85" fill="currentColor" />
              </svg>
              <span>{saveError}</span>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function SavedDraftEditor({
  draftId,
  prefillEmail,
}: {
  draftId: string;
  prefillEmail?: string;
}) {
  const [draft, setDraft] = useState<SavedAd>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void fetch(`/api/ad-drafts/${encodeURIComponent(draftId)}`, {
      signal: request.signal,
    })
      .then(readAdDraftResponse<SavedAd>)
      .then(setDraft)
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      });
    return () => request.abort();
  }, [draftId]);

  if (failed)
    return (
      <p role="alert">
        This draft is unavailable.{' '}
        <a href="/advertise/my-ads">Back to My ads</a>
      </p>
    );
  if (!draft) return <p role="status">Loading draft…</p>;
  return (
    <AdEditorWorkspace
      draftId={draftId}
      initialDraft={draft}
      prefillEmail={prefillEmail}
    />
  );
}

export function AdEditor({
  draftId,
  prefillEmail,
}: {
  draftId?: string;
  prefillEmail?: string;
}) {
  const { accountName, sessionChecked, sessionVersion } = useWorkspace();

  if (!sessionChecked) return <p role="status">Checking your sign-in…</p>;
  if (accountName === null) return <CreateAdButton inEditor />;

  return draftId ? (
    <SavedDraftEditor
      key={`${sessionVersion}:${draftId}`}
      draftId={draftId}
      prefillEmail={prefillEmail}
    />
  ) : (
    <AdEditorWorkspace key={sessionVersion} prefillEmail={prefillEmail} />
  );
}
