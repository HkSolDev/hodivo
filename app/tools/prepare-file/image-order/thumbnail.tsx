'use client';

// Shows a chosen photo from the device; nothing is uploaded.
import { useEffect, useState } from 'react';

export function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  // The browser's own image dragging would take over from ours.
  return url ? <img src={url} alt="" draggable={false} /> : null;
}
