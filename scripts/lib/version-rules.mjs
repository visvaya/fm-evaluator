// The app version, as pure functions. One number, `version` in package.json, names the release.
// A pull request that changes the shipped app moves it by the step its title names; any other
// leaves it. Whether the app changes is decided by building it (app-builds.mjs).

const VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;
const TITLE_PATTERN = /^([a-z]+)(?:\([^()]+\))?(!)?: \S/;
// Two spaces: only the top-level field, never a "version" inside another object.
const VERSION_LINE = /^ {2}"version": "[^"]*"/m;

/**
 * The next version after a change with this title: `!` moves the first number (the middle one
 * before 1.0), `feat` the middle one, every other type the last one.
 * @param {string} version
 * @param {string} title a Conventional Commits title
 * @returns {string}
 */
export function nextVersion(version, title) {
  const numbers = VERSION_PATTERN.exec(version);
  if (!numbers) throw new Error(`not an x.y.z version: ${JSON.stringify(version)}`);
  const parsedTitle = TITLE_PATTERN.exec(title);
  if (!parsedTitle) throw new Error(`not a Conventional Commits title: ${JSON.stringify(title)}`);
  const [major, minor, patch] = numbers.slice(1).map(Number);
  const [, type, breaking] = parsedTitle;
  if (breaking && major > 0) return `${major + 1}.0.0`;
  if (breaking || type === 'feat') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/**
 * The text of package.json with another version and every other byte kept.
 * @param {string} packageText
 * @param {string} version
 * @returns {string}
 */
export function withVersion(packageText, version) {
  if (!VERSION_LINE.test(packageText)) throw new Error('package.json has no "version" line');
  return packageText.replace(VERSION_LINE, `  "version": "${version}"`);
}

/**
 * What is wrong with the version of a change, or null.
 * @param {{ appChanged: boolean, base: string, head: string, title: string }} change
 * @returns {string | null}
 */
export function findVersionProblem({ appChanged, base, head, title }) {
  const expected = appChanged ? nextVersion(base, title) : base;
  if (head === expected) return null;
  const reason = appChanged ? 'the shipped app changed' : 'the shipped app did not change';
  return `${reason}, so package.json must say ${expected} (base ${base}), not ${head}: fetch and merge origin/main, run pnpm install and pnpm run version:bump "<pull request title>", and commit the result`;
}
