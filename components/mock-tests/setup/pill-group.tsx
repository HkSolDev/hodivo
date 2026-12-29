import React from 'react';
import styles from './setup.module.css';

export function PillGroup<T extends string>({
  legend,
  options,
  value,
  onSelect,
  input,
}: {
  legend: string;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  value: T;
  onSelect: (value: T) => void;
  // The typed field, shown while the "custom" pill is picked.
  input: {
    label: string;
    value: string;
    max: number;
    invalid: boolean;
    describedBy: string;
    onChange: (value: string) => void;
  };
}) {
  return (
    <fieldset className={styles.group}>
      <legend>{legend}</legend>
      <div className={styles.pills}>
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
      {value === 'custom' && (
        <label className={styles.typed}>
          {input.label}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={input.max}
            value={input.value}
            aria-invalid={input.invalid}
            aria-describedby={input.describedBy}
            onChange={(event) => input.onChange(event.target.value)}
          />
        </label>
      )}
    </fieldset>
  );
}
