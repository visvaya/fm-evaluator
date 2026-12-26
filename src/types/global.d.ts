// Global augmentations for legacy scripts that attach to window.
import type { smartHeaderMapper } from '../mapping/smartHeaderMapper';
import type { formatInspector } from '../parsing/formatInspector';
import type { parseBatch } from '../parsing/workerParser';
import type { SchemaRegistry } from '../schema/schemaRegistry';
import type { FileMetaHelper } from '../uploadMeta';

declare global {
  interface Window {
    computeStructureHash: (headers: string[]) => string;
    fileMetaHelper?: FileMetaHelper;
    formatInspector: typeof formatInspector;
    FormatVerificationModal: any;
    HeaderMappingModal: any;
    ModalQueue: any;
    persistUIState?: () => void;
    processor: any;
    scheduleTableRender?: () => void;
    schemaRegistry: SchemaRegistry;
    smartHeaderMapper: typeof smartHeaderMapper;
    WorkerParser?: { parseBatch: typeof parseBatch };
  }
}
