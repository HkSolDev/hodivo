'use client';

// A title with a "?" beside it: hover or tap it for a few plain words.
import { useId, useState, type ReactNode } from 'react';
import styles from './help-tip.module.css';

export function HelpTip({
  title,
  about,
  children,
}: {
  title?: ReactNode;
  // Names the button for screen readers, e.g. "page layout".
  about: string;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // Escape hides the box even while the "?" keeps focus or the pointer.
  const [dismissed, setDismissed] = useState(false);
  return (
    <div
      className={styles.row}
      data-open={open}
      data-dismissed={dismissed}
      onMouseLeave={() => setDismissed(false)}
    >
      {title}
      <button
        type="button"
        className={styles.mark}
        aria-label={`Help: ${about}`}
        aria-describedby={id}
        aria-expanded={open}
        // Phones have no hover, so a tap opens it too.
        onClick={() => {
          setOpen(!open);
          setDismissed(false);
        }}
        onBlur={() => {
          setOpen(false);
          setDismissed(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          setOpen(false);
          setDismissed(true);
        }}
      >
        <span aria-hidden="true">?</span>
      </button>
      <div role="tooltip" id={id} className={styles.tip}>
        {children}
      </div>
    </div>
  );
}
