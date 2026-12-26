/* eslint-disable fp/no-let, fp/no-mutation, regexp/no-obscure-range, regexp/no-dupe-disjunctions, sonarjs/regex-complexity -- Extracted legacy normalization keeps the existing regex-heavy behavior intact. */

import { IMPORT_LIMITS } from '@/config/importLimits';

const ROMAN_LEVELS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'] as const;

export function normalizeLeagueNameForGrouping(leagueName: string): string {
  if (!leagueName) return '';

  let normalized = leagueName.trim();
  // No real league name is this long; the patterns below are super-linear on such input.
  if (normalized.length > IMPORT_LIMITS.leagueNameLengthChars) {
    return collapseWhitespace(normalized);
  }

  // Bracketed notes go first: the dash patterns below would cut a name such as
  // "(kujawsko-pomorska I)" in the middle and leave the bracket open.
  const parenPattern =
    /(?:(?<!\s)\s+)?\([^)]*(grupa|group|groupe|grupo|série|serie|zone|zona|łódzka|wielkopolska|małopolska|śląska|mazowiecka|pomorska|zachodniopomorska|warmińsko-mazurska|podkarpacka|świętokrzyska|lubelska|dolnoslaska|podlaska|kujawsko-pomorska|lubuskie|opolskie|zachód|zachod|slaska|slaska 2)[^)]*\)/gi;
  normalized = normalized.replaceAll(parenPattern, '');

  // The two region names the patterns here lack, as a bracketed note or after a dash.
  normalized = normalized.replaceAll(/\([^()]*\)/g, (note) =>
    /opolska|lubuska/i.test(note) ? '' : note
  );
  const regionStart = normalized.search(/-\s*(?:opolska|lubuska)/i);
  if (regionStart !== -1) normalized = normalized.slice(0, regionStart);

  const afPatternInName = /(?:(?<!\s)\s+)?-\s*AF\s[A-ZÀ-ÿ\s]+/i;
  normalized = normalized.replace(afPatternInName, '');

  const groupPattern =
    /(?:(?<!\s)\s+)?-\s*(grupa|group|série|serie|zone|zona|gr\.|strefa|groupe|grupo|grupo)\s*[0-9A-Z].*$/i;
  normalized = normalized.replace(groupPattern, '');

  const polishRegionPattern =
    /(?:(?<!\s)\s+)?-\s*(łódzka|wielkopolska|małopolska|śląska|mazowiecka|pomorska|zachodniopomorska|warmińsko-mazurska|podkarpacka|świętokrzyska|lubelska|dolnośląska|podlaska|kujawsko-pomorska|lubuskie|opolskie|zachodniopomorskie|wielkopolskie|mazowieckie|łódzkie|śląskie|małopolskie|pomorskie|warmińsko-mazurskie|podkarpackie|świętokrzyskie|lubelskie|dolnośląskie|podlaskie|kujawsko-pomorskie|lubuskie|opolskie).*$/i;
  normalized = normalized.replace(polishRegionPattern, '');

  const seriePattern = /(?<!\s)\s+(Série|Serie|Series)\s+[A-Z0-9]+$/i;
  normalized = normalized.replace(seriePattern, '');

  const afPattern = /^AF\s[A-ZÀ-ÿ\s]+/i;
  if (afPattern.test(normalized)) {
    normalized = 'Divisões Regionais';
  }

  // One Polish tier is written both as "4. Liga" and as "IV Liga".
  normalized = normalized.replace(
    /^(Polska\s+)([1-9])\.(?=\s+Liga\b)/i,
    (match, country: string, level: string) => {
      const roman = ROMAN_LEVELS[Number(level) - 1];
      return roman === undefined ? match : `${country}${roman}`;
    }
  );

  return collapseWhitespace(normalized);
}

function collapseWhitespace(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}
