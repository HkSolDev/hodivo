import React, { useEffect, useRef } from 'react';
import { FlagIcon } from './flag-icon';
import styles from './palette.module.css';

export type PaletteFilter = 'all' | 'unanswered' | 'marked';

export type PaletteItem = {
  number: number;
  answered: boolean;
  marked?: boolean;
  visited?: boolean;
};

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
  filter: PaletteFilter;
  onSelect: (number: number) => void;
}) {
  const grid = useRef<HTMLElement>(null);
  useEffect(() => {
    scrollCurrentQuestion(
      grid.current?.closest('[data-palette-scroll]') ?? null,
    );
  }, [current, filter]);
  const visible =
    filter === 'all'
      ? items
      : filter === 'unanswered'
        ? items.filter((item) => !item.answered)
        : items.filter((item) => item.marked);
  if (!visible.length) {
    return (
      <p>
        {filter === 'marked'
          ? 'No questions marked for review.'
          : 'No unanswered questions left.'}
      </p>
    );
  }
  return (
    <nav ref={grid} className={styles.grid} aria-label="Question navigator">
      {visible.map(({ number, answered, marked, visited }) => {
        const seen = visited || answered || marked || number === current;
        const label = [
          `Question ${number}`,
          answered ? 'answered' : 'unanswered',
          marked ? 'marked for review' : null,
          seen ? null : 'not visited',
          number === current ? 'current' : null,
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <button
            key={number}
            type="button"
            className={styles.number}
            data-answered={answered || undefined}
            data-marked={marked || undefined}
            data-visited={seen || undefined}
            aria-current={number === current ? 'step' : undefined}
            aria-label={label}
            onClick={() => onSelect(number)}
          >
            <span>{number}</span>
            {(answered || marked) && (
              <span className={styles.indicators} aria-hidden="true">
                {answered && <span className={styles.check}>✓</span>}
                {marked && <FlagIcon className={styles.flag} />}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
