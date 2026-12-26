import { useCallback } from 'react';

import { handleFiles } from '../data/handleFiles';
import { runAnalysis as runImportedAnalysis } from '../lib/analysisService';
import { t as i18nT, getCurrentLanguage } from '../lib/i18nBridge';
import { initializeLegacyBootstrap } from '../lib/legacyBootstrap';
import { useTableStore } from '../store/useTableStore';

const UI_MESSAGE_FALLBACKS = {
  analysis_zero_rows_fallback:
    'Imported {count} player rows. Analysis for {position} returned 0 rows, so the imported table is shown.',
  analysis_failed: 'Analysis failed.',
  analysis_in_progress: 'Analyzing {position} with {engine}...',
  analysis_rendered_rows: 'Rendered {count} player rows.',
  file_processing_failed: 'File processing failed.',
  processing_files: 'Processing {count} file{plural}...'
} as const;

function formatFallbackMessage(
  template: string,
  params: Record<string, number | string> = {}
): string {
  return template.replaceAll(/\{(\w+)\}/g, (_match, key: string) => String(params[key] ?? ''));
}

function t(key: string, params?: Record<string, number | string>): string {
  const translated = i18nT(key, 'ui', params);
  if (translated !== key) {
    return translated;
  }

  return formatFallbackMessage(
    UI_MESSAGE_FALLBACKS[key as keyof typeof UI_MESSAGE_FALLBACKS] ?? key,
    params
  );
}

export const useDataBoundary = () => {
  const {
    bootstrap,
    currentEngine,
    currentPosition,
    importStatus,
    isAnalyzing,
    setAnalyzing,
    setImportStatus
  } = useTableStore();
  const processingPlural = getCurrentLanguage() === 'pl' ? 'ów' : 's';

  const runAnalysis = useCallback(
    (engine: string, position: string) => {
      if (!bootstrap.ready || !position) {
        return;
      }

      setAnalyzing(true);
      setImportStatus({
        canRetry: false,
        details: [],
        kind: 'processing',
        message: t('analysis_in_progress', { engine, position })
      });

      try {
        const { length } = runImportedAnalysis(engine, position);
        setImportStatus({
          canRetry: false,
          details: [],
          ...(length > 0
            ? { kind: 'success', message: t('analysis_rendered_rows', { count: length }) }
            : {
                kind: 'info',
                message: t('analysis_zero_rows_fallback', {
                  count: useTableStore.getState().data.length,
                  position
                })
              })
        });
      } catch (error) {
        console.error('[DataBoundary] Analysis failed:', error);
        setImportStatus({
          canRetry: false,
          details: [error instanceof Error ? error.message : String(error)],
          kind: 'error',
          message: t('analysis_failed')
        });
      } finally {
        setAnalyzing(false);
      }
    },
    [bootstrap.ready, setAnalyzing, setImportStatus]
  );

  const processFiles = useCallback(
    async (files: File[] | FileList) => {
      // Copied first: a drop event and a file input both empty their list while the import waits.
      const selected = [...files];
      setImportStatus({
        canRetry: false,
        details: [],
        kind: 'processing',
        message: t('processing_files', {
          count: selected.length,
          plural: selected.length === 1 ? '' : processingPlural
        })
      });

      try {
        // A file can arrive before the schemas, settings and mappings it is read with are there.
        await initializeLegacyBootstrap();
        await handleFiles(selected);
      } catch (error) {
        console.error('[DataBoundary] handleFiles failed:', error);
        setImportStatus({
          canRetry: false,
          details: [error instanceof Error ? error.message : String(error)],
          kind: 'error',
          message: t('file_processing_failed')
        });
      }
    },
    [processingPlural, setImportStatus]
  );

  return {
    isProcessing: isAnalyzing || importStatus.kind === 'processing',
    processFiles,
    runAnalysis,
    selectedEngine: currentEngine,
    selectedPosition: currentPosition
  };
};
