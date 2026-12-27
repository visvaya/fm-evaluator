// What a deployment must serve, and whether a build may replace what is served. Pure functions.
import { hostHeaderEntries } from './host-headers.mjs';

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

/**
 * The fields of a release.json, or null when the text is something else.
 * @param {string} text
 * @returns {{ version: string, commit: string, contentId: string } | null}
 */
export function parseRelease(text) {
  try {
    const { version, commit, contentId } = JSON.parse(text);
    const isValid = VERSION_PATTERN.test(version) && Boolean(commit) && Boolean(contentId);
    return isValid ? { version, commit, contentId } : null;
  } catch {
    return null;
  }
}

function isAbove(version, other) {
  return version.localeCompare(other, 'en', { numeric: true }) > 0;
}

/**
 * What to do with a build, given the answer of the host to a request for release.json. An answer
 * that is not understood is "unknown", never "nothing is published": that would skip the version rule.
 * @param {{ version: string, contentId: string }} local
 * @param {{ status: number, text: string }} answer
 * @returns {{ kind: 'publish' | 'same' | 'refuse' | 'unknown', reason: string }}
 */
export function decidePublication(local, answer) {
  if (answer.status === 404) return { kind: 'publish', reason: 'nothing is published there yet' };
  const served = answer.status === 200 ? parseRelease(answer.text) : null;
  if (!served) {
    return { kind: 'unknown', reason: `HTTP ${answer.status} without a valid release.json` };
  }
  if (served.contentId === local.contentId) {
    return { kind: 'same', reason: `the host already serves this content (${served.version})` };
  }
  if (isAbove(local.version, served.version)) {
    return { kind: 'publish', reason: `${local.version} replaces ${served.version}` };
  }
  return {
    kind: 'refuse',
    reason: `the app changed, but its version ${local.version} is not above the served ${served.version}`
  };
}

/**
 * What is wrong with an answer; expected fields that are left out are not checked.
 * @param {{ status: number, headers: Headers, body: Uint8Array }} answer
 * @param {{ status: number, body?: Uint8Array, securityHeaders?: Record<string, string> }} expected
 * @returns {string[]}
 */
export function findAnswerProblems(answer, expected) {
  const headers = expected.securityHeaders ? hostHeaderEntries(expected.securityHeaders) : [];
  return [
    answer.status !== expected.status && `status ${answer.status}, expected ${expected.status}`,
    expected.body &&
      !Buffer.from(expected.body).equals(answer.body) &&
      'other bytes than the build',
    ...headers.map(([name, value]) => {
      const found = answer.headers.get(name);
      return (
        found !== value && `${name} is ${JSON.stringify(found)}, expected ${JSON.stringify(value)}`
      );
    })
  ].filter(Boolean);
}
