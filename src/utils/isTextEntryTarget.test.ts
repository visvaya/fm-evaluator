// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { isTextEntryTarget } from './isTextEntryTarget';

describe('isTextEntryTarget', () => {
  it.each([
    ['<input>', true],
    ['<input type="number">', true],
    ['<input type="search">', true],
    ['<textarea></textarea>', true],
    ['<div role="textbox"></div>', true],
    ['<input type="checkbox">', false],
    ['<input type="radio">', false],
    ['<input type="button">', false],
    ['<button></button>', false]
  ])('%s: %s', (markup, expected) => {
    document.body.innerHTML = markup;

    expect(isTextEntryTarget(document.body.firstElementChild)).toBe(expected);
  });
});
