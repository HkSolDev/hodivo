'use client';

// The photo grid: sets up dragging (mouse, touch, keyboard) and reports the new order.
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { useEffect, useRef, useState } from 'react';
import { moveItem } from '@/lib/prepare-file/reorder';
import { idFor } from './file-id';
import { SortablePage } from './sortable-page';
import styles from './image-order.module.css';

export function ImageOrder({
  files,
  onChange,
  onOpen,
  missed,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  onOpen: (index: number) => void;
  missed: File[];
}) {
  const sensors = useSensors(
    // A few pixels of movement first, so that a click stays a click.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short hold first: a finger that moves sooner is scrolling the page.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      // Enter opens the preview, so only Space picks a photo up.
      keyboardCodes: {
        start: ['Space'],
        cancel: ['Escape'],
        end: ['Space', 'Enter'],
      },
    }),
  );
  const ids = files.map(idFor);
  // dnd-kit only announces drags, so button actions are announced here.
  const [moved, setMoved] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const removedAt = useRef<number | null>(null);

  // The focused button is gone after a removal: focus the one that took its place.
  useEffect(() => {
    if (removedAt.current === null) return;
    const buttons =
      list.current?.querySelectorAll<HTMLElement>('[data-remove]');
    buttons?.[Math.min(removedAt.current, buttons.length - 1)]?.focus();
    removedAt.current = null;
  }, [files]);

  // Without these, screen readers are told the random IDs.
  const nameOf = (id: string | number) => files[ids.indexOf(String(id))]?.name;
  const announcements = {
    onDragStart: ({ active }: { active: { id: string | number } }) =>
      `Picked up ${nameOf(active.id)}.`,
    onDragOver: ({ over }: DragOverEvent) =>
      over ? `Over page ${ids.indexOf(String(over.id)) + 1}.` : undefined,
    onDragEnd: ({ active, over }: DragEndEvent) =>
      over
        ? `${nameOf(active.id)} is now page ${ids.indexOf(String(over.id)) + 1}.`
        : `${nameOf(active.id)} was not moved.`,
    onDragCancel: ({ active }: { active: { id: string | number } }) =>
      `${nameOf(active.id)} was not moved.`,
  };

  function drop({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    onChange(
      arrayMove(
        files,
        ids.indexOf(String(active.id)),
        ids.indexOf(String(over.id)),
      ),
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={drop}
      accessibility={{ announcements }}
    >
      {files.length > 1 && (
        <p className={styles.hint}>
          Drag a photo to reorder. On a phone, press and hold first.
        </p>
      )}
      <p className={styles.announcer} aria-live="polite">
        {moved}
      </p>
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <ol ref={list} className={styles.grid} aria-label="Page order">
          {files.map((file, index) => (
            <SortablePage
              key={ids[index]}
              file={file}
              index={index}
              count={files.length}
              onMove={(step) => {
                const next = moveItem(files, index, step);
                if (next === files) return;
                setMoved(`${file.name} is now page ${index + step + 1}.`);
                onChange(next);
              }}
              onOpen={() => onOpen(index)}
              notCropped={missed.includes(file)}
              onRemove={() => {
                removedAt.current = index;
                setMoved(`${file.name} removed.`);
                onChange(files.filter((other) => other !== file));
              }}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}
