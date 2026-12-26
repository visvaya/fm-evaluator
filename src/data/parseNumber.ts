/* eslint-disable sonarjs/cognitive-complexity */

// A dot that closes an abbreviation ("tys.", "kr.") belongs to the word, not to the number.
const ABBREVIATION_DOT = /(?<=\p{L})\./gu;
// Currencies written in letters, which may follow a suffix without a space ("250Mkr").
export const LETTER_CURRENCY = /zł|kr|kč|chf|lei|r\$/giu;
// A suffix is a word of its own right after the number, never the start of another word.
const MILLIONS = /\d\s*(?:mln|mil|m)(?!\p{L})/iu;
// Read in the text as written: stripUnitWords joins "mln" to the word after it ("1,5MPLN").
const WRITTEN_MILLIONS = /\d\s*mln(?!\p{L})/iu;
const THOUSANDS = /\d\s*(?:tys|k)(?!\p{L})/iu;

function suffixMultiplier(written: string, stripped: string): number {
  const words = stripped.replaceAll(LETTER_CURRENCY, ' ');
  if (WRITTEN_MILLIONS.test(written) || MILLIONS.test(words)) return 1_000_000;
  return THOUSANDS.test(words) ? 1000 : 1;
}

export function parseNumber(str: unknown): null | number {
  if (!str) return null;
  let s = String(str).trim();
  if (s === '' || s === '-') return null;

  const stripped = stripUnitWords(s).replaceAll(ABBREVIATION_DOT, '');
  const multiplier = suffixMultiplier(s, stripped);
  s = stripped;

  let clean = s.replaceAll(/[^\d,.-]/g, '').trim();
  if (clean === '' || clean === '-') return null;

  if (clean.includes(',') && !clean.includes('.')) {
    const parts = clean.split(',');
    if (parts.length === 2) {
      clean =
        parts[1].length === 3 && multiplier === 1
          ? clean.replaceAll(',', '')
          : clean.replace(',', '.');
    } else {
      clean = clean.replaceAll(',', '');
    }
  } else if (clean.includes('.') && !clean.includes(',')) {
    const parts = clean.split('.');
    if (parts.length === 2) {
      if (parts[1].length === 3 && multiplier === 1 && parts[0].length > 3) {
        clean = clean.replaceAll('.', '');
      }
    } else {
      clean = clean.replaceAll('.', '');
    }
  } else if (clean.includes(',') && clean.includes('.')) {
    const lastComma = clean.lastIndexOf(',');
    const lastDot = clean.lastIndexOf('.');
    clean =
      lastComma > lastDot ? clean.replaceAll('.', '').replace(',', '.') : clean.replaceAll(',', '');
  }

  const num = parseFloat(clean);
  if (isNaN(num)) return null;
  return num * multiplier;
}

/**
 * Removes distance units, the euro sign and wage periods, and shortens "mln" to "M".
 *
 * Leading whitespace is matched as `(?:(?<!\s)\s+)?`, so it can only start where a whitespace
 * run starts. A plain `\s*` made a global replace retry from every position of a long run and
 * scan the rest of the run each time (quadratic time); a match from inside a run reaches the
 * same text as one from its start, so the result does not change.
 */
function stripUnitWords(text: string): string {
  const withoutDistance = text
    .replaceAll(/(?:(?<!\s)\s+)?km\s*/gi, '')
    .replaceAll(/(?:(?<!\s)\s+)?cm\s*/gi, '')
    .replaceAll(/(?:(?<!\s)\s+)?mm\s*/gi, '')
    .replaceAll(/\b(m)\b/gi, '')
    .trim();
  return withoutDistance
    .replaceAll('€', '')
    .replaceAll(/(?:(?<!\s)\s+)?p\/[aw]/gi, '')
    .replaceAll(/(?:(?<!\s)\s+)?mln\s*/gi, 'M')
    .trim();
}
