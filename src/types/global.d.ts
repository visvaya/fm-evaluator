// Global augmentations for legacy scripts that attach to window.
declare global {
  interface Window {
    computeStructureHash: (headers: string[]) => string;
    ContextResolver: any;
    fileMetaHelper?: {
      isDuplicateOrClaim: (file: File) => Promise<boolean>;
      recordFile: (file: File, structureHash?: string) => Promise<void>;
      releaseClaim: (file: File) => void;
    };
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
