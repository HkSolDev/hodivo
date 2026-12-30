import React, { useRef, useState } from 'react';
import {
  campaignMoneyInput,
  formatCampaignMoney,
  getCampaignBudget,
} from '@/lib/advertise/campaign-budget';
import { MoneyField } from '../../money-field';
import { AddMoney } from '../add-money';
import { CampaignMetrics } from '../campaign-metrics';
import styles from '../../advertise.module.css';
import fields from '../../new/ad-editor.module.css';

export function AdBudgetControl({
  budgetPaise,
  spentPaise,
  leftPaise,
  shortfallPaise,
  balancePaise,
  paused = false,
  disabled = false,
  prefillEmail,
  onChangeBudget,
  onMoneyAdded,
  onBudgetEdited,
}: {
  budgetPaise: number;
  spentPaise: number;
  leftPaise: number;
  shortfallPaise?: number;
  balancePaise?: number;
  paused?: boolean;
  disabled?: boolean;
  prefillEmail?: string;
  // Resolves to true when the new budget was saved.
  onChangeBudget?: (budgetPaise: number) => Promise<boolean>;
  onMoneyAdded?: (amountPaise: number) => void;
  // A shortfall belongs to the amount it was refused for.
  onBudgetEdited?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');
  const changeButton = useRef<HTMLButtonElement>(null);

  const heldPaise = spentPaise + leftPaise;
  const notStarted = heldPaise === 0 && !paused;
  const typed = getCampaignBudget(amount)?.paise;
  const paise = typed && typed >= spentPaise ? typed : undefined;

  function moveText(targetPaise: number) {
    const change = targetPaise - heldPaise;
    const money = formatCampaignMoney(Math.abs(change));
    if (change === 0) return 'No money moves.';
    return `${change > 0 ? `Takes ${money} from` : `Returns ${money} to`} your ad balance.${paused ? ' The ad stays paused.' : ''}`;
  }

  async function save() {
    if (paise && (await onChangeBudget?.(paise))) setEditing(false);
  }

  return (
    <section className={fields.sectionCard} aria-labelledby="ad-budget">
      <div>
        <h2 id="ad-budget" className={fields.sectionTitle}>
          Budget
        </h2>
        {balancePaise !== undefined && (
          <p className={fields.fieldHelp}>
            Your ad balance: {formatCampaignMoney(balancePaise)}
          </p>
        )}
      </div>
      <CampaignMetrics
        className={styles.budgetStats}
        metrics={[
          ['Budget', formatCampaignMoney(budgetPaise)],
          ['Spent', formatCampaignMoney(spentPaise)],
          ['Left in this ad', formatCampaignMoney(leftPaise)],
        ]}
      />
      {editing ? (
        <form
          className={styles.paymentPanel}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <MoneyField
            label="New total budget (₹)"
            help={
              paise
                ? moveText(paise)
                : `Enter at least ${formatCampaignMoney(Math.max(spentPaise, 100))}.`
            }
            value={amount}
            invalid={!paise}
            disabled={disabled}
            onChange={(value) => {
              // Leaving the field only reformats it, which is not an edit.
              if (getCampaignBudget(value)?.paise !== typed) onBudgetEdited?.();
              setAmount(value);
            }}
          />
          <div className={styles.paymentActions}>
            <button
              type="submit"
              className={styles.continueButton}
              disabled={disabled || !paise || paise === budgetPaise}
            >
              Save budget
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={disabled}
              onClick={() => {
                setEditing(false);
                onBudgetEdited?.();
                requestAnimationFrame(() => changeButton.current?.focus());
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className={styles.paymentPanel}>
          {notStarted && (
            <p className={fields.fieldHelp}>
              This ad has not started. Starting it{' '}
              {moveText(budgetPaise).replace('Takes', 'takes')}
            </p>
          )}
          <div className={styles.paymentActions}>
            {notStarted && (
              <button
                type="button"
                className={styles.continueButton}
                disabled={disabled}
                onClick={() => void onChangeBudget?.(budgetPaise)}
              >
                Start ad
              </button>
            )}
            <button
              ref={changeButton}
              type="button"
              className="button button-secondary"
              disabled={disabled}
              onClick={() => {
                setAmount(campaignMoneyInput(budgetPaise));
                setEditing(true);
              }}
            >
              Change budget
            </button>
          </div>
        </div>
      )}
      {shortfallPaise !== undefined && (
        <div className={styles.paymentPanel}>
          <p role="alert" className={styles.shortfall}>
            Your ad balance is {formatCampaignMoney(shortfallPaise)} short. Add
            money, then try again.
          </p>
          <AddMoney
            suggestedPaise={shortfallPaise}
            prefillEmail={prefillEmail}
            onAdded={onMoneyAdded}
          />
        </div>
      )}
    </section>
  );
}
