/**
 * Upper bounds for imported text. Real exports and settings files stay far below them (the longest
 * cell in the available exports had about 100 characters, measured 2026-11-08); the bounds keep
 * the work of the text helpers that run on every value small, whatever the input. The cell bound
 * is a sanity limit: every cut cell is counted and reported to the user after the import.
 *
 * The file, row and column bounds reject an oversized import before its rows are read or its
 * headers are mapped. Measured on 2026-12-19: the largest export in the local sample was
 * 15,115,280 bytes with 7,746 data rows, the largest language export was about 9.1 MB and a
 * typical export was about 2.6 MB with 1,256 rows. The widest export in the local sample had 178
 * columns, measured 2026-12-26. 32 MiB and 50,000 rows leave room for larger exports while keeping
 * the work per import bounded, and 1,000 columns keep header mapping bounded. The size bound is
 * checked before hashing and reading the file, and still applies when duplicate checks are
 * bypassed.
 */
export const IMPORT_LIMITS = {
  cellTextLengthChars: 10_000,
  importColumnCount: 1000,
  importFileSizeBytes: 32 * 1024 * 1024,
  importRowCount: 50_000,
  leagueNameLengthChars: 200,
  pastedLineLengthChars: 300
} as const;
