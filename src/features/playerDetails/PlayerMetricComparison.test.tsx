// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it } from 'vitest';

import { createCleanValue } from '@/data/cleanValue';

import { createPlayerDetailsComparisonRuntime } from './comparisonRuntime';
import { PlayerMetricComparison } from './PlayerMetricComparison';

const STAT = 'ShT %';

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

it('draws the player at the unrounded value the group holds', () => {
  const peer = { [STAT]: 0.004, Mins: 900, Position: 'ST', Shots: 5 };
  const comparisonRuntime = createPlayerDetailsComparisonRuntime({
    cleanValue: createCleanValue(new Map()),
    mergedData: [peer, peer, peer],
    minMins: 500
  });
  // The row value has two decimals, so 0.004 arrives as 0.
  const item = {
    chartValue: 0,
    label: STAT,
    rawValue: '0.00',
    score: 0,
    sourceKey: STAT,
    weight: '1'
  };
  const player = {
    [STAT]: '0.0040',
    name: 'Player',
    Position: 'ST',
    statScore: 0,
    totalScore: 0,
    uid: '1'
  };
  const host = document.createElement('div');
  const root = createRoot(host);

  act(() => {
    root.render(
      <PlayerMetricComparison
        comparisonRuntime={comparisonRuntime}
        currentPosition="ST"
        item={item}
        kind="stat"
        player={player}
      />
    );
  });
  act(() => {
    host.querySelector('button')?.click();
  });

  // Everyone has the same value, so there is a chart box and no axis to draw. At 0 there would be one.
  expect(host.querySelector('[data-testid="player-beeswarm-chart"]')).not.toBeNull();
  expect(host.querySelector('svg circle')).toBeNull();
  expect(host.textContent).toContain('do not vary enough');
  act(() => {
    root.unmount();
  });
});
