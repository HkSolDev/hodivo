import React from 'react';

// One row of pill buttons where exactly one is chosen.
export function PillRow<T extends string>({
  label,
  className,
  options,
  value,
  onSelect,
}: {
  label?: string;
  className: string;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  value: T;
  onSelect: (value: T) => void;
}) {
  return (
    <div
      className={className}
      role={label ? 'group' : undefined}
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="control-pill"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          onClick={() => onSelect(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
