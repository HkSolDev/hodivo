'use client';

// The pictures to show: the prepared photo, or each page of the prepared PDF.
import { useEffect, useState } from 'react';
import type { PreparedFile } from '@/lib/prepare-file/prepare';

export function usePreviewPages(output?: PreparedFile) {
  const [pages, setPages] = useState<Blob[]>([]);
  const [error, setError] = useState('');
  // The result the pictures on screen were drawn from.
  const [drawn, setDrawn] = useState<PreparedFile>();

  useEffect(() => {
    // Keep the last picture on screen while the next one is being made.
    if (!output) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        let next = [output.preview ?? output.blob];
        if (output.blob.type === 'application/pdf') {
          const { renderPdfPages } =
            await import('@/lib/prepare-file/pdf-pages');
          next = await renderPdfPages(output.blob, signal);
        }
        if (!signal.aborted) {
          setError('');
          setPages(next);
          setDrawn(output);
        }
      } catch (failure) {
        if (signal.aborted) return;
        console.error(failure);
        setError('Couldn’t show this preview.');
        setPages([]);
      }
    })();
    return () => controller.abort();
  }, [output]);

  return { pages, error, current: Boolean(output) && drawn === output };
}
