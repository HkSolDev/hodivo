import React, { useId } from 'react';
import {
  campaignMoneyInput,
  getCampaignBudget,
} from '@/lib/advertise/campaign-budget';
import fields from './new/ad-editor.module.css';
import layout from './new/campaign-setup.module.css';

export function MoneyField({
  label,
  help,
  value,
  invalid,
  disabled,
  onChange,
}: {
  label: string;
  help: string;
  value: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const helpId = useId();
  return (
    <>
      <label className={`${fields.fieldGroup} ${layout.amount}`}>
        <span className={fields.label}>{label}</span>
        <input
          type="text"
          inputMode="decimal"
          value={value}
          aria-describedby={helpId}
          aria-invalid={invalid}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            const amount = getCampaignBudget(value);
            if (amount) onChange(campaignMoneyInput(amount.paise));
          }}
        />
      </label>
      <p id={helpId} className={fields.fieldHelp} aria-live="polite">
        {help}
      </p>
    </>
  );
}
