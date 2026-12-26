// The service worker is registered only for a production build, so the specs that need it
// serve one themselves (run `pnpm run build` first), whatever server the other specs use.
import { existsSync } from 'node:fs';
import path from 'node:path';

import { preview } from 'vite';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const DIST = path.join(ROOT, 'dist');

export async function serveBuild(outDir: string = DIST) {
  if (!existsSync(path.join(outDir, 'index.html'))) {
    throw new Error('no production build to serve: run `pnpm run build` first');
  }
  const server = await preview({
    build: { outDir },
    configFile: path.join(ROOT, 'vite.config.ts'),
    logLevel: 'warn',
    // Any free port: a spec that closes its server must not reach the one of a parallel worker.
    preview: { host: 'localhost', port: 0 },
    root: ROOT
  });
  const url = server.resolvedUrls?.local[0];
  if (url === undefined) throw new Error('the preview server has no local address');
  return { close: () => server.close(), url };
}
