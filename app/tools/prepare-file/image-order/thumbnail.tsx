'use client';

// Shows a chosen photo from the device; nothing is uploaded.
import { useObjectUrl } from '../use-object-url';

export function Thumbnail({ file }: { file: Blob }) {
  const url = useObjectUrl(file);
  // The browser's own image dragging would take over from ours.
  return url ? <img src={url} alt="" draggable={false} /> : null;
}
