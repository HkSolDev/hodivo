import React, { useEffect, useRef } from 'react';
import styles from './palette.module.css';

export type PaletteItem = { number: number; answered: boolean };

export function scrollCurrentQuestion(container: Element | null) {
  const button = container?.querySelector<HTMLElement>('[aria-current="step"]');
  if (!container || !button) return;
  const top =
    button.getBoundingClientRect().top - container.getBoundingClientRect().top;
  if (top < 0) container.scrollTop += top;
  else if (top + button.offsetHeight > container.clientHeight)
    container.scrollTop += top + button.offsetHeight - container.clientHeight;
}

export function NumberGrid({
  items,
  current,
  filter,
  onSelect,
}: {
  items: PaletteItem[];
  current: number;
  filter: 'all' | 'unanswered';
  onSelect: (number: number) => void;
}) {
  const grid = useRef<HTMLElement>(null);
  useEffect(() => {
    scrollCurrentQuestion(
      grid.current?.closest('[data-palette-scroll]') ?? null,
    );
  }, [current, filter]);
  const visible =
    filter === 'all' ? items : items.filter((item) => !item.answered);
  if (!visible.length) return <p>No unanswered questions left.</p>;
  return (
    <nav ref={grid} className={styles.grid} aria-label="Question navigator">
      {visible.map(({ number, answered }) => (
        <button
          key={number}
          type="button"
          className={styles.number}
          data-answered={answered || undefined}
          aria-current={number === current ? 'step' : undefined}
          aria-label={`Question ${number}, ${answered ? 'answered' : 'unanswered'}${number === current ? ', current' : ''}`}
          onClick={() => onSelect(number)}
        >
          {number}
          {answered && <span aria-hidden="true"> ✓</span>}
        </button>
      ))}
    </nav>
  );
}
