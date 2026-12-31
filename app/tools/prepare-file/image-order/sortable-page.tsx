'use client';

// One photo in the grid: its picture, page number and move buttons.
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { idFor } from './file-id';
import { Thumbnail } from './thumbnail';
import styles from './image-order.module.css';

export function SortablePage({
  file,
  index,
  count,
  onMove,
}: {
  file: File;
  index: number;
  count: number;
  onMove: (step: -1 | 1) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: idFor(file) });

  return (
    <li
      ref={setNodeRef}
      className={isDragging ? styles.dragging : undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {/* Drag starts on the picture only, so the buttons stay plain buttons. */}
      <div
        ref={setActivatorNodeRef}
        className={styles.picture}
        title={file.name}
        {...attributes}
        {...listeners}
        aria-label={`Page ${index + 1}, ${file.name}, drag to reorder`}
      >
        <Thumbnail file={file} />
        <b aria-hidden="true">{index + 1}</b>
      </div>
      <div className={styles.moves}>
        {([-1, 1] as const).map((step) => (
          <button
            key={step}
            type="button"
            className="button button-secondary"
            aria-label={`Move page ${index + 1}, ${file.name}, ${step < 0 ? 'earlier' : 'later'}`}
            // Not `disabled`: that would drop keyboard focus at either end.
            aria-disabled={index + step < 0 || index + step >= count}
            onClick={() => onMove(step)}
          >
            {step < 0 ? '←' : '→'}
          </button>
        ))}
      </div>
    </li>
  );
}
