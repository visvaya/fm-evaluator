// The unit written after a money amount, for every reader of exported text.

const THOUSAND = 1000;
const MILLION = 1_000_000;
const BILLION = 1_000_000_000;

// Whole words in lower case, without their closing dot. A language config overrides them
// (Spanish "m" is a thousand).
const UNIT_WORDS = new Map<string, number>([
  ...['k', 't', 'tn', 'tys', 'tsd', 'tusen', 'tusind', 'mil', 'mila', 'bin', 'тыс', 'χ', 'χιλ'].map(
    (word) => [word, THOUSAND] as const
  ),
  ...['m', 'mn', 'mln', 'mio', 'mill', 'млн'].map((word) => [word, MILLION] as const),
  ...['b', 'bn', 'mld', 'mrd', 'md', 'mia', 'млрд'].map((word) => [word, BILLION] as const)
]);

// Han and Hangul units are one character, written straight against what follows ("10万円").
const UNSPACED_UNITS = new Map([
  ['千', THOUSAND],
  ['万', 10_000],
  ['만', 10_000]
]);

// A currency written in letters may follow its unit without a space ("250Mkr", "450KFt").
const CURRENCY_ENDING = /(?:zł|kr|kč|chf|lei|ft|pln|eur|usd|gbp)$/iu;
// Spaces and currency signs may stand between the number and its unit.
const BEFORE_UNIT = /^[\s€$£¥]+/u;
// One script only, so that a currency in another one ("M円") stays apart.
const WORD = /^(?:\p{Script=Latin}+|\p{Script=Cyrillic}+|\p{Script=Greek}+)/u;

type LanguageUnits = Readonly<Record<string, number>>;

function valueOf(word: string, languageUnits: LanguageUnits): null | number {
  for (const key of [word, `${word}.`]) {
    if (Object.hasOwn(languageUnits, key)) return languageUnits[key] ?? null;
  }
  return UNIT_WORDS.get(word.toLowerCase()) ?? null;
}

function lastDigitEnd(text: string): number {
  for (let end = text.length; end > 0; end -= 1) {
    if (/\d/.test(text.charAt(end - 1))) return end;
  }
  return 0;
}

/**
 * The value of the unit at the start of `text`, the part that follows a number; null when there
 * is none. Only a whole word counts, so a currency code ("MXN") is never a unit.
 */
export function unitAt(text: string, languageUnits: LanguageUnits = {}): null | number {
  const rest = text.replace(BEFORE_UNIT, '');
  const first = rest.charAt(0);
  if (UNSPACED_UNITS.has(first)) return languageUnits[first] ?? UNSPACED_UNITS.get(first) ?? null;
  const word = WORD.exec(rest)?.[0] ?? '';
  return valueOf(word, languageUnits) ?? valueOf(word.replace(CURRENCY_ENDING, ''), languageUnits);
}

/** Splits an amount after its last digit and reads the unit there. */
export function splitUnit(
  text: string,
  languageUnits?: LanguageUnits
): { multiplier: number; number: string } {
  const end = lastDigitEnd(text);
  return {
    multiplier: unitAt(text.slice(end), languageUnits) ?? 1,
    number: text.slice(0, end)
  };
}
