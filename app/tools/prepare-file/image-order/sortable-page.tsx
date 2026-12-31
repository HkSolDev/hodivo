'use client';

// One photo in the grid: its picture, page number, remove and move buttons.
import { IconButton } from '@/components/ui/icon-button';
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
  onOpen,
  onRemove,
  notCropped,
}: {
  file: File;
  index: number;
  count: number;
  onMove: (step: -1 | 1) => void;
  onOpen: () => void;
  onRemove: () => void;
  notCropped: boolean;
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
        // A tap or click that was not a drag looks at the photo.
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || isDragging) {
            listeners?.onKeyDown?.(event);
            return;
          }
          event.preventDefault();
          onOpen();
        }}
        aria-label={`Page ${index + 1}, ${file.name}, ${notCropped ? 'not cropped, ' : ''}drag to reorder, Enter to preview`}
      >
        <Thumbnail file={file} />
        <b aria-hidden="true">{index + 1}</b>
        {notCropped && <em>Not cropped</em>}
      </div>
      {/* Outside the picture, so pressing it never starts a drag. */}
      <IconButton
        icon="close"
        variant="overlay"
        className={styles.remove}
        label={`Remove page ${index + 1}, ${file.name}`}
        data-remove
        onClick={onRemove}
      />
      {count > 1 && (
        <div className={styles.moves}>
          {([-1, 1] as const).map((step) => (
            <IconButton
              key={step}
              icon={step < 0 ? 'left' : 'right'}
              label={`Move page ${index + 1}, ${file.name}, ${step < 0 ? 'earlier' : 'later'}`}
              // Not `disabled`: that would drop keyboard focus at either end.
              aria-disabled={index + step < 0 || index + step >= count}
              onClick={() => onMove(step)}
            />
          ))}
        </div>
      )}
    </li>
  );
}
