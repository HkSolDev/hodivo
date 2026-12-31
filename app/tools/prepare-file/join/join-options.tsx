'use client';

// Picture choices for how the joined photos are placed.
import { HelpTip } from '@/components/ui/help-tip';
import { MOST_CARDS, type JoinLayout } from '@/lib/prepare-file/join-layout';
import styles from './join-options.module.css';

const CHOICES: [JoinLayout, string][] = [
  ['stack', 'Top and bottom'],
  ['row', 'Side by side'],
  ['card', 'ID card size'],
];

export function JoinOptions({
  count,
  picked,
  cardLike,
  onPick,
  onSwap,
}: {
  count: number;
  // The layout on screen, including one the tool chose itself.
  picked?: JoinLayout;
  cardLike?: boolean;
  onPick: (layout: JoinLayout) => void;
  onSwap: () => void;
}) {
  return (
    <div>
      <HelpTip about="page layout" title={<b>Page layout</b>}>
        <p>Choose how the photos sit on the page.</p>
        {count <= MOST_CARDS && (
          <p>
            <b>ID card size:</b> puts cards on an A4 page. Print it filling the
            whole sheet and they come out about real size.
          </p>
        )}
      </HelpTip>
      <div className={styles.choices} role="group" aria-label="Page layout">
        {CHOICES.filter(
          ([layout]) => layout !== 'card' || count <= MOST_CARDS,
        ).map(([layout, label]) => (
          <button
            key={layout}
            type="button"
            aria-pressed={picked === layout}
            data-suggested={layout === 'card' && cardLike}
            onClick={() => onPick(layout)}
          >
            <span className={styles[layout]} aria-hidden="true">
              <i />
              <i />
            </span>
            {label}
          </button>
        ))}
      </div>
      {cardLike && picked !== 'card' && (
        <p className={styles.hint}>These look like a card. Try ID card size.</p>
      )}
      <button
        type="button"
        className="button button-secondary button-auto"
        onClick={onSwap}
      >
        {count === 2 ? 'Swap order' : 'Reverse order'}
      </button>
    </div>
  );
}
