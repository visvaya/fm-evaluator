// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { silenceConsole } from '../test/silenceConsole';

import type { BatchParseRequest, SchemaInfo } from './parserTypes';

const bridge = {
  getState: () => 'idle',
  init: () => Promise.resolve(),
  parseBatch: vi.fn<(request: BatchParseRequest) => Promise<unknown>>()
};

vi.mock('@/workerBridge/parserBridge', () => ({ getParserBridge: () => bridge }));

const { parseBatch } = await import('./workerParser');

const STATISTIC: SchemaInfo = { id: 'statistic_goals', type: 'statistic' };
const values = Array.from({ length: 1200 }, (_, index) => String(index));
const expected = values.map(Number);

const answer = (request: BatchParseRequest) =>
  Promise.resolve({
    duration: 0,
    results: request.values.map((value) => ({ value: Number(value) }))
  });

describe('parseBatch', () => {
  beforeEach(() => {
    bridge.parseBatch.mockReset();
  });

  it('joins the results of several worker batches in order', async () => {
    bridge.parseBatch.mockImplementation(answer);

    await expect(parseBatch(values, STATISTIC)).resolves.toEqual(expected);
    expect(bridge.parseBatch.mock.calls.map(([request]) => request.values.length)).toEqual([
      500, 500, 200
    ]);
  });

  it('parses every value on the main thread when a later batch fails', async () => {
    const consoleWarn = silenceConsole('warn', '[WorkerParser] Worker batch failed');
    bridge.parseBatch.mockImplementationOnce(answer).mockRejectedValue(new Error('worker died'));

    await expect(parseBatch(values, STATISTIC)).resolves.toEqual(expected);
    expect(bridge.parseBatch).toHaveBeenCalledTimes(2);
    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('[WorkerParser] Worker batch failed'),
      expect.any(Error)
    );
  });
});
