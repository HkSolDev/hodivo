'use client';

// Auto-crops new photos (on by default), with an off switch and Undo.
import { useEffect, useState } from 'react';
import { HelpTip } from '@/components/ui/help-tip';
import { cropOf, isCropped } from '@/lib/prepare-file/crop';
import { prefetchModel } from '@/lib/prepare-file/ml-model';
import styles from './image-order.module.css';

// Photos already looked at, so Undo and Reset are not cut again.
const seen = new WeakSet<File>();

export function AutoCropPhotos({
  files,
  onChange,
  onBusy,
  onMissed,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  onBusy: (busy: boolean) => void;
  // Photos whose edges could not be found, so the grid can mark them.
  onMissed: (files: File[]) => void;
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
  // The list Undo gave back.
  const [undone, setUndone] = useState<File[]>();
  // The button only shows when new photos are not being cut for the person.
  const offer = (!on || undone === files) && !files.every(isCropped);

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

    // In the background, for the photos that come after these.
    prefetchModel();

    async function run() {
      await Promise.resolve();
      if (signal.aborted) return;
      setWorking(files);
      let after = files;
      let message = 'Auto-crop failed. Crop by hand.';
      try {
        const { cropDocuments } =
          await import('@/lib/prepare-file/auto-crop-pool');
        const results = await cropDocuments(targets, signal);
        signal.throwIfAborted();
        const cropped = results.filter((file, i) => file !== targets[i]).length;
        for (const file of [...targets, ...results]) seen.add(file);
        onMissed(results.filter((file, i) => file === targets[i]));
        if (cropped) {
          after = files.map((file) => results[targets.indexOf(file)] ?? file);
        }
        message = `${cropped} of ${targets.length} cropped`;
        if (cropped < targets.length) message += ' · tap “Not cropped” to fix';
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
      <HelpTip
        about="auto-crop"
        title={
          <label>
            <input
              type="checkbox"
              checked={on}
              onChange={(event) => setOn(event.target.checked)}
            />
            Auto-crop new photos
          </label>
        }
      >
        <p>
          Cuts away the table or floor around a paper or card. If it gets one
          wrong, press Undo or crop it by hand.
        </p>
      </HelpTip>
      {offer && !busy && (
        <button
          type="button"
          className="button button-secondary button-auto"
          onClick={() => setAsked(files)}
        >
          Auto-crop all
        </button>
      )}
      {(busy || current) && (
        <div className={styles.result}>
          <p role="status">{busy ? 'Finding edges…' : current?.message}</p>
          {current && current.after !== current.before && (
            <button
              type="button"
              aria-label="Undo auto-crop"
              onClick={() => {
                setUndone(current.before);
                onChange(current.before);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
