// Must run before any module that parses with Zod (strict CSP, ADR-004).
import './lib/zodConfig';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { init as loadCatalogs } from './i18n';
import '../styles.css';

const container = document.querySelector('#root');

if (!container) {
  console.error('[Main] Failed to find the root element');
  throw new Error('Failed to find the root element');
}

const root = createRoot(container);

// The shell renders only once the catalogs are there, so no translation key is ever shown. The
// call does not reject: without catalogs the app still starts.
await loadCatalogs();

root.render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
