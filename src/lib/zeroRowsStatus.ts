import { t } from '@/lib/i18nBridge';

const KEY = 'analysis_zero_rows_fallback';

/** The status of an analysis that ranks nobody, so the imported table stays. */
export function zeroRowsStatus(count: number, position: string) {
  const message = t(KEY, 'ui', { count, position });

  return {
    kind: 'info' as const,
    message:
      message === KEY
        ? `Imported ${count} player rows. Analysis for ${position} returned 0 rows, so the imported table is shown.`
        : message
  };
}
