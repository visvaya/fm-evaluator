/* eslint-disable sonarjs/cognitive-complexity -- one branch per decimal format keeps parsing readable */

import { splitUnit } from '../parsing/moneyUnits';

// A dot that closes an abbreviation ("tys.", "kr.") belongs to the word, not to the number.
const ABBREVIATION_DOT = /(?<=\p{L})\./gu;

export function parseNumber(str: unknown): null | number {
  if (!str) return null;
  let s = String(str).trim();
  if (s === '' || s === '-') return null;

  const { multiplier } = splitUnit(s);
  s = s.replaceAll(ABBREVIATION_DOT, '');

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
