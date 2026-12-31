// A round button that shows only an icon; the label is read by screen readers.
import type { ComponentPropsWithoutRef } from 'react';
import styles from './icon-button.module.css';

const paths = {
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  close: 'M7 7l10 10M17 7L7 17',
};

type Props = Omit<
  ComponentPropsWithoutRef<'button'>,
  'children' | 'type' | 'aria-label'
> & {
  icon: keyof typeof paths;
  label: string;
  // "overlay" sits on top of a picture.
  variant?: 'plain' | 'overlay';
};

export function IconButton({
  icon,
  label,
  variant = 'plain',
  className = '',
  ...props
}: Props) {
  return (
    <button
      type="button"
      className={`${styles.button} ${styles[variant]} ${className}`}
      aria-label={label}
      {...props}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={paths[icon]} />
      </svg>
    </button>
  );
}
