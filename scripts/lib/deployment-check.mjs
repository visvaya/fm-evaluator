// Asks a deployment over HTTP whether it serves what it should. Only reads.
import { setTimeout as wait } from 'node:timers/promises';

import {
  findAnswerProblems,
  findPlainHttpProblems,
  findReleaseProblems
} from './deployment-rules.mjs';
import { HOST_HEADERS_FILE } from './host-headers.mjs';
import { RELEASE_FILE } from './release-info.mjs';

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_PARALLEL_REQUESTS = 8;
const HASHED_SCRIPT_PATTERN = /\/assets\/[\w.-]+\.js/;

/**
 * One request; a redirect is an answer, not followed.
 * @param {string} url
 * @returns {Promise<{ status: number, headers: Headers, body: Uint8Array }>}
 */
export async function ask(url) {
  const response = await fetch(url, {
    headers: { 'Cache-Control': 'no-cache' },
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  return { body: await response.bytes(), headers: response.headers, status: response.status };
}

/**
 * Asks again until the answer is accepted or the time is up; gives the last answer.
 * @template T
 * @param {() => Promise<T>} look
 * @param {(answer: T) => boolean} isAccepted
 * @param {{ waitMs: number, delayMs?: number }} limits
 * @returns {Promise<T>}
 */
export async function lookUntil(look, isAccepted, { waitMs, delayMs = 5000 }) {
  const deadline = Date.now() + waitMs;
  let answer = await look();
  while (!isAccepted(answer) && Date.now() < deadline) {
    await wait(delayMs);
    answer = await look();
  }
  return answer;
}

/**
 * Every problem of a deployment: the start page, the headers, the given fields of release.json and
 * every one of `files`, byte by byte (none for a rollback, whose build is not at hand).
 * @param {string} origin
 * @param {{ securityHeaders: Record<string, string>, release: { version?: string, commit?: string, contentId?: string }, files?: { path: string, content: Uint8Array }[] }} expected
 * @returns {Promise<string[]>}
 */
export async function findDeploymentProblems(origin, { securityHeaders, release, files = [] }) {
  const check = async (path, expected) => {
    try {
      const problems = findAnswerProblems(await ask(`${origin}${path}`), expected);
      return problems.map((problem) => `${path}: ${problem}`);
    } catch (error) {
      return [`${path}: no answer (${error.cause?.message ?? error.message})`];
    }
  };
  const start = await ask(`${origin}/`);
  const script = HASHED_SCRIPT_PATTERN.exec(Buffer.from(start.body).toString())?.[0];
  const releaseText = Buffer.from((await ask(`${origin}/${RELEASE_FILE}`)).body).toString();

  const checks = [
    ['/', { securityHeaders, status: 200 }],
    ['/service-worker.js', { securityHeaders, status: 200 }],
    [script ?? '/assets/', { securityHeaders, status: 200 }],
    [`/${RELEASE_FILE}`, { securityHeaders, status: 200 }],
    ['/no-such-file', { securityHeaders, status: 404 }],
    [`/${HOST_HEADERS_FILE}`, { status: 404 }],
    ...files
      .filter((file) => file.path !== HOST_HEADERS_FILE && file.path !== RELEASE_FILE)
      .map(({ content, path }) => [
        path === 'index.html' ? '/' : `/${path.split('/').map(encodeURIComponent).join('/')}`,
        { body: content, securityHeaders, status: 200 }
      ])
  ];
  const problems = [];
  while (checks.length > 0) {
    const batch = checks.splice(0, MAX_PARALLEL_REQUESTS);
    problems.push(...(await Promise.all(batch.map((item) => check(...item)))).flat());
  }
  problems.push(
    ...findReleaseProblems(releaseText, release).map((problem) => `/${RELEASE_FILE}: ${problem}`)
  );
  if (origin.startsWith('https:')) {
    const plain = await ask(`${origin.replace('https:', 'http:')}/`);
    const answer = { location: plain.headers.get('Location'), status: plain.status };
    problems.push(
      ...findPlainHttpProblems(new URL(origin).hostname, answer).map(
        (problem) => `plain HTTP: ${problem}`
      )
    );
  }
  return problems;
}
