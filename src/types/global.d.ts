// Global augmentations for legacy scripts that attach to window.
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
    SchemaRegistry: any;
    SmartHeaderMapper: any;
  }
}
