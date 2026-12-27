import {
  applyServiceWorkerUpdate,
  useDiagnosticsStore
} from '@/features/diagnostics/runtimeDiagnostics';
import { useUiText } from '@/hooks/useUiText';
import { useTableStore } from '@/store/useTableStore';

/** Tells the user about a downloaded update and activates it only when they click Refresh. */
export function ServiceWorkerUpdateNotice() {
  const t = useUiText();
  const state = useDiagnosticsStore((store) => store.serviceWorkerUpdate);
  const hasPlayers = useTableStore((store) => store.data.length > 0);
  // The same state App.tsx uses for the loading overlay, including an open import dialog.
  const importing = useTableStore(
    (store) => store.isAnalyzing || store.importStatus.kind === 'processing'
  );

  const text =
    state === 'ready'
      ? t(hasPlayers ? 'sw_update_ready_players' : 'sw_update_ready')
      : state === 'applying'
        ? t('sw_update_activating')
        : state === 'updated-elsewhere'
          ? t(hasPlayers ? 'sw_update_updated_elsewhere_players' : 'sw_update_updated_elsewhere')
          : null;
  const showButton = state === 'ready' || state === 'updated-elsewhere';

  const refresh = (button: HTMLButtonElement) => {
    // The button is about to go; without this, focus falls back to the body.
    button.closest('main')?.focus();
    if (state === 'updated-elsewhere') {
      window.location.reload();
      return;
    }
    void applyServiceWorkerUpdate();
  };

  // The live region stays mounted: only text added to an existing region is announced.
  return (
    <output id="service-worker-update-notice" className="block">
      {text === null ? null : (
        <div className="mx-6 mt-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/80 px-4 py-3 text-sm text-text-primary">
          <span>{text}</span>
          {showButton ? (
            <button
              id="sw-update-refresh"
              type="button"
              className="shrink-0 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
              disabled={importing}
              onClick={(event) => refresh(event.currentTarget)}
            >
              {t('sw_update_refresh')}
            </button>
          ) : null}
        </div>
      )}
    </output>
  );
}
