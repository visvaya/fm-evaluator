import { createServer } from 'node:http';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { findDeploymentProblems, lookUntil } from './deployment-check.mjs';

const securityHeaders = { 'Cross-Origin-Opener-Policy': 'same-origin' };
const release = { commit: 'c1', contentId: 'id', version: '0.2.0' };
const { commit: _commit, ...content } = release;
const build = {
  _headers: 'never served',
  'assets/index-Ab_1.js': 'run()',
  'index.html': '<script src="/assets/index-Ab_1.js"></script>',
  'release.json': JSON.stringify(release),
  'service-worker.js': 'cache()'
};
const files = Object.entries(build).map(([path, text]) => ({ content: Buffer.from(text), path }));

describe('findDeploymentProblems', () => {
  let served;
  let headers;
  let missingStatus;
  let releaseStatus;
  let server;
  let origin;

  beforeEach(async () => {
    served = { ...build, _headers: undefined };
    headers = { ...securityHeaders, 'X-Robots-Tag': 'noindex' };
    missingStatus = 404;
    releaseStatus = 200;
    server = createServer((request, response) => {
      const text = served[request.url === '/' ? 'index.html' : request.url.slice(1)];
      const foundStatus = request.url === '/release.json' ? releaseStatus : 200;
      response.writeHead(text === undefined ? missingStatus : foundStatus, headers).end(text);
    });
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(() => {
    server.close();
  });

  it('finds nothing wrong with the whole build', async () => {
    expect(await findDeploymentProblems(origin, { files, release, securityHeaders })).toEqual([]);
  });

  it('accepts the same content from another commit, but not with a wrong file', async () => {
    served['release.json'] = JSON.stringify({ ...release, commit: 'c0' });
    const expected = { files, release: content, securityHeaders };

    expect(await findDeploymentProblems(origin, expected)).toEqual([]);

    served['service-worker.js'] = undefined;
    expect(await findDeploymentProblems(origin, expected)).toContain(
      '/service-worker.js: status 404, expected 200'
    );
  });

  it('waits for an old release to be replaced', async () => {
    served['release.json'] = JSON.stringify({ ...release, commit: 'c0' });
    const answers = [];
    const look = async () => {
      const problems = await findDeploymentProblems(origin, { files, release, securityHeaders });
      answers.push(problems);
      served['release.json'] = build['release.json'];
      return problems;
    };

    const last = await lookUntil(look, (problems) => problems.length === 0, {
      delayMs: 1,
      waitMs: 10_000
    });

    expect(answers[0]).toEqual(['/release.json: commit c0, expected c1']);
    expect(last).toEqual([]);
  });

  it('reports another byte', async () => {
    served['service-worker.js'] = 'cache(1)';

    expect(await findDeploymentProblems(origin, { files, release, securityHeaders })).toEqual([
      '/service-worker.js: other bytes than the build'
    ]);
  });

  it('reports a file that is not served', async () => {
    const more = [...files, { content: Buffer.from('x'), path: 'vendor/a b.wasm' }];

    expect(
      await findDeploymentProblems(origin, { files: more, release, securityHeaders })
    ).toContain('/vendor/a%20b.wasm: status 404, expected 200');
  });

  it('reports a missing header on every kind of answer', async () => {
    headers = { 'X-Robots-Tag': 'noindex' };

    const problems = await findDeploymentProblems(origin, { release, securityHeaders });

    expect(problems.map((problem) => problem.split(':')[0])).toEqual([
      '/',
      '/service-worker.js',
      '/assets/index-Ab_1.js',
      '/release.json',
      '/no-such-file'
    ]);
  });

  it('reports a file without the headers and a release that is not a plain answer', async () => {
    headers = { 'X-Robots-Tag': 'noindex' };
    releaseStatus = 302;
    const more = [...files, { content: Buffer.from('x'), path: 'security.txt' }];
    served['security.txt'] = 'x';

    const problems = await findDeploymentProblems(origin, {
      files: more,
      release,
      securityHeaders
    });

    expect(problems).toContainEqual(expect.stringContaining('/security.txt: Cross-Origin-Opener'));
    expect(problems).toContain('/release.json: status 302, expected 200');
  });

  it('reports a page in place of a missing file', async () => {
    missingStatus = 200;

    expect(await findDeploymentProblems(origin, { release, securityHeaders })).toEqual([
      '/no-such-file: status 200, expected 404',
      '/_headers: status 200, expected 404'
    ]);
  });

  it('checks the commit of a restored release', async () => {
    const expected = { release: { commit: 'c1' }, securityHeaders };

    expect(await findDeploymentProblems(origin, expected)).toEqual([]);

    served['release.json'] = JSON.stringify({ ...release, commit: 'c0' });
    expect(await findDeploymentProblems(origin, expected)).toEqual([
      '/release.json: commit c0, expected c1'
    ]);
  });
});

describe('lookUntil', () => {
  it('gives the last answer when the time is up', async () => {
    expect(
      await lookUntil(
        async () => 'wrong',
        () => false,
        { delayMs: 1, waitMs: 5 }
      )
    ).toBe('wrong');
  });
});
