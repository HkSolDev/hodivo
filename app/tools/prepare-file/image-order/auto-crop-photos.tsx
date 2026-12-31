'use client';

// Auto-crops new photos (on by default), with an off switch and Undo.
import { useEffect, useState } from 'react';
import { cropOf, isCropped } from '@/lib/prepare-file/crop';
import styles from './image-order.module.css';

// Photos already looked at, so Undo and Reset are not cut again.
const seen = new WeakSet<File>();

export function AutoCropPhotos({
  files,
  onChange,
  onBusy,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [on, setOn] = useState(true);
  // Set when "Auto-crop all" is pressed for this list of photos.
  const [asked, setAsked] = useState<File[]>();
  // The list being worked on; a changed list is simply no longer busy.
  const [working, setWorking] = useState<File[]>();
  const [done, setDone] = useState<{
    before: File[];
    after: File[];
    message: string;
  }>();
  const busy = working === files;

  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);

  useEffect(() => {
    // A photo cropped by hand counts as looked at, so Reset stays reset.
    for (const file of files.filter(isCropped)) seen.add(cropOf(file).original);
    const targets = files.filter(
      (file) =>
        !isCropped(file) && (asked === files || (on && !seen.has(file))),
    );
    if (!targets.length) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function run() {
      await Promise.resolve();
      if (signal.aborted) return;
      setWorking(files);
      let after = files;
      let message = 'Auto-crop could not start. Crop each photo by hand.';
      try {
        const { cropDocuments } =
          await import('@/lib/prepare-file/auto-crop-pool');
        const results = await cropDocuments(targets, signal);
        signal.throwIfAborted();
        const cropped = results.filter((file, i) => file !== targets[i]).length;
        for (const file of [...targets, ...results]) seen.add(file);
        if (cropped) {
          after = files.map((file) => results[targets.indexOf(file)] ?? file);
        }
        message = `Cropped ${cropped} of ${targets.length} photos. `;
        message +=
          cropped === targets.length
            ? 'Check each one.'
            : 'The rest have no clear edges, so they are unchanged.';
      } catch (error) {
        if (signal.aborted) return;
        console.error(error);
      }
      setWorking(undefined);
      setAsked(undefined);
      setDone({ before: files, after, message });
      if (after !== files) onChange(after);
    }
    void run();
    return () => {
      controller.abort();
      setWorking(undefined);
    };
    // onChange is a new function on every render and must not restart the run.
  }, [files, on, asked]);

  const current = done?.after === files ? done : undefined;

  return (
    <div className={styles.autoCrop}>
      <label>
        <input
          type="checkbox"
          checked={on}
          onChange={(event) => setOn(event.target.checked)}
        />
        Auto-crop new photos
      </label>
      <button
        type="button"
        className="button button-secondary button-auto"
        disabled={busy || files.every(isCropped)}
        onClick={() => setAsked(files)}
      >
        {busy ? 'Finding edges…' : 'Auto-crop all'}
      </button>
      {current && current.after !== current.before && (
        <button
          type="button"
          className="button button-secondary button-auto"
          onClick={() => onChange(current.before)}
        >
          Undo auto-crop
        </button>
      )}
      <p role="status">{current?.message}</p>
    </div>
  );
}
