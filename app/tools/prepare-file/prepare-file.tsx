'use client';

import Image from 'next/image';
import { useRef, useState, type FormEvent, useEffect } from 'react';
import { PublicResourceLink } from '@/components/auth/public-resource-link';
import {
  EXAM_GROUPS,
  formatTemplateSpec,
  type ExamId,
  type ExamTemplate,
} from '@/lib/prepare-file/exam-templates';
import {
  formatBytes,
  isPdf,
  validateFiles,
} from '@/lib/prepare-file/file-types';
import type { Format } from '@/lib/prepare-file/prepare';
import type { Requirements } from '@/lib/prepare-file/requirements';
import { addFiles } from '@/lib/prepare-file/add-files';
import type { JoinLayout } from '@/lib/prepare-file/join-layout';
import { limitsFor } from '@/lib/prepare-file/limits';
import { downloadName } from '@/lib/prepare-file/names';
import { BatchResults } from './batch/batch-results';
import { HelpTip } from '@/components/ui/help-tip';
import { JoinOptions } from './join/join-options';
import { PreviewDialog } from './preview/preview-dialog';
import { AutoCropPhotos } from './image-order/auto-crop-photos';
import { prefetchWhenIdle } from '@/lib/prepare-file/ml-model';
import { ImageOrder } from './image-order/image-order';
import { useFilePreparation } from './use-file-preparation';
import { AdPlacementPreview } from '@/components/jobs/ad-placement-preview';
import styles from './prepare-file.module.css';

export function PrepareFile() {
  const picker = useRef<HTMLInputElement>(null);
  // One file input serves both "add" and "start over".
  const adding = useRef(false);
  const [files, setFiles] = useState<File[]>([]);
  const [format, setFormat] = useState<Format>('jpg');
  // null until the user picks: the starting limit then follows the files.
  const [chosenLimit, setLimit] = useState<string | null>(null);
  const [requirements, setRequirements] = useState<Requirements | null>(null);
  const [reqWidth, setReqWidth] = useState('');
  const [reqHeight, setReqHeight] = useState('');
  const [reqMinimum, setReqMinimum] = useState('');
  const [selectedExam, setSelectedExam] = useState<ExamId | 'custom'>('custom');
  const [activeTemplate, setActiveTemplate] = useState<string | null>(null);
  const [requirementsOpen, setRequirementsOpen] = useState(true);
  const [intakeError, setIntakeError] = useState('');
  const pdfSource = files.length > 0 && isPdf(files[0]);
  // Several photos kept as separate JPGs, not one PDF.
  // Set while the photos are being joined into one picture.
  const [join, setJoin] = useState<JoinLayout | 'auto' | null>(null);
  const joining = files.length > 1 && format === 'jpg' ? join : null;
  const separate = files.length > 1 && format === 'jpg' && !joining;
  const [allowResize, setAllowResize] = useState(false);
  const { presets, suggested } = limitsFor(files.length, pdfSource, separate);
  const limit = chosenLimit ?? String(suggested);
  const maximumKB = Number(limit);
  const { output, error, busy, validLimit, invalidate } = useFilePreparation(
    files,
    format,
    maximumKB,
    requirements,
    allowResize,
    separate,
    joining,
  );
  // Downloads wait while photos are still being auto-cropped.
  const [cropping, setCropping] = useState(false);
  const [missed, setMissed] = useState<File[]>([]);
  // Fetched ahead, so it is ready for the first photos.
  useEffect(prefetchWhenIdle, []);
  // Which photo or page is open full screen.
  const [previewAt, setPreviewAt] = useState<number | null>(null);
  const items = output?.items;
  const overCount = items?.filter((item) => item.overLimit).length ?? 0;
  const pdfOnly = pdfSource || files.length > 1;
  const activeGroup = EXAM_GROUPS.find((group) => group.id === selectedExam);
  const currentTemplate =
    activeGroup?.templates.find((tpl) => tpl.id === activeTemplate) ?? null;
  const aboveLimit = items
    ? overCount > 0
    : Boolean(output && output.blob.size > maximumKB * 1000);
  const belowMinimum = Boolean(
    output?.minimumBytes && output.blob.size < output.minimumBytes,
  );
  const canDownload =
    output &&
    !cropping &&
    !belowMinimum &&
    (!aboveLimit || (format === 'jpg' && (separate || !requirements)));
  const layout = joining === 'auto' ? output?.layout : (joining ?? undefined);
  const suggestedKB = output && Math.ceil(output.blob.size / 1000);
  const sourceSize = files.reduce((sum, file) => sum + file.size, 0);
  const filename = files.length > 1 ? `${files.length} images` : files[0]?.name;

  function selectFiles(picked: File[], add: boolean) {
    if (!picked.length) return;
    const selected = add ? addFiles(files, picked) : picked;
    const invalid = validateFiles(selected);
    setIntakeError(invalid ?? '');
    if (invalid) return;
    invalidate();
    setFiles(selected);
    // Start with one PDF; adding more keeps whatever the user chose.
    if (isPdf(selected[0]) || (selected.length > 1 && files.length <= 1)) {
      setFormat('pdf');
      if (currentTemplate?.format === 'jpg') {
        setActiveTemplate(null);
      }
    }
  }

  function changeLimit(value: string) {
    if (Number(value) !== maximumKB) invalidate();
    setActiveTemplate(null);
    setLimit(value);
  }

  function applyRequirements(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = {
      width: format === 'jpg' ? reqWidth.trim() : '',
      height: format === 'jpg' ? reqHeight.trim() : '',
      minimum: reqMinimum.trim(),
    };
    const next = Object.values(values).some(Boolean) ? values : null;
    if (!next && !requirements) return;
    invalidate();
    setActiveTemplate(null);
    setRequirements(next);
  }

  function applyExamTemplate(tpl: ExamTemplate) {
    if (tpl.format === 'jpg' && pdfOnly) return;
    const nextValues = {
      width: tpl.width ? String(tpl.width) : '',
      height: tpl.height ? String(tpl.height) : '',
      minimum: tpl.minKB ? String(tpl.minKB) : '',
    };
    const next = Object.values(nextValues).some(Boolean) ? nextValues : null;
    invalidate();
    setFormat(tpl.format);
    setJoin(null);
    setLimit(String(tpl.maxKB));
    setReqWidth(nextValues.width);
    setReqHeight(nextValues.height);
    setReqMinimum(nextValues.minimum);
    setActiveTemplate(tpl.id);
    setRequirements(next);
  }

  function selectExamGroup(examId: ExamId | 'custom') {
    setSelectedExam(examId);
    if (examId === 'custom') {
      setActiveTemplate(null);
      setRequirementsOpen(true);
      return;
    }
    setRequirementsOpen(false);
    const group = EXAM_GROUPS.find((item) => item.id === examId);
    const firstCompatible = group?.templates.find(
      (tpl) => !(tpl.format === 'jpg' && pdfOnly),
    );
    if (firstCompatible) applyExamTemplate(firstCompatible);
  }

  function clearRequirements() {
    if (!requirements && !reqWidth && !reqHeight && !reqMinimum) return;
    invalidate();
    setReqWidth('');
    setReqHeight('');
    setReqMinimum('');
    setActiveTemplate(null);
    setRequirements(null);
  }

  const openPicker = (add: boolean) => {
    adding.current = add;
    picker.current?.click();
  };
  const choose = () => openPicker(false);
  const status = busy
    ? 'Preparing…'
    : output
      ? aboveLimit
        ? 'Exceeds limit'
        : belowMinimum
          ? 'Below minimum'
          : 'Fits limit'
      : '—';

  return (
    <div className={styles.workspace}>
      <div className={styles.stack}>
        <section
          className={styles.card}
          aria-labelledby="prepare-source"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            selectFiles(Array.from(event.dataTransfer.files), true);
          }}
        >
          <h2 id="prepare-source">Source document</h2>
          <input
            ref={picker}
            type="file"
            aria-label="Source files"
            hidden
            multiple
            accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
            onChange={(event) => {
              selectFiles(
                Array.from(event.currentTarget.files ?? []),
                adding.current,
              );
              event.currentTarget.value = '';
            }}
          />
          {filename ? (
            <div className={styles.source}>
              <div>
                <strong title={filename}>{filename}</strong>
                <small>
                  {formatBytes(sourceSize)}
                  {output && ` · ${output.sourceDetails}`}
                </small>
              </div>
              <div className={styles.sourceActions}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={choose}
                >
                  Change
                </button>
                {!pdfSource && (
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => openPicker(true)}
                  >
                    Add photos
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className={styles.dropzone}>
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3M12 16V4m-5 5 5-5 5 5"
                />
              </svg>
              <button
                type="button"
                className="button button-primary"
                onClick={choose}
              >
                Choose a file
              </button>
              <small>
                Drop files here or choose a JPG, PNG, WebP, HEIC, HEIF or PDF.
                Up to 50 MB total.
              </small>
            </div>
          )}
          {!pdfSource && files.length > 0 && (
            <ImageOrder
              files={files}
              missed={missed}
              onOpen={setPreviewAt}
              onChange={(next) => {
                invalidate();
                setFiles(next);
              }}
            />
          )}
          {!pdfSource && files.length > 0 && (
            <AutoCropPhotos
              files={files}
              onBusy={setCropping}
              onMissed={setMissed}
              onChange={(next) => {
                invalidate();
                setFiles(next);
              }}
            />
          )}
          {intakeError && (
            <p className={styles.warning} role="alert">
              {intakeError}
            </p>
          )}
        </section>

        <section className={styles.card} aria-labelledby="prepare-format">
          <h2 id="prepare-format">Format &amp; limit</h2>
          <div className={styles.stack}>
            <div>
              <small>Exam preset (auto-fills size &amp; dimensions)</small>
              <div
                className={styles.presets}
                role="group"
                aria-label="Exam presets"
              >
                <button
                  type="button"
                  aria-pressed={selectedExam === 'custom'}
                  className={`button ${selectedExam === 'custom' ? 'button-primary' : 'button-secondary'}`}
                  onClick={() => selectExamGroup('custom')}
                >
                  Custom
                </button>
                {EXAM_GROUPS.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    aria-pressed={selectedExam === group.id}
                    className={`button ${selectedExam === group.id ? 'button-primary' : 'button-secondary'}`}
                    onClick={() => selectExamGroup(group.id)}
                  >
                    {group.label}
                  </button>
                ))}
              </div>
            </div>

            {activeGroup ? (
              <div className={styles.templateBox}>
                <small>Document for {activeGroup.label}</small>
                <div
                  className={styles.presets}
                  role="group"
                  aria-label={`${activeGroup.label} documents`}
                >
                  {activeGroup.templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={tpl.format === 'jpg' && pdfOnly}
                      aria-pressed={activeTemplate === tpl.id}
                      className={`button ${activeTemplate === tpl.id ? 'button-primary' : 'button-secondary'}`}
                      onClick={() => applyExamTemplate(tpl)}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
                {currentTemplate && (
                  <p className={styles.templateSummary}>
                    <strong>
                      {activeGroup.label} {currentTemplate.label}
                    </strong>
                    {' · '}
                    {formatTemplateSpec(currentTemplate)}
                    {currentTemplate.note && ` · ${currentTemplate.note}`}
                  </p>
                )}
              </div>
            ) : (
              <div>
                <small>Common upload limits</small>
                <div className={styles.presets}>
                  {presets.map(([kb, label]) => (
                    <button
                      key={kb}
                      type="button"
                      aria-pressed={maximumKB === kb}
                      className={`button ${maximumKB === kb ? 'button-primary' : 'button-secondary'}`}
                      onClick={() => changeLimit(String(kb))}
                    >
                      {kb} KB{label && ` ${label}`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {files.length > 1 && !pdfSource && (
              <HelpTip
                about="what you get"
                title={<span className={styles.label}>What do you want?</span>}
              >
                <p>
                  <b>Smaller photos:</b> each photo stays separate, only the
                  file gets smaller.
                </p>
                <p>
                  <b>One PDF:</b> all photos in one file, one photo on each
                  page.
                </p>
                <p>
                  <b>Join photos:</b> all photos on one picture, like the front
                  and back of a card.
                </p>
              </HelpTip>
            )}

            <div
              className={styles.formats}
              role="group"
              aria-label="Export format"
            >
              {(['jpg', 'pdf'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={format === option && !joining}
                  disabled={option === 'jpg' && pdfSource}
                  className={`button ${format === option && !joining ? 'button-primary' : 'button-secondary'}`}
                  onClick={() => {
                    if (option === format && !joining) return;
                    setJoin(null);
                    invalidate();
                    // Exam rules describe one file, so they end here.
                    if (files.length > 1) clearRequirements();
                    setActiveTemplate(null);
                    setFormat(option);
                  }}
                >
                  {files.length > 1 && !pdfSource
                    ? option === 'jpg'
                      ? 'Smaller photos'
                      : 'One PDF'
                    : `Export as ${option.toUpperCase()}`}
                </button>
              ))}
              {files.length > 1 && !pdfSource && (
                <button
                  type="button"
                  aria-pressed={Boolean(joining)}
                  className={`button ${joining ? 'button-primary' : 'button-secondary'}`}
                  onClick={() => {
                    if (joining) return;
                    invalidate();
                    clearRequirements();
                    setActiveTemplate(null);
                    setFormat('jpg');
                    setJoin('auto');
                  }}
                >
                  Join photos
                </button>
              )}
            </div>

            {joining && (
              <JoinOptions
                count={files.length}
                picked={layout}
                cardLike={output?.cardLike}
                onPick={(next) => {
                  if (next === layout) return;
                  invalidate();
                  setJoin(next);
                }}
                onSwap={() => {
                  invalidate();
                  setFiles([...files].reverse());
                }}
              />
            )}

            <div>
              <HelpTip
                about="file size"
                title={
                  <label htmlFor="prepare-limit" className={styles.label}>
                    Maximum file size{separate && ' for each photo'}
                  </label>
                }
              >
                <p>
                  The website you upload to usually says this, for example “less
                  than 200 KB”. 1 MB is 1000 KB.
                </p>
              </HelpTip>
              <div className={styles.field}>
                <input
                  type="number"
                  id="prepare-limit"
                  min="1"
                  max="50000"
                  value={limit}
                  aria-invalid={!validLimit}
                  onChange={(event) => changeLimit(event.target.value)}
                />
                <span aria-hidden="true">KB</span>
              </div>
              {!validLimit && (
                <small role="alert">
                  Enter a whole number from 1 to 50,000 KB.
                </small>
              )}
            </div>

            {separate && (
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={!allowResize}
                  onChange={(event) => {
                    invalidate();
                    setAllowResize(!event.target.checked);
                  }}
                />
                Keep original width and height
              </label>
            )}
            {files.length > 30 && (
              <p className={styles.note}>
                Large sets can be slow or run out of memory on a phone.
              </p>
            )}

            <details
              hidden={separate || Boolean(joining)}
              className={`${styles.requirements}${selectedExam === 'custom' ? ` ${styles.requirementsCustom}` : ''}`}
              open={requirementsOpen}
              onToggle={(event) =>
                setRequirementsOpen(event.currentTarget.open)
              }
            >
              <summary>
                Custom size &amp; dimensions{' '}
                <small>
                  {format === 'jpg'
                    ? 'Exact px & minimum KB'
                    : 'Minimum KB (Optional)'}
                </small>
              </summary>
              <form
                className={styles.requirementsForm}
                onSubmit={applyRequirements}
              >
                {format === 'jpg' && (
                  <p>
                    Set exact dimensions only if your form requires them. White
                    margins preserve the image’s proportions without cropping.
                  </p>
                )}
                <div className={styles.requirementFields}>
                  {format === 'jpg' && (
                    <>
                      <label className={styles.label}>
                        Width (px)
                        <span className={styles.field}>
                          <input
                            type="number"
                            name="width"
                            min={1}
                            max={4096}
                            value={reqWidth}
                            onChange={(e) => {
                              setReqWidth(e.target.value);
                              setActiveTemplate(null);
                            }}
                          />
                        </span>
                      </label>
                      <label className={styles.label}>
                        Height (px)
                        <span className={styles.field}>
                          <input
                            type="number"
                            name="height"
                            min={1}
                            max={4096}
                            value={reqHeight}
                            onChange={(e) => {
                              setReqHeight(e.target.value);
                              setActiveTemplate(null);
                            }}
                          />
                        </span>
                      </label>
                    </>
                  )}
                  <label className={styles.label}>
                    Minimum size (KB)
                    <span className={styles.field}>
                      <input
                        type="number"
                        name="minimum"
                        min={1}
                        max={50000}
                        value={reqMinimum}
                        onChange={(e) => {
                          setReqMinimum(e.target.value);
                          setActiveTemplate(null);
                        }}
                      />
                    </span>
                  </label>
                </div>
                <div className={styles.presets}>
                  <button className="button button-secondary" type="submit">
                    Apply requirements
                  </button>
                  {requirements && (
                    <button
                      className="button button-secondary"
                      type="button"
                      onClick={clearRequirements}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </form>
            </details>

            {format === 'pdf' && (
              <p className={styles.note}>
                {pdfOnly &&
                  !pdfSource &&
                  'Multiple images are exported together as a PDF. '}
                Compressing an existing PDF turns each page into an image. Small
                text can become less sharp, and selectable text and links are
                lost.
              </p>
            )}
          </div>
        </section>
      </div>

      <div
        style={{
          display: 'grid',
          gap: 'var(--space-6)',
          alignContent: 'start',
        }}
      >
        <section className={styles.card} aria-labelledby="prepare-preview">
          <div className={styles.previewHeading}>
            <h2 id="prepare-preview">Verification &amp; preview</h2>
            <span
              className={styles.status}
              data-state={
                aboveLimit || belowMinimum
                  ? 'warning'
                  : output
                    ? 'success'
                    : 'idle'
              }
              role="status"
            >
              {status}
            </span>
          </div>
          <dl className={styles.metrics}>
            <div>
              <dt>Original file</dt>
              <dd>{files.length ? formatBytes(sourceSize) : '—'}</dd>
              {output && <small>{output.sourceDetails}</small>}
            </div>
            <div>
              <dt>Prepared output</dt>
              <dd>{output ? formatBytes(output.blob.size) : '—'}</dd>
              {output && <small>{output.outputDetails}</small>}
            </div>
          </dl>
          {error && (
            <p className={styles.warning} role="alert">
              {error}
            </p>
          )}
          {items && overCount > 0 && (
            <p className={styles.warning} role="alert">
              {overCount} of {items.length} photos can’t reach {maximumKB} KB.{' '}
              {allowResize
                ? 'Try a higher limit.'
                : 'Raise the limit, or untick “Keep original width and height”.'}
            </p>
          )}
          {!items && output && (aboveLimit || belowMinimum) && (
            <div className={styles.warning}>
              <p role="alert">
                {belowMinimum
                  ? `The result is ${output.blob.size.toLocaleString()} bytes, below the requested minimum.`
                  : `Couldn’t reach ${maximumKB} KB. Smallest result found: ${formatBytes(output.blob.size)} (${output.blob.size.toLocaleString()} bytes).`}
              </p>
              {aboveLimit &&
                format === 'pdf' &&
                suggestedKB &&
                suggestedKB <= 50_000 && (
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => changeLimit(String(suggestedKB))}
                  >
                    Try a {suggestedKB} KB limit
                  </button>
                )}
            </div>
          )}
          <div className={styles.preview} aria-busy={busy}>
            {output ? (
              <Image
                src={output.previewUrl}
                unoptimized
                width={320}
                height={300}
                alt={
                  format === 'pdf' ? 'First prepared PDF page' : 'Prepared JPG'
                }
              />
            ) : (
              <p>
                {busy
                  ? 'Preparing your file…'
                  : 'Your prepared file will appear here.'}
              </p>
            )}
          </div>
          {items && (
            <BatchResults
              items={items}
              maximumKB={maximumKB}
              allowResize={allowResize}
              onOpen={setPreviewAt}
            />
          )}
          {output && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setPreviewAt(0)}
            >
              View full screen
            </button>
          )}
          {canDownload ? (
            <PublicResourceLink
              className={`button button-primary ${styles.download}`}
              href={output.url}
              download={
                items
                  ? downloadName('photos', maximumKB, 'zip')
                  : downloadName(
                      joining ? 'joined' : files[0].name,
                      maximumKB,
                      format,
                    )
              }
              preparedFile
            >
              {items
                ? 'Download all (ZIP)'
                : `Download ${format.toUpperCase()}`}{' '}
              ({formatBytes(output.blob.size)})
            </PublicResourceLink>
          ) : (
            <button
              type="button"
              className={`button button-primary ${styles.download}`}
              disabled
            >
              Download {format.toUpperCase()}
            </button>
          )}
          {files.length > 0 && (
            <button
              type="button"
              className="button button-secondary"
              onClick={choose}
            >
              Choose another file
            </button>
          )}
        </section>
        <AdPlacementPreview placement="sidebar" hasQuickFacts hodivoOnly />
        {previewAt !== null && (
          <PreviewDialog
            files={files}
            start={previewAt}
            format={format}
            separate={separate}
            join={joining}
            maximumKB={maximumKB}
            requirements={requirements}
            allowResize={allowResize}
            onDone={(next) => changeLimit(String(next))}
            onCrop={(at, cropped) => {
              invalidate();
              setFiles(files.map((file, i) => (i === at ? cropped : file)));
            }}
            onClose={() => setPreviewAt(null)}
          />
        )}
      </div>
    </div>
  );
}
