const ROW_LIMIT_CODE = 'import-row-limit' as const;

interface ImportRowLimitError extends Error {
  readonly code: typeof ROW_LIMIT_CODE;
}

/**
 * Raised when an import is refused because the table exceeds the row limit. Retrying the same
 * file cannot succeed, so the batch result separates it from retryable parse failures.
 */
export function createImportRowLimitError(message: string): ImportRowLimitError {
  return Object.assign(new Error(message), { code: ROW_LIMIT_CODE });
}

export function isImportRowLimitError(error: unknown): error is ImportRowLimitError {
  return error instanceof Error && 'code' in error && error.code === ROW_LIMIT_CODE;
}
