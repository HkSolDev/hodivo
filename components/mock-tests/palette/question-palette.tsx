import React, { useEffect, useId, useState, type RefObject } from 'react';
import {
  NumberGrid,
  scrollCurrentQuestion,
  type PaletteFilter,
  type PaletteItem,
} from './number-grid';
import styles from './palette.module.css';

export function PaletteTrigger({
  dialog,
  current,
  total,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  current: number;
  total: number;
}) {
  return (
    <button
      className={styles.trigger}
      type="button"
      aria-haspopup="dialog"
      onClick={() => {
        dialog.current?.showModal();
        scrollCurrentQuestion(
          dialog.current?.querySelector('[data-palette-scroll]') ?? null,
        );
      }}
    >
      <span aria-hidden="true">▦</span> Question {current}/{total}{' '}
      <span aria-hidden="true">▾</span>
    </button>
  );
}

export function QuestionPalette({
  items,
  current,
  onSelect,
  dialog,
}: {
  items: PaletteItem[];
  current: number;
  onSelect: (number: number) => void;
  dialog: RefObject<HTMLDialogElement | null>;
}) {
  const [filter, setFilter] = useState<PaletteFilter>('all');
  const [collapsed, setCollapsed] = useState(false);
  const title = useId();
  // The sidebar takes over here, so an open drawer must not stay modal over it.
  useEffect(() => {
    const wide = window.matchMedia(
      '(min-width: 1024px) and (min-height: 480px)',
    );
    const close = () => wide.matches && dialog.current?.close();
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, [dialog]);
  const unanswered = items.filter((item) => !item.answered).length;
  const marked = items.filter((item) => item.marked).length;
  const content = (close: boolean) => (
    <>
      <div className={styles.filters}>
        <button
          type="button"
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          All ({items.length})
        </button>
        <button
          type="button"
          aria-pressed={filter === 'unanswered'}
          onClick={() => setFilter('unanswered')}
        >
          Unanswered ({unanswered})
        </button>
        <button
          type="button"
          aria-pressed={filter === 'marked'}
          onClick={() => setFilter('marked')}
        >
          Marked ({marked})
        </button>
      </div>
      <ul className={styles.legend} aria-label="What the colours mean">
        <li>Not visited</li>
        <li data-visited>Not answered</li>
        <li data-answered>Answered</li>
        <li data-marked>Marked for review</li>
        <li data-answered data-marked>
          Answered and marked
        </li>
      </ul>
      <div className={styles.scroll} data-palette-scroll>
        <NumberGrid
          items={items}
          current={current}
          filter={filter}
          onSelect={(number) => {
            if (close) dialog.current?.close();
            onSelect(number);
          }}
        />
      </div>
    </>
  );
  return (
    <>
      <aside
        className={styles.sidebar}
        data-collapsed={collapsed || undefined}
        aria-label="Question palette"
      >
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? 'Show questions' : 'Hide questions'}
        </button>
        {!collapsed && content(false)}
      </aside>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby={title}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            event.currentTarget.close();
        }}
      >
        <div className={styles.title}>
          <h2 id={title}>Questions</h2>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Close questions"
          >
            ×
          </button>
        </div>
        {content(true)}
      </dialog>
    </>
  );
}
