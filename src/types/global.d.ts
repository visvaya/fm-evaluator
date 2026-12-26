// Global augmentations for legacy scripts that attach to window.
import type { SchemaRegistry } from '../schema/schemaRegistry';
import type { FileMetaHelper } from '../uploadMeta';

declare global {
  interface Window {
    computeStructureHash: (headers: string[]) => string;
    ContextResolver: any;
    fileMetaHelper?: FileMetaHelper;
    FormatInspector: any;
    FormatVerificationModal: any;
    HeaderMappingModal: any;
    ModalQueue: any;
    persistUIState?: () => void;
    processor: any;
    scheduleTableRender?: () => void;
    schemaRegistry: SchemaRegistry;
    SmartHeaderMapper: any;
  }
}
