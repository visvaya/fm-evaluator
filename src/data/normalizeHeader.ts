/** A header in one Unicode form with single spaces; anything but text is returned as it is. */
export function normalizeHeader(header: string): string;
export function normalizeHeader(header: unknown): unknown;
export function normalizeHeader(header: unknown): unknown {
  if (!header || typeof header !== 'string') return header;
  return header.normalize('NFC').replaceAll(/\s+/g, ' ').trim();
}
