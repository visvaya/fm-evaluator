// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const appendDiagnosticsLog = vi.fn();
const getCurrentProfileReport = vi.fn();
const isFeatureEnabled = vi.fn();
const getParserBridge = vi.fn<(options: { onStateChange: (state: string) => void }) => unknown>();

vi.mock('@/features/diagnostics/runtimeDiagnostics', () => ({
  appendDiagnosticsLog,
  getCurrentProfileReport
}));

vi.mock('@/config/featureFlags', () => ({
  isFeatureEnabled
}));

vi.mock('@/workerBridge/parserBridge', () => ({
  getParserBridge
}));

function mockBridge() {
  const bridge = {
    getState: vi.fn(() => 'idle'),
    init: vi.fn<() => Promise<void>>().mockResolvedValue(),
    terminate: vi.fn()
  };
  getParserBridge.mockReturnValue(bridge);
  return bridge;
}

describe('parserRuntime', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    (window as any).parserBridge = undefined;
    getCurrentProfileReport.mockReturnValue({ profile: 'full' });
    isFeatureEnabled.mockReturnValue(true);
  });

  it('skips init when worker parser feature is disabled', async () => {
    isFeatureEnabled.mockReturnValue(false);

    const { initParserWorker } = await import('./parserRuntime');

    await initParserWorker();

    expect(getParserBridge).not.toHaveBeenCalled();
  });

  it('skips init in ts-only profile', async () => {
    getCurrentProfileReport.mockReturnValue({ profile: 'ts-only' });

    const { initParserWorker } = await import('./parserRuntime');

    await initParserWorker();

    expect(getParserBridge).not.toHaveBeenCalled();
  });

  it('initializes the parser bridge and its window binding', async () => {
    const bridge = mockBridge();

    const { initParserWorker, teardownParserWorker } = await import('./parserRuntime');

    await initParserWorker();

    expect(bridge.init).toHaveBeenCalledOnce();
    expect((window as any).parserBridge).toBe(bridge);

    teardownParserWorker();
    expect(bridge.terminate).toHaveBeenCalledOnce();
    expect((window as any).parserBridge).toBeUndefined();
  });

  it.each([
    ['restarts a worker that stays failed', 'error', 2],
    ['leaves a worker that recovered in the meantime', 'idle', 1]
  ])('%s', async (_name, stateAfterDelay, inits) => {
    vi.useFakeTimers();
    const bridge = mockBridge();

    const { initParserWorker } = await import('./parserRuntime');
    await initParserWorker();
    bridge.getState.mockReturnValue(stateAfterDelay);
    getParserBridge.mock.calls[0]?.[0].onStateChange('error');
    await vi.advanceTimersByTimeAsync(1000);

    expect(bridge.init).toHaveBeenCalledTimes(inits);
    vi.useRealTimers();
  });

  it('does not restart a worker whose first init is still pending', async () => {
    vi.useFakeTimers();
    const bridge = mockBridge();
    bridge.init.mockReturnValue(new Promise<void>(() => undefined));

    const { initParserWorker } = await import('./parserRuntime');
    void initParserWorker();
    bridge.getState.mockReturnValue('error');
    getParserBridge.mock.calls[0]?.[0].onStateChange('error');
    await vi.advanceTimersByTimeAsync(1000);

    expect(bridge.terminate).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
