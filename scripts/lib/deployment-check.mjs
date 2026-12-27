// Asks a deployment over HTTP whether it serves what it should. Only reads.
import { findAnswerProblems, parseRelease } from './deployment-rules.mjs';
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
 * Every problem of a deployment. With `files` it must serve exactly that build. Without them (a
 * rollback, or unchanged content) the start page, the headers and release.json are checked.
 * @param {string} origin
 * @param {{ securityHeaders: Record<string, string>, files?: { path: string, content: Uint8Array }[], commit?: string }} expected
 * @returns {Promise<string[]>}
 */
export async function findDeploymentProblems(origin, { securityHeaders, files = [], commit }) {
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
  const release = parseRelease(
    Buffer.from((await ask(`${origin}/${RELEASE_FILE}`)).body).toString()
  );

  const checks = [
    ['/', { securityHeaders, status: 200 }],
    ['/service-worker.js', { securityHeaders, status: 200 }],
    [script ?? '/assets/', { securityHeaders, status: 200 }],
    ['/no-such-file', { securityHeaders, status: 404 }],
    [`/${HOST_HEADERS_FILE}`, { status: 404 }],
    ...files
      .filter((file) => file.path !== HOST_HEADERS_FILE)
      .map(({ content, path }) => [
        path === 'index.html' ? '/' : `/${path.split('/').map(encodeURIComponent).join('/')}`,
        { body: content, status: 200 }
      ])
  ];
  const problems = [];
  while (checks.length > 0) {
    const batch = checks.splice(0, MAX_PARALLEL_REQUESTS);
    problems.push(...(await Promise.all(batch.map((item) => check(...item)))).flat());
  }
  if (!release) problems.push(`/${RELEASE_FILE}: not a valid release`);
  if (release && commit && release.commit !== commit) {
    problems.push(`/${RELEASE_FILE}: commit ${release.commit}, expected ${commit}`);
  }
  if (origin.startsWith('https:')) {
    const plain = await ask(`${origin.replace('https:', 'http:')}/`);
    const target = plain.headers.get('Location') ?? 'nowhere';
    if (!target.startsWith('https://')) {
      problems.push(
        `plain HTTP: status ${plain.status} to ${target}, expected a redirect to HTTPS`
      );
    }
  }
  return problems;
}
