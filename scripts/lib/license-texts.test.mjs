import { describe, expect, it } from 'vitest';

import { findLicenseProblems, GENERATED_LICENSES, LICENSE_TEXTS } from './license-texts.mjs';

const ICONS = 'vendor/fontawesome/css/all.css';
const complete = [GENERATED_LICENSES, ...LICENSE_TEXTS, ICONS, 'vendor/fonts.css'];
const read = () => 'Font Awesome Free by @fontawesome';

describe('findLicenseProblems', () => {
  it('accepts a build with every text', () => {
    expect(findLicenseProblems(complete, read)).toEqual([]);
  });

  it.each([GENERATED_LICENSES, ...LICENSE_TEXTS])('reports a missing %s', (missing) => {
    const files = complete.filter((file) => file !== missing);
    expect(findLicenseProblems(files, read)).toEqual([`licence text missing or empty: ${missing}`]);
  });

  it('reports a vendored folder without a listed licence', () => {
    expect(findLicenseProblems([...complete, 'vendor/new/lib.js'], read)).toEqual([
      'no licence text listed in scripts/lib/license-texts.mjs for vendor/new'
    ]);
  });

  it('reports a removed Font Awesome comment and an empty text', () => {
    const emptied = (file) => (file === ICONS || file === LICENSE_TEXTS[0] ? '' : 'text');
    expect(findLicenseProblems(complete, emptied)).toEqual([
      `licence text missing or empty: ${LICENSE_TEXTS[0]}`,
      `licence comment missing: ${ICONS}`
    ]);
  });
});
