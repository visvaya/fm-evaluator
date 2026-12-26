// Global augmentations for legacy scripts that attach to window.
import type { parseBatch } from '../parsing/workerParser';
import type { FileMetaHelper } from '../uploadMeta';

declare global {
  interface Window {
    addAudit?: (
      message: string,
      context?: Record<string, unknown>,
      level?: 'error' | 'info' | 'warn'
    ) => void;
    computeStructureHash: (headers: string[]) => string;
    fileMetaHelper?: FileMetaHelper;
    FormatVerificationModal: any;
    HeaderMappingModal: any;
    ModalQueue: any;
    persistUIState?: () => void;
    processor: any;
    scheduleTableRender?: () => void;
    setLanguage?: (lang: string) => void;
    showLanguageChoiceModal?: (detected: string, current: string) => void;
    WorkerParser?: { parseBatch: typeof parseBatch };
  }
}
