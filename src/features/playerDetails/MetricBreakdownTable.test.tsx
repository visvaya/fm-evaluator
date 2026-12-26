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

function render(item: PlayerMetricBreakdownRow, subject = player, group = runtime): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(
    <MetricBreakdownTable
      comparisonRuntime={group}
      currentPosition="ST"
      kind="stat"
      player={subject}
      rows={[item]}
    />
  );
  return host;
}

function percentileCell(...args: Parameters<typeof render>): string {
  return render(...args).querySelectorAll('tbody td')[2]?.textContent ?? '';
}

function groupOf(values: number[]) {
  return createPlayerDetailsComparisonRuntime({
    cleanValue: runtime.cleanValue,
    mergedData: values.map((value) => ({ 'ShT %': value, Mins: 900, Position: 'ST', Shots: 5 })),
    minMins: 500
  });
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

  it.each([
    ['a one-player group', [40], 'too_few_points'],
    ['two peers', [20, 40], 'too_few_points'],
    ['a flat range', [40, 40, 40, 40], 'flat_range'],
    ['an empty group', [], 'too_few_points']
  ])('is a dash where the chart refuses: %s', (_name, values, reason) => {
    const group = groupOf(values);
    const chart = buildBeeswarmChartModel({
      cleanValue: group.cleanValue,
      contextData: getComparisonContextData({
        currentPosition: 'ST',
        kind: 'stat',
        runtime: group
      }),
      playerValue: 40,
      statName: 'ShT %'
    });

    expect(chart.reason).toBe(reason);
    expect(percentileCell(row, player, group)).toBe('–');
  });

  it('ranks the unrounded value where the row holds a rounded one', () => {
    // The row value has two decimals, so 0.004 arrives as 0.
    const subject = { ...player, 'ShT %': '0.0040' };

    expect(
      percentileCell({ ...row, chartValue: 0 }, subject, groupOf([0.001, 0.004, 0.5, 0.9]))
    ).toBe('50%');
  });

  it('explains the percentile column on hover and to screen readers', () => {
    const header = render(row).querySelectorAll('thead th')[2];

    expect(header?.getAttribute('title')).toBe('percentile_explanation');
    expect(header?.querySelector('.sr-only')?.textContent).toBe('percentile_explanation');
  });
});
