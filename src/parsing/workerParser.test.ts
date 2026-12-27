// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getFeatureFlags, setFeatureOverride } from '@/config/featureFlags';

import { silenceConsole } from '../test/silenceConsole';

import type { BatchParseRequest, SchemaInfo } from './parserTypes';

const { bridge, getParserBridge } = vi.hoisted(() => {
  const workerBridge = {
    getState: () => 'idle',
    init: vi.fn(() => Promise.resolve()),
    parseBatch: vi.fn<(request: BatchParseRequest) => Promise<unknown>>()
  };
  return { bridge: workerBridge, getParserBridge: vi.fn(() => workerBridge) };
});

vi.mock('@/workerBridge/parserBridge', () => ({ getParserBridge }));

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
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    getFeatureFlags().clearAllOverrides();
    bridge.init.mockClear();
    bridge.parseBatch.mockReset();
    getParserBridge.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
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

  it('still uses the worker in auto mode without cross-origin isolation', async () => {
    vi.stubGlobal('crossOriginIsolated', false);
    setFeatureOverride('workerParser', 'auto');
    bridge.parseBatch.mockImplementation(answer);

    await expect(parseBatch(values, STATISTIC)).resolves.toEqual(expected);
    expect(bridge.parseBatch).toHaveBeenCalled();
  });

  it('parses on the main thread and never touches the bridge when disabled', async () => {
    setFeatureOverride('workerParser', 'disabled');
    bridge.parseBatch.mockImplementation(answer);

    await expect(parseBatch(values, STATISTIC)).resolves.toEqual(expected);
    expect(getParserBridge).not.toHaveBeenCalled();
    expect(bridge.init).not.toHaveBeenCalled();
    expect(bridge.parseBatch).not.toHaveBeenCalled();
  });

  it('parses on the main thread after the kill switch disables workerParser', async () => {
    const consoleWarn = silenceConsole('warn', '[FeatureFlags] Kill-switch activated for:');
    getFeatureFlags().killSwitch(['workerParser']);
    bridge.parseBatch.mockImplementation(answer);

    await expect(parseBatch(values, STATISTIC)).resolves.toEqual(expected);
    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('[FeatureFlags] Kill-switch activated for:')
    );
    expect(getParserBridge).not.toHaveBeenCalled();
    expect(bridge.parseBatch).not.toHaveBeenCalled();
  });

  it('uses the worker again after switching from disabled back to auto', async () => {
    setFeatureOverride('workerParser', 'disabled');
    bridge.parseBatch.mockImplementation(answer);

    await expect(parseBatch(values, STATISTIC)).resolves.toEqual(expected);
    expect(bridge.parseBatch).not.toHaveBeenCalled();

    setFeatureOverride('workerParser', null);
    await expect(parseBatch(values, STATISTIC)).resolves.toEqual(expected);
    expect(getParserBridge).toHaveBeenCalled();
    expect(bridge.parseBatch).toHaveBeenCalled();
  });
});
