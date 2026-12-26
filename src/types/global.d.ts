// Global augmentations for legacy scripts that attach to window.
import type { createLanguageConfigLoader } from '../config/languageConfigLoader';
import type { smartHeaderMapper } from '../mapping/smartHeaderMapper';
import type { formatInspector } from '../parsing/formatInspector';
import type { parseBatch } from '../parsing/workerParser';
import type { SchemaRegistry } from '../schema/schemaRegistry';
import type { FileMetaHelper } from '../uploadMeta';

declare global {
  interface Window {
    addAudit?: (
      message: string,
      context?: Record<string, unknown>,
      level?: 'error' | 'info' | 'warn'
    ) => void;
    computeStructureHash: (headers: string[]) => string;
    createLanguageConfigLoader: typeof createLanguageConfigLoader;
    fileMetaHelper?: FileMetaHelper;
    formatInspector: typeof formatInspector;
    FormatVerificationModal: any;
    HeaderMappingModal: any;
    ModalQueue: any;
    persistUIState?: () => void;
    processor: any;
    scheduleTableRender?: () => void;
    schemaRegistry: SchemaRegistry;
    setLanguage?: (lang: string) => void;
    showLanguageChoiceModal?: (detected: string, current: string) => void;
    smartHeaderMapper: typeof smartHeaderMapper;
    WorkerParser?: { parseBatch: typeof parseBatch };
  }
}
