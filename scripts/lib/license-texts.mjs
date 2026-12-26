// Licence texts that must ship with the app. The build writes GENERATED_LICENSES for the npm
// packages bundled as JavaScript; the rest is kept next to the vendored files.
export const GENERATED_LICENSES = 'licenses.md';

export const LICENSE_TEXTS = [
  'vendor/cropper/LICENSE.txt',
  'vendor/dexie/NOTICE.txt',
  'vendor/fonts/Inter-LICENSE.txt',
  'vendor/fonts/JetBrainsMono-LICENSE.txt',
  'vendor/tailwindcss/LICENSE.txt',
  'vendor/tesseract/BUNDLED-LICENSES.txt',
  'vendor/tesseract/LICENSE.txt'
];

// Font Awesome states that the comment in its files is sufficient attribution.
const COMMENT_NOTICE = { file: 'vendor/fontawesome/css/all.css', text: '@fontawesome' };

const folderOf = (file) => file.split('/').slice(0, 2).join('/');

/**
 * @param {readonly string[]} files paths relative to dist/
 * @param {(file: string) => string} read content of a file that exists
 * @returns {string[]} one message for each missing text and each vendored folder nobody listed
 */
export function findLicenseProblems(files, read) {
  const present = new Set(files);
  const texts = [GENERATED_LICENSES, ...LICENSE_TEXTS]
    .filter((file) => !present.has(file) || read(file).trim() === '')
    .map((file) => `licence text missing or empty: ${file}`);
  const comment =
    present.has(COMMENT_NOTICE.file) && !read(COMMENT_NOTICE.file).includes(COMMENT_NOTICE.text)
      ? [`licence comment missing: ${COMMENT_NOTICE.file}`]
      : [];
  const known = new Set([...LICENSE_TEXTS, COMMENT_NOTICE.file].map(folderOf));
  const folders = new Set(files.filter((file) => /^vendor\/[^/]+\//u.test(file)).map(folderOf));
  const unlisted = [...folders]
    .filter((folder) => !known.has(folder))
    .map((folder) => `no licence text listed in scripts/lib/license-texts.mjs for ${folder}`);
  return [...texts, ...comment, ...unlisted];
}
