'use client';

import React, { useEffect, useRef, useState } from 'react';
import { SignInDialog } from '../auth/sign-in-dialog';
import { useWorkspace } from '../providers/workspace-provider';
import { preload } from 'react-dom';
import type { PdfReader } from '../../lib/prepare-file/pdf';
import { loadVendorScript, vendorRoot } from '../../lib/prepare-file/vendor';
import {
  formatFileSize,
  paperReaderPdfUrl,
  PDF_VIEWER_LOAD_OPTIONS,
  safePaperPdfUrl,
} from './papers-data';
import styles from './papers.module.css';

const pdfScript = 'pdfjs/pdf.min.js';
const pdfWorkerUrl = `${vendorRoot}/pdfjs/pdf.worker.min.js`;

export function PdfCanvasViewer({
  url: rawUrl,
  officialUrl: rawOfficialUrl,
  readerUrl,
  sizeBytes,
  label,
  inlineOnly = false,
  showDownload = true,
}: {
  url: string | null | undefined;
  officialUrl?: string | null;
  readerUrl?: string | null;
  sizeBytes?: number | null;
  label: string;
  inlineOnly?: boolean;
  showDownload?: boolean;
}) {
  const officialUrl = safePaperPdfUrl(rawOfficialUrl);
  const [failedReaderUrl, setFailedReaderUrl] = useState<string | null>(null);
  const directUrl = paperReaderPdfUrl(readerUrl, null, null);
  const legacyUrl = paperReaderPdfUrl(null, rawUrl, officialUrl);
  const url = (directUrl === failedReaderUrl ? null : directUrl) ?? legacyUrl;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<PdfReader | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scrollWidth, setScrollWidth] = useState(0);
  const [firstPagePainted, setFirstPagePainted] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    url ? 'loading' : 'idle',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (url) preload(`${vendorRoot}/${pdfScript}`, { as: 'script' });

  useEffect(() => {
    if (!url) {
      setStatus('idle');
      setNumPages(0);
      setPageNumber(1);
      return;
    }

    let cancelled = false;
    let loadingTask: { destroy?: () => Promise<void> | void } | null = null;
    setStatus('loading');
    setErrorMessage(null);
    setPageNumber(1);
    setFirstPagePainted(false);

    async function loadDocument() {
      try {
        await loadVendorScript(pdfScript);
        if (cancelled) return;
        const pdfjsLib = window.pdfjsLib;
        if (!pdfjsLib) {
          throw new Error('PDF viewer script did not initialize.');
        }
        pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        const task = pdfjsLib.getDocument({
          url: url as string,
          isEvalSupported: false,
          ...PDF_VIEWER_LOAD_OPTIONS,
        });
        loadingTask = task;
        const doc = await task.promise;
        if (cancelled) {
          void doc.destroy?.();
          return;
        }
        docRef.current = doc;
        setNumPages(doc.numPages);
        setStatus('ready');
      } catch {
        if (cancelled) return;
        if (directUrl && url === directUrl && legacyUrl && legacyUrl !== url) {
          setFailedReaderUrl(directUrl);
          return;
        }
        setStatus('error');
        setErrorMessage('Could not load this PDF preview.');
      }
    }

    void loadDocument();

    return () => {
      cancelled = true;
      void loadingTask?.destroy?.();
      void docRef.current?.destroy?.();
      docRef.current = null;
    };
  }, [url, directUrl, legacyUrl]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;

    const observer = new ResizeObserver(([entry]) => {
      setScrollWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [inlineOnly, url]);

  useEffect(() => {
    const doc = docRef.current;
    const scroll = scrollRef.current;
    const canvas = canvasRef.current;
    if (status !== 'ready' || !doc || (scroll ? !scrollWidth : !canvas)) return;

    let cancelled = false;
    const renderTasks = new Set<{ cancel: () => void }>();

    async function renderPage(target: HTMLCanvasElement, number: number) {
      if (!doc) return;
      delete target.dataset.renderedPage;
      const page = await doc.getPage(number);
      if (cancelled) return;

      const width = target.parentElement?.clientWidth;
      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = scroll
        ? scrollWidth / baseViewport.width
        : Math.min(
            1.6,
            (width ? Math.max(280, width - 32) : 760) / baseViewport.width,
          );
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: fitScale * zoom * dpr });
      target.width = Math.floor(viewport.width);
      target.height = Math.floor(viewport.height);
      if (!scroll) {
        target.style.width = `${Math.floor(viewport.width / dpr)}px`;
        target.style.height = `${Math.floor(viewport.height / dpr)}px`;
      }

      const ctx = target.getContext('2d');
      if (!ctx) return;
      const task = page.render({ canvasContext: ctx, viewport });
      renderTasks.add(task);
      try {
        await task.promise;
        if (!cancelled) target.dataset.renderedPage = String(number);
      } finally {
        renderTasks.delete(task);
      }
    }

    async function render(target: HTMLCanvasElement, number: number) {
      try {
        await renderPage(target, number);
        if (!cancelled && number === 1) setFirstPagePainted(true);
      } catch {
        if (cancelled) return;
        setStatus('error');
        setErrorMessage('Could not render this page.');
      }
    }

    let observer: IntersectionObserver | undefined;
    async function renderScrollingPages(scroll: HTMLDivElement) {
      const pages = scroll.querySelectorAll('canvas');
      const firstPage = pages[0];
      const needsFirstPaint = firstPage && !firstPage.dataset.renderedPage;
      if (needsFirstPaint) {
        await render(firstPage, 1);
        if (cancelled || !firstPage.dataset.renderedPage) return;
      }
      observer = new IntersectionObserver(
        (entries, currentObserver) => {
          for (const { target, isIntersecting } of entries) {
            if (!isIntersecting || !(target instanceof HTMLCanvasElement))
              continue;
            currentObserver.unobserve(target);
            void render(target, Number(target.dataset.pdfPage));
          }
        },
        { root: scroll, rootMargin: '600px' },
      );
      pages.forEach((page) => {
        if (!needsFirstPaint || page !== firstPage) observer?.observe(page);
      });
    }
    if (scroll) void renderScrollingPages(scroll);
    else if (canvas) void render(canvas, pageNumber);

    return () => {
      cancelled = true;
      observer?.disconnect();
      renderTasks.forEach((task) => task.cancel());
    };
  }, [status, pageNumber, zoom, scrollWidth]);

  const sizeLabel = formatFileSize(sizeBytes);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const downloadDialog = useRef<HTMLDialogElement>(null);
  const { accountName, sessionChecked } = useWorkspace();
  const downloadLabel = `Download PDF${sizeLabel ? ` (${sizeLabel})` : ''}`;

  const canDownload = sessionChecked && accountName !== null;

  async function downloadExternalPdf() {
    if (!url) return;
    setDownloading(true);
    setDownloadError(false);
    try {
      const response = await fetch(url, {
        credentials: 'omit',
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error('PDF unavailable');
      const fileUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = fileUrl;
      link.download = `${label}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
    } catch {
      setDownloadError(true);
    } finally {
      setDownloading(false);
    }
  }

  const officialLink = officialUrl && (
    <a href={officialUrl} target="_blank" rel="noreferrer">
      Open official source
    </a>
  );

  if (!url) {
    return (
      <div className={styles.card}>
        <p className="muted">{label} PDF preview is not available yet.</p>
        {officialLink}
      </div>
    );
  }

  return (
    <div className={styles.viewerShell} data-testid="pdf-canvas-viewer">
      <link rel="prefetch" href={pdfWorkerUrl} />
      <div
        className={
          inlineOnly
            ? `${styles.viewerToolbar} ${styles.scrollToolbar}`
            : styles.viewerToolbar
        }
      >
        {!inlineOnly && (
          <div className={styles.viewerControls}>
            <button
              type="button"
              className="button button-secondary"
              disabled={status !== 'ready' || pageNumber <= 1}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <span className="small muted" data-testid="pdf-page-indicator">
              {status === 'ready'
                ? `Page ${pageNumber} of ${numPages}`
                : status === 'loading'
                  ? 'Loading PDF…'
                  : 'Preview unavailable'}
            </span>
            <button
              type="button"
              className="button button-secondary"
              disabled={status !== 'ready' || pageNumber >= numPages}
              onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            >
              Next
            </button>
          </div>
        )}

        <div className={styles.viewerControls}>
          <button
            type="button"
            className="button button-secondary"
            aria-label="Zoom out"
            disabled={status !== 'ready' || zoom <= 0.6}
            onClick={() =>
              setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))
            }
          >
            −
          </button>
          <button
            type="button"
            className="button button-secondary"
            aria-label="Zoom in"
            disabled={status !== 'ready' || zoom >= 2}
            onClick={() =>
              setZoom((z) => Math.min(2, Number((z + 0.2).toFixed(2))))
            }
          >
            +
          </button>
          {status === 'error'
            ? officialLink
            : officialUrl && (
                <span className="small muted">Official source</span>
              )}
        </div>
        {showDownload && (
          <div className={styles.viewerDownload}>
            {canDownload && url.startsWith('/') ? (
              <a href={url} download className="button">
                {downloadLabel}
              </a>
            ) : (
              <button
                type="button"
                className={`button button-primary ${styles.createButton}`}
                disabled={!sessionChecked || downloading}
                onClick={() => {
                  if (downloading) return;
                  if (!canDownload) {
                    downloadDialog.current?.showModal();
                  } else {
                    void downloadExternalPdf();
                  }
                }}
              >
                {downloading
                  ? 'Downloading PDF…'
                  : canDownload
                    ? downloadLabel
                    : 'Sign in to download PDF'}
              </button>
            )}
          </div>
        )}
      </div>

      {showDownload && !canDownload && (
        <SignInDialog
          dialog={downloadDialog}
          title="Sign in to download PDF"
          message="Sign in to download this PDF. You can keep reading the preview without an account."
          children={null}
        />
      )}

      {showDownload && downloadError && (
        <p role="alert">Could not download this PDF.</p>
      )}

      {inlineOnly ? (
        <div
          ref={scrollRef}
          className={styles.viewerScroll}
          role="region"
          aria-label={label}
          tabIndex={0}
        >
          {status === 'error' && <p role="alert">{errorMessage}</p>}
          {status !== 'error' && !firstPagePainted && (
            <p className="sr-only" role="status">
              Loading PDF…
            </p>
          )}
          {status !== 'error' &&
            Array.from(
              { length: status === 'ready' ? numPages : 1 },
              (_, index) => (
                <canvas
                  key={index}
                  data-pdf-page={index + 1}
                  style={{ inlineSize: `${zoom * 100}%` }}
                  aria-label={`${label} page ${index + 1}`}
                />
              ),
            )}
        </div>
      ) : (
        <div
          className={styles.viewerCanvasWrap}
          onTouchStart={(event) => {
            const touch = event.touches[0];
            if (touch) {
              touchStartRef.current = { x: touch.clientX, y: touch.clientY };
            }
          }}
          onTouchEnd={(event) => {
            const start = touchStartRef.current;
            touchStartRef.current = null;
            if (!start || status !== 'ready' || zoom > 1) return;
            const touch = event.changedTouches[0];
            if (!touch) return;
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            if (dx < 0 && pageNumber < numPages) {
              setPageNumber((p) => Math.min(numPages, p + 1));
            } else if (dx > 0 && pageNumber > 1) {
              setPageNumber((p) => Math.max(1, p - 1));
            }
          }}
        >
          {status === 'error' ? (
            <p className="muted" role="alert">
              {errorMessage}
            </p>
          ) : (
            <canvas
              ref={canvasRef}
              className={styles.viewerCanvas}
              aria-label={`${label} page ${pageNumber}`}
            />
          )}
        </div>
      )}
    </div>
  );
}
