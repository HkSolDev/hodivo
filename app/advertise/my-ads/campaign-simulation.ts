import { decideAdDeliveryCharge } from '../../../lib/advertise/ad-delivery-charge';
import { MIN_CAMPAIGN_BUDGET_PAISE } from '../../../lib/advertise/campaign-budget';

export const SIMULATED_BUDGET_PAISE = MIN_CAMPAIGN_BUDGET_PAISE;

export const initialSimulation = {
  paused: false,
  remainingPaise: SIMULATED_BUDGET_PAISE,
  views: 0,
  clicks: 0,
  awaitingClick: false,
};

type Simulation = typeof initialSimulation;
type SimulationAction = 'view' | 'click' | 'toggle-pause';

function getSimulationCharge(state: Simulation, action: 'view' | 'click') {
  return decideAdDeliveryCharge(
    action,
    { viewCounted: action === 'click', clickCounted: false },
    BigInt(state.remainingPaise),
  );
}

export function getSimulationControls(state: Simulation) {
  return {
    canView:
      !state.paused && getSimulationCharge(state, 'view').outcome === 'counted',
    canClick:
      !state.paused &&
      state.awaitingClick &&
      getSimulationCharge(state, 'click').outcome === 'counted',
  };
}

export function simulateCampaign(
  state: Simulation,
  action: SimulationAction,
): Simulation {
  if (action === 'toggle-pause') {
    return state.remainingPaise === 0
      ? state
      : { ...state, paused: !state.paused };
  }

  if (state.paused || (action === 'click' && !state.awaitingClick))
    return state;

  const charge = getSimulationCharge(state, action);
  if (charge.outcome !== 'counted') return state;

  return {
    ...state,
    views: state.views + Number(action === 'view'),
    clicks: state.clicks + Number(action === 'click'),
    remainingPaise: state.remainingPaise - Number(charge.chargePaise),
    awaitingClick: action === 'view',
  };
}
