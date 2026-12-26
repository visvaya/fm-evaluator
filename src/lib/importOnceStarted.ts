import { handleFiles } from '../data/handleFiles';
import { useTableStore } from '../store/useTableStore';

import { t } from './i18nBridge';

// How long a file waits for the app to start before the user is told. A blocked database never
// answers, so without a limit the file would stay on "processing".
const APP_START_WAIT_MS = 30_000;

function waitForStart(starting: Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(t('import_app_not_ready', 'ui'))),
      APP_START_WAIT_MS
    );
    void starting.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Imports files that may arrive before the app has started; every failure ends in the status. */
export async function importOnceStarted(start: () => Promise<void>, files: File[]): Promise<void> {
  try {
    // The files are read with the schemas, settings and mappings the start brings.
    await waitForStart(start());
    await handleFiles(files);
  } catch (error) {
    console.error('[Import] File import failed:', error);
    useTableStore.getState().setImportStatus({
      canRetry: false,
      details: [error instanceof Error ? error.message : String(error)],
      kind: 'error',
      message: t('file_processing_failed', 'ui')
    });
  }
}
