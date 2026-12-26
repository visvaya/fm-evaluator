import type { useUiText } from '@/hooks/useUiText';

/**
 * A sentence with a number in it. The catalogs hold one key per plural form: `_one`, `_few` and
 * `_many` (English words "few" like "many"). `plural_locale` names the rules of the catalog in use,
 * so English fallback text is never counted by the Polish rules.
 */
export function translateCount(
  t: ReturnType<typeof useUiText>,
  key: string,
  count: number,
  params: Readonly<Record<string, number | string>> = {}
): string {
  const locale = t('plural_locale') === 'pl' ? 'pl' : 'en';
  const category = new Intl.PluralRules(locale).select(count);
  const form = category === 'one' || category === 'few' ? category : 'many';
  return t(`${key}_${form}`, 'ui', { count, ...params });
}
