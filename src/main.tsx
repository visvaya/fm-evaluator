// Must run before any module that parses with Zod (strict CSP, ADR-004).
import './lib/zodConfig';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { init as loadCatalogs, t } from './i18n';
import '../styles.css';

const container = document.querySelector('#root');

if (!container) {
  console.error('[Main] Failed to find the root element');
  throw new Error('Failed to find the root element');
}

// How long the loading state stays before a reload is offered. A later answer still starts the app.
const CATALOG_WAIT_MS = 15_000;

function offerReload(): void {
  document.querySelector('#app-loading')?.setAttribute('hidden', '');
  document.querySelector('#app-load-failed')?.removeAttribute('hidden');
}

document.querySelector('#app-reload')?.addEventListener('click', () => window.location.reload());

// The app renders only with its catalogs, so no translation key is ever shown. The call does not
// reject: a catalog that failed to load shows as a key that stays untranslated.
const slow = setTimeout(offerReload, CATALOG_WAIT_MS);
await loadCatalogs();
clearTimeout(slow);

if (t('app_name') === 'app_name') {
  offerReload();
} else {
  createRoot(container).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );
}
