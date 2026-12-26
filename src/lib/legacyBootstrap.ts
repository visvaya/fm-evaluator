import '../parsing/workerParser';
import '../storage/db';
import '../storage/state';
import { initializeLegacyRuntimeBridge } from './legacyRuntimeBridge';

let bootstrapPromise: null | Promise<void> = null;

export function initializeLegacyBootstrap(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      await initializeLegacyRuntimeBridge();
    })();
  }

  return bootstrapPromise;
}
