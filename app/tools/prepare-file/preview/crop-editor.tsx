'use client';

// Drag the corners (or use arrow keys) to choose the part of the photo to keep.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { cropFile, cropOf } from '@/lib/prepare-file/crop';
import {
  dragRect,
  FULL,
  type Handle,
  type Rect,
} from '@/lib/prepare-file/crop-rect';
import { loadedModel } from '@/lib/prepare-file/ml-model';
import { useObjectUrl } from '../use-object-url';
import styles from './crop-editor.module.css';

const CORNERS = [
  ['nw', 'Top left corner'],
  ['ne', 'Top right corner'],
  ['sw', 'Bottom left corner'],
  ['se', 'Bottom right corner'],
] as const;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function CropEditor({
  file,
  onDone,
  onCancel,
}: {
  file: File;
  onDone: (cropped: File) => void;
  onCancel: () => void;
}) {
  const { original, rect: saved } = cropOf(file);
  const url = useObjectUrl(original);
  const [rect, setRect] = useState<Rect>(saved);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    handle: Handle;
    x: number;
    y: number;
    rect: Rect;
  }>(null);
  // A crop that finishes after Cancel or Escape must not be applied.
  const open = useRef(true);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    open.current = true;
    cancel.current?.focus();
    return () => {
      open.current = false;
    };
  }, []);

  function start(event: PointerEvent, handle: Handle) {
    event.stopPropagation();
    // A second finger is ignored until the first one lifts.
    if (drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointer: event.pointerId,
      handle,
      x: event.clientX,
      y: event.clientY,
      rect,
    };
  }

  // Screen pixels moved, divided by the photo's size on screen.
  function move(event: PointerEvent) {
    const from = drag.current;
    const size = area.current?.getBoundingClientRect();
    if (from?.pointer !== event.pointerId || !size) return;
    setRect(
      dragRect(
        from.rect,
        from.handle,
        (event.clientX - from.x) / size.width,
        (event.clientY - from.y) / size.height,
      ),
    );
  }

  function end(event: PointerEvent) {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  }

  const [finding, setFinding] = useState(false);
  // Only moves the box; nothing is cut until Done.
  async function auto() {
    setFinding(true);
    setError('');
    const before = rect;
    try {
      const { findDocument } = await import('@/lib/prepare-file/auto-crop');
      const found = await findDocument(original, loadedModel());
      if (!open.current) return;
      // A box moved by hand meanwhile wins over the guess.
      if (found) setRect((now) => (now === before ? found : now));
      else setError('Couldn’t find the edges. Drag the corners.');
    } catch (failure) {
      console.error(failure);
      setError('Couldn’t find the edges. Drag the corners.');
    } finally {
      setFinding(false);
    }
  }

  async function done() {
    setSaving(true);
    try {
      const cropped = await cropFile(file, rect);
      if (open.current) onDone(cropped);
    } catch (failure) {
      console.error(failure);
      setError('Couldn’t crop this photo.');
      setSaving(false);
    }
  }

  const percent = (value: number) => `${value * 100}%`;
  const frame = {
    left: percent(rect.left),
    top: percent(rect.top),
    width: percent(rect.right - rect.left),
    height: percent(rect.bottom - rect.top),
  };

  return (
    <>
      <header className={styles.bar}>
        <button
          ref={cancel}
          type="button"
          className="button button-secondary button-auto"
          onClick={onCancel}
        >
          Cancel
        </button>
        <p>Drag the corners</p>
        <button
          type="button"
          className="button button-primary button-auto"
          disabled={saving}
          onClick={done}
        >
          Done
        </button>
      </header>

      <div className={styles.stage}>
        {error && <p role="alert">{error}</p>}
        <div
          ref={area}
          className={styles.area}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        >
          {url && <img src={url} alt="Photo to crop" draggable={false} />}
          <div className={styles.shade} aria-hidden="true">
            <div style={frame} />
          </div>
          <div
            className={styles.box}
            data-testid="crop-box"
            style={frame}
            onPointerDown={(event) => start(event, 'move')}
          >
            {CORNERS.map(([handle, label]) => (
              <button
                key={handle}
                type="button"
                className={styles[handle]}
                aria-label={label}
                onPointerDown={(event) => start(event, handle)}
                onKeyDown={(event) => {
                  const arrow = ARROWS[event.key];
                  if (!arrow) return;
                  event.preventDefault();
                  const step = event.shiftKey ? 0.05 : 0.01;
                  setRect((now) =>
                    dragRect(now, handle, arrow[0] * step, arrow[1] * step),
                  );
                }}
              />
            ))}
          </div>
        </div>
      </div>

      <footer className={styles.controls}>
        <button
          type="button"
          className="button button-primary button-auto"
          disabled={finding}
          onClick={auto}
        >
          {finding ? 'Finding edges…' : 'Auto-crop'}
        </button>
        <button
          type="button"
          className="button button-secondary button-auto"
          onClick={() => setRect(FULL)}
        >
          Reset
        </button>
      </footer>
    </>
  );
}
