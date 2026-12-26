// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { createCleanValue } from '@/data/cleanValue';

import {
  createPlayerDetailsComparisonRuntime,
  getComparisonContextData
} from './comparisonRuntime';
import { MetricBreakdownTable } from './MetricBreakdownTable';
import { buildBeeswarmChartModel } from './PlayerBeeswarmChart';

import type { PlayerMetricBreakdownRow } from './models';

const player = { name: 'Player', Position: 'ST', statScore: 0, totalScore: 0, uid: '1' };
const mergedData = [
  { 'ShT %': 40, Mins: 900, Position: 'ST', Shots: 5 },
  { 'ShT %': 20, Mins: 900, Position: 'ST', Shots: 5 },
  { 'ShT %': 60, Mins: 900, Position: 'ST', Shots: 5 },
  { 'ShT %': 70, Mins: 900, Position: 'ST', Shots: 5 },
  // A gap, a player below the minutes floor and a goalkeeper are not compared.
  { 'ShT %': 0, Mins: 900, Position: 'ST', Shots: 0 },
  { 'ShT %': 10, Mins: 90, Position: 'ST', Shots: 5 },
  { 'ShT %': 30, Mins: 900, Position: 'GK', Shots: 5 }
];
const runtime = createPlayerDetailsComparisonRuntime({
  cleanValue: createCleanValue(new Map()),
  mergedData,
  minMins: 500
});
const row: PlayerMetricBreakdownRow = {
  chartValue: 40,
  label: 'ShT %',
  rawValue: '40',
  score: 3,
  sourceKey: 'ShT %',
  weight: '1'
};

function percentileCell(item: PlayerMetricBreakdownRow): string {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(
    <MetricBreakdownTable
      comparisonRuntime={runtime}
      currentPosition="ST"
      kind="stat"
      player={player}
      rows={[item]}
    />
  );
  return host.querySelectorAll('tbody td')[2]?.textContent ?? '';
}

describe('MetricBreakdownTable percentile', () => {
  it('is the share of the comparison chart at or below the player', () => {
    const chart = buildBeeswarmChartModel({
      cleanValue: runtime.cleanValue,
      contextData: getComparisonContextData({ currentPosition: 'ST', kind: 'stat', runtime }),
      playerValue: 40,
      statName: 'ShT %'
    });
    const peers = chart.points.filter((point) => point.type === 'peer');
    const share = peers.filter((point) => point.value <= 40).length / peers.length;

    expect(share).toBe(0.5);
    expect(percentileCell(row)).toBe(`${share * 100}%`);
  });

  it.each([{ isLow: true }, { isMissing: true }, { chartValue: null }])(
    'is a dash where the chart is unavailable (%o)',
    (unavailable) => {
      expect(percentileCell({ ...row, ...unavailable })).toBe('–');
    }
  );
});
