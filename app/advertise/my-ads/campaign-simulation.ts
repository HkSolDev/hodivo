import {
  CLICK_COST_PAISE,
  MIN_CAMPAIGN_BUDGET_PAISE,
  VIEW_COST_PAISE,
} from '../../../lib/advertise/campaign-budget';

export const SIMULATED_BUDGET_PAISE = MIN_CAMPAIGN_BUDGET_PAISE;
const clickAfterViewPaise = CLICK_COST_PAISE - VIEW_COST_PAISE;

export const initialSimulation = {
  paused: false,
  remainingPaise: SIMULATED_BUDGET_PAISE,
  views: 0,
  clicks: 0,
  awaitingClick: false,
};

type Simulation = typeof initialSimulation;
type SimulationAction = 'view' | 'click' | 'toggle-pause';

export function getSimulationControls(state: Simulation) {
  return {
    canView: !state.paused && state.remainingPaise >= VIEW_COST_PAISE,
    canClick:
      !state.paused &&
      state.awaitingClick &&
      state.remainingPaise >= clickAfterViewPaise,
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

  const controls = getSimulationControls(state);
  if (action === 'view' && controls.canView) {
    return {
      ...state,
      views: state.views + 1,
      remainingPaise: state.remainingPaise - VIEW_COST_PAISE,
      awaitingClick: true,
    };
  }
  if (action === 'click' && controls.canClick) {
    // The view already charged 1p. Count the click separately and deduct the rest.
    return {
      ...state,
      clicks: state.clicks + 1,
      remainingPaise: state.remainingPaise - clickAfterViewPaise,
      awaitingClick: false,
    };
  }
  return state;
}
