import { isFeatureEnabled } from '@/config/featureFlags';
import {
  appendDiagnosticsLog,
  getCurrentProfileReport
} from '@/features/diagnostics/runtimeDiagnostics';
import { getParserBridge, type ParserBridge } from '@/workerBridge/parserBridge';

let parserBridge: null | ParserBridge = null;
const initializedBridges = new WeakSet<ParserBridge>();
let parserTeardownBound = false;

// A worker error or a timed-out parse leaves the bridge in 'error'. Restart it shortly after,
// unless a later parse recovered. Only a worker that finished its init is restarted: a second
// init beside a pending one would orphan the worker that one creates.
async function restartFailedParserWorker(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  if (parserBridge?.getState() !== 'error' || !initializedBridges.has(parserBridge)) return;
  appendDiagnosticsLog('Parser worker failed - restarting');
  teardownParserWorker();
  await initParserWorker();
}

function bindParserWorkerTeardown() {
  if (parserTeardownBound) return;

  const cleanup = () => {
    teardownParserWorker();
  };

  window.addEventListener('beforeunload', cleanup);
  window.addEventListener('pagehide', cleanup);
  parserTeardownBound = true;
}

export async function initParserWorker(): Promise<void> {
  if (parserBridge) return;

  if (!isFeatureEnabled('workerParser')) {
    console.log('[ParserWorker] Worker parser disabled by feature flag');
    return;
  }

  const profile = getCurrentProfileReport();
  if (profile?.profile === 'ts-only') {
    console.log('[ParserWorker] Skipping worker init in ts-only mode');
    return;
  }

  try {
    parserBridge = getParserBridge({
      onError: (error) => {
        console.error('[ParserWorker] Error:', error);
      },
      onStateChange: (state) => {
        console.log('[ParserWorker] State:', state);
        if (state === 'error') {
          void restartFailedParserWorker();
        }
      },
      timeout: 30000
    });
    await parserBridge.init();
    initializedBridges.add(parserBridge);

    (window as any).parserBridge = parserBridge;
    bindParserWorkerTeardown();
    console.log('[ParserWorker] Initialized');
  } catch (error) {
    console.warn('[ParserWorker] Failed to init, falling back to main thread:', error);
    parserBridge = null;
  }
}

export function teardownParserWorker(): void {
  if (parserBridge) {
    initializedBridges.delete(parserBridge);
    parserBridge.terminate();
    parserBridge = null;
  }
  (window as any).parserBridge = undefined;
}
