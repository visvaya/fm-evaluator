import { createServer } from 'node:http';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { findDeploymentProblems } from './deployment-check.mjs';

const securityHeaders = { 'Cross-Origin-Opener-Policy': 'same-origin' };
const release = { commit: 'c1', contentId: 'id', version: '0.2.0' };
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
  let server;
  let origin;

  beforeEach(async () => {
    served = { ...build, _headers: undefined };
    headers = { ...securityHeaders, 'X-Robots-Tag': 'noindex' };
    missingStatus = 404;
    server = createServer((request, response) => {
      const text = served[request.url === '/' ? 'index.html' : request.url.slice(1)];
      response.writeHead(text === undefined ? missingStatus : 200, headers).end(text);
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
    expect(await findDeploymentProblems(origin, { files, securityHeaders })).toEqual([]);
  });

  it('reports another byte', async () => {
    served['service-worker.js'] = 'cache(1)';

    expect(await findDeploymentProblems(origin, { files, securityHeaders })).toEqual([
      '/service-worker.js: other bytes than the build'
    ]);
  });

  it('reports a file that is not served', async () => {
    const more = [...files, { content: Buffer.from('x'), path: 'vendor/a b.wasm' }];

    expect(await findDeploymentProblems(origin, { files: more, securityHeaders })).toContain(
      '/vendor/a%20b.wasm: status 404, expected 200'
    );
  });

  it('reports a missing header on every kind of answer', async () => {
    headers = { 'X-Robots-Tag': 'noindex' };

    const problems = await findDeploymentProblems(origin, { securityHeaders });

    expect(problems.map((problem) => problem.split(':')[0])).toEqual([
      '/',
      '/service-worker.js',
      '/assets/index-Ab_1.js',
      '/no-such-file'
    ]);
  });

  it('reports a page in place of a missing file', async () => {
    missingStatus = 200;

    expect(await findDeploymentProblems(origin, { securityHeaders })).toEqual([
      '/no-such-file: status 200, expected 404',
      '/_headers: status 200, expected 404'
    ]);
  });

  it('checks the commit of a restored release', async () => {
    expect(await findDeploymentProblems(origin, { commit: 'c1', securityHeaders })).toEqual([]);
    expect(await findDeploymentProblems(origin, { commit: 'c0', securityHeaders })).toEqual([
      '/release.json: commit c1, expected c0'
    ]);
  });
});
