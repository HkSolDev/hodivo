import { useReducer } from 'react';
import { formatCampaignMoney } from '@/lib/advertise/campaign-budget';
import card from '../new/ad-editor.module.css';
import layout from '../new/campaign-setup.module.css';
import {
  getSimulationControls,
  initialSimulation,
  simulateCampaign,
  SIMULATED_BUDGET_PAISE,
} from './campaign-simulation';

export function CampaignSimulator() {
  const [campaign, dispatch] = useReducer(simulateCampaign, initialSimulation);
  const { canView, canClick } = getSimulationControls(campaign);
  const exhausted = campaign.remainingPaise === 0;
  const status = exhausted
    ? 'Balance spent'
    : campaign.paused
      ? 'Paused'
      : 'Running';
  const metrics = [
    ['Qualified views', campaign.views],
    ['Qualified clicks', campaign.clicks],
    [
      'Amount spent',
      formatCampaignMoney(SIMULATED_BUDGET_PAISE - campaign.remainingPaise),
    ],
    ['Remaining balance', formatCampaignMoney(campaign.remainingPaise)],
  ];

  return (
    <section className={card.sectionCard} aria-labelledby="campaign-simulator">
      <h2 className={card.sectionTitle} id="campaign-simulator">
        Local campaign simulator
      </h2>
      <p className={card.sectionIntro}>
        Sample ad · Test payment complete ·{' '}
        {formatCampaignMoney(SIMULATED_BUDGET_PAISE)} funded. Refresh to reset
        this simulation.
      </p>
      <p role="status" className={card.sectionIntro}>
        {status}
      </p>
      <dl className={layout.delivery} aria-live="polite" aria-atomic="true">
        {metrics.map(([label, value]) => (
          <div className={layout.metric} key={label}>
            <dt>{label}</dt>
            <dd className={layout.limit}>
              <strong>{value}</strong>
            </dd>
          </div>
        ))}
      </dl>
      <p className={card.fieldHelp}>
        Simulate a view first, then click that view. Pausing stops both actions.
      </p>
      <div className={card.draftActions}>
        <button
          className="button button-secondary"
          type="button"
          disabled={exhausted}
          onClick={() => dispatch('toggle-pause')}
        >
          {campaign.paused ? 'Resume' : 'Pause'}
        </button>
        <button
          className="button button-secondary"
          type="button"
          disabled={!canView}
          onClick={() => dispatch('view')}
        >
          Simulate view
        </button>
        <button
          className="button button-secondary"
          type="button"
          disabled={!canClick}
          onClick={() => dispatch('click')}
        >
          Simulate click
        </button>
      </div>
    </section>
  );
}
