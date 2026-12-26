// public/vendor/tesseract is a hand copy, while Dependabot bumps the packages it comes from.
// This fails until the copy matches them again.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const VENDOR = path.join(ROOT, 'public/vendor/tesseract');
const PACKAGE_DIRECTORIES = ['node_modules/tesseract.js/dist', 'node_modules/tesseract.js-core'];

// Language models come from no package: https://github.com/tesseract-ocr/tessdata_fast, tag 4.1.0.
const TRAINEDDATA_SHA256 = {
  'langs/eng.traineddata': '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2',
  'langs/osd.traineddata': '9cf5d576fcc47564f11265841e5ca839001e7e6f38ff7f7aacf46d15a96b00ff',
  'langs/pol.traineddata': 'c4476cdbc0e33d898d32345122b7be1cbf85ace15f920f06c7714756e1ef79b2',
  'langs/por.traineddata': 'c4932b937207a9514b7514d518b931a99938c02a28a5a5a553f8599ed58b7deb'
};

const EXPECTED = [
  'tesseract-core.wasm',
  'tesseract-core.wasm.js',
  'tesseract.min.js',
  'worker.min.js'
];

const vendored = readdirSync(VENDOR, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(VENDOR, path.join(entry.parentPath, entry.name)))
  .map((file) => file.split(path.sep).join('/'));
// Licence texts are written for the app, not copied from a package.
const copies = vendored.filter((file) => !file.endsWith('.txt') && !file.endsWith('.traineddata'));

describe('public/vendor/tesseract', () => {
  it('holds every file the app loads', () => {
    expect(copies.toSorted()).toEqual(EXPECTED);
  });

  it.each(copies)('%s is the file the installed package ships', (file) => {
    const source = PACKAGE_DIRECTORIES.map((directory) => path.join(ROOT, directory, file)).find(
      (candidate) => existsSync(candidate)
    );

    expect(source, `no installed package holds ${file}`).toBeDefined();
    expect(
      readFileSync(path.join(VENDOR, file)).equals(readFileSync(source)),
      `${file} differs: copy it from ${path.relative(ROOT, source)}, then run pnpm run sri:update`
    ).toBe(true);
  });

  it('holds exactly the listed language models', () => {
    const models = vendored.filter((file) => file.endsWith('.traineddata'));
    const sums = models.map((file) => [
      file,
      createHash('sha256')
        .update(readFileSync(path.join(VENDOR, file)))
        .digest('hex')
    ]);

    expect(Object.fromEntries(sums)).toEqual(TRAINEDDATA_SHA256);
  });
});
