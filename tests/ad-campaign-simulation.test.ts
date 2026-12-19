import assert from 'node:assert/strict';
import test from 'node:test';
import {
  initialSimulation,
  simulateCampaign,
} from '../app/advertise/my-ads/campaign-simulation';

test('pausing blocks delivery and resuming preserves existing counts and balance', () => {
  const viewed = simulateCampaign(initialSimulation, 'view');
  const paused = simulateCampaign(viewed, 'toggle-pause');
  assert.equal(simulateCampaign(paused, 'view'), paused);
  assert.equal(simulateCampaign(paused, 'click'), paused);
  assert.deepEqual(simulateCampaign(paused, 'toggle-pause'), viewed);
});

test('a billed view and its click cost 50 paise together and count separately', () => {
  assert.equal(simulateCampaign(initialSimulation, 'click'), initialSimulation);
  const viewed = simulateCampaign(initialSimulation, 'view');
  assert.equal(viewed.remainingPaise, 99);
  const clicked = simulateCampaign(viewed, 'click');
  assert.deepEqual(
    [clicked.views, clicked.clicks, clicked.remainingPaise],
    [1, 1, 50],
  );
  assert.equal(simulateCampaign(clicked, 'click'), clicked);
  const exhausted = simulateCampaign(
    simulateCampaign(clicked, 'view'),
    'click',
  );
  assert.equal(exhausted.remainingPaise, 0);
  assert.equal(simulateCampaign(exhausted, 'view'), exhausted);
});

test('an unaffordable click leaves the paid view and its balance intact', () => {
  const viewed = {
    ...initialSimulation,
    views: 1,
    awaitingClick: true,
    remainingPaise: 48,
  };
  assert.equal(simulateCampaign(viewed, 'click'), viewed);
  assert.equal(simulateCampaign(viewed, 'view').remainingPaise, 47);
});
