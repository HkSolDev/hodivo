'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { PdfReader } from '../../lib/prepare-file/pdf';
import { loadVendorScript, vendorRoot } from '../../lib/prepare-file/vendor';
import {
  formatFileSize,
  PDF_VIEWER_LOAD_OPTIONS,
  safePaperPdfUrl,
} from './papers-data';
import styles from './papers.module.css';

export function PdfCanvasViewer({
  url: rawUrl,
  officialUrl: rawOfficialUrl,
  sizeBytes,
  label,
}: {
  url: string | null | undefined;
  officialUrl?: string | null;
  sizeBytes?: number | null;
  label: string;
}) {
  const url = safePaperPdfUrl(rawUrl);
  const officialUrl = safePaperPdfUrl(rawOfficialUrl);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<PdfReader | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    url ? 'loading' : 'idle',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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

    async function loadDocument() {
      try {
        await loadVendorScript('pdfjs/pdf.min.js');
        if (cancelled) return;
        const pdfjsLib = window.pdfjsLib;
        if (!pdfjsLib) {
          throw new Error('PDF viewer script did not initialize.');
        }
        pdfjsLib.GlobalWorkerOptions.workerSrc = `${vendorRoot}/pdfjs/pdf.worker.min.js`;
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
      } catch (err) {
        if (cancelled) return;
        setStatus('error');
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Could not load PDF preview. Use the direct download link below.',
        );
      }
    }

    void loadDocument();

    return () => {
      cancelled = true;
      void loadingTask?.destroy?.();
      void docRef.current?.destroy?.();
      docRef.current = null;
    };
  }, [url]);

  useEffect(() => {
    if (status !== 'ready' || !docRef.current || !canvasRef.current) return;

    let cancelled = false;
    let renderTask: { cancel?: () => void } | null = null;

    async function renderPage() {
      const doc = docRef.current;
      const canvas = canvasRef.current;
      if (!doc || !canvas) return;

      delete canvas.dataset.renderedPage;
      const page = await doc.getPage(pageNumber);
      if (cancelled) return;

      const containerWidth = canvas.parentElement?.clientWidth
        ? Math.max(280, canvas.parentElement.clientWidth - 32)
        : 760;
      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = Math.min(1.6, containerWidth / baseViewport.width);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: fitScale * zoom * dpr });

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const task = page.render({ canvasContext: ctx, viewport });
      renderTask = task;
      await task.promise;
      if (!cancelled) canvas.dataset.renderedPage = String(pageNumber);
    }

    void renderPage().catch(() => {
      if (!cancelled) {
        setStatus('error');
        setErrorMessage('Could not render this page.');
      }
    });

    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [status, pageNumber, zoom]);

  const sizeLabel = formatFileSize(sizeBytes);

  if (!url) {
    return (
      <div className={styles.card}>
        <p className="muted">
          {label} PDF preview is not available yet.
          {officialUrl ? (
            <>
              {' '}
              <a href={officialUrl} target="_blank" rel="noopener noreferrer">
                Check official source ↗
              </a>
            </>
          ) : null}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.viewerShell} data-testid="pdf-canvas-viewer">
      <div className={styles.viewerToolbar}>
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
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="button"
          >
            Download PDF{sizeLabel ? ` (${sizeLabel})` : ''}
          </a>
          {officialUrl ? (
            <a
              href={officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="small"
            >
              Official source ↗
            </a>
          ) : null}
        </div>
      </div>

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
    </div>
  );
}
