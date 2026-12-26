// Offers a reload when the entry script fails or the app never starts. A classic script, so it
// runs when the module graph does not load; index.html holds the texts in both languages.
{
  const START_LIMIT_MS = 30_000;

  const offerReload = () => {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', offerReload, { once: true });
      return;
    }
    const loading = document.querySelector('#app-loading');
    // The app has started, or the offer is already shown.
    if (!loading || loading.hidden) return;

    const language = navigator.language.toLowerCase().startsWith('pl') ? 'pl' : 'en';
    const panel = document.querySelector('#app-load-failed');
    for (const other of panel.querySelectorAll(`[lang]:not([lang="${language}"])`)) other.remove();
    loading.hidden = true;
    panel.hidden = false;
    panel.querySelector('#app-reload').addEventListener('click', () => window.location.reload());
  };

  window.addEventListener(
    'error',
    ({ target }) => {
      if (target instanceof HTMLScriptElement && target.type === 'module') offerReload();
    },
    true
  );
  setTimeout(offerReload, START_LIMIT_MS);
}
