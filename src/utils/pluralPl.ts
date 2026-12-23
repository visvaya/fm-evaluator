const POLISH_PLURALS = new Intl.PluralRules('pl');

/** The Polish word form that follows `count`: 1 liga, 2 ligi, 5 lig. */
export function pluralPl(count: number, one: string, few: string, many: string): string {
  const category = POLISH_PLURALS.select(count);
  if (category === 'one') {
    return one;
  }

  return category === 'few' ? few : many;
}
