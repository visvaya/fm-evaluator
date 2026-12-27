const TABLE_LIMIT_CODE = 'import-table-limit' as const;

interface ImportTableLimitError extends Error {
  readonly code: typeof TABLE_LIMIT_CODE;
}

/**
 * Raised when an import is refused because the table exceeds the row or column limit. Retrying
 * the same file cannot succeed, so the batch result separates it from retryable parse failures.
 */
export function createImportTableLimitError(message: string): ImportTableLimitError {
  return Object.assign(new Error(message), { code: TABLE_LIMIT_CODE });
}

export function isImportTableLimitError(error: unknown): error is ImportTableLimitError {
  return error instanceof Error && 'code' in error && error.code === TABLE_LIMIT_CODE;
}

const CANCELLED_CODE = 'import-cancelled' as const;

/** Raised when the user cancels all remaining files in a dialog; the batch stops there. */
export function createImportCancelledError(): Error {
  return Object.assign(new Error('Import cancelled by the user'), {
    code: CANCELLED_CODE
  });
}

export function isImportCancelledError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === CANCELLED_CODE;
}
