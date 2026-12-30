import React from 'react';
import { PillGroup } from './pill-group';
import {
  COUNT_PRESETS,
  pickCount,
  type CountChoice,
  type SetupForm,
} from './setup-choices';

export function CountPills({
  form,
  pool,
  messageId,
  onPick,
}: {
  form: SetupForm;
  pool: number;
  messageId: string;
  onPick: (next: { countChoice?: CountChoice; countText?: string }) => void;
}) {
  return (
    <PillGroup<CountChoice>
      legend="Questions"
      value={form.countChoice}
      onSelect={(countChoice) => onPick(pickCount(countChoice, form, pool))}
      options={[
        ...COUNT_PRESETS.map((n) => ({
          value: `${n}` as const,
          label: `${n}`,
          disabled: n > pool,
        })),
        { value: 'all', label: `All ${pool}`, disabled: !pool },
        { value: 'custom', label: 'Other', disabled: !pool },
      ]}
      input={{
        label: 'Number of questions',
        value: form.countText,
        max: pool,
        invalid: form.invalid === 'count',
        describedBy: messageId,
        onChange: (countText) => onPick({ countText }),
      }}
    />
  );
}
