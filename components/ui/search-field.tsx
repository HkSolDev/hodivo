import type { ComponentProps } from 'react';
import styles from './search-field.module.css';

type SearchFieldProps = Omit<ComponentProps<'input'>, 'type'> & {
  onClear?: () => void;
};

export function SearchField({
  onClear,
  className,
  ...input
}: SearchFieldProps) {
  return (
    <div className={styles.field}>
      <svg className={styles.icon} viewBox="0 0 16 16" aria-hidden="true">
        <circle
          cx="7"
          cy="7"
          r="4.25"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M10.4 10.4 L13.5 13.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <input
        {...input}
        className={[styles.input, className].filter(Boolean).join(' ')}
        type="search"
      />
      {onClear && (
        <button
          type="button"
          className={styles.clear}
          aria-label="Clear search text"
          onClick={onClear}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}
