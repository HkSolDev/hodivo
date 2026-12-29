'use client';

// A sign-in paper in our own storage: the server only checks sign-in and names
// the file's CDN address, so the file itself never passes through our server.
import React, { useEffect, useState, type ComponentProps } from 'react';
import { PdfCanvasViewer } from './pdf-canvas-viewer';
import styles from './papers.module.css';

export function PaperViewer(props: ComponentProps<typeof PdfCanvasViewer>) {
  const lookup = props.readerUrl?.includes('&cdn=1') ? props.readerUrl : null;
  const [address, setAddress] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!lookup) return;
    let current = true;
    fetch(lookup)
      .then(async (response) => {
        if (!response.ok) throw new Error('refused');
        const body = (await response.json()) as { url: string };
        if (current) setAddress(body.url);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [lookup]);

  if (!lookup) return <PdfCanvasViewer {...props} />;
  if (address)
    return <PdfCanvasViewer {...props} readerUrl={null} url={address} />;
  return (
    <div className={styles.card}>
      <p role="status">
        {failed
          ? 'This paper could not be opened. Refresh the page to try again.'
          : 'Loading paper…'}
      </p>
    </div>
  );
}
