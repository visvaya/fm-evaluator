import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { injectPrecacheManifest } from './sw-precache.mjs';

const SOURCE = readFileSync(new URL('../../public/service-worker.js', import.meta.url), 'utf-8');
const ORIGIN = 'https://app.test';
const CURRENT = 'fm-evaluator-static-test';
const ROLLBACK = 'fm-evaluator-static-rollback';

const urlOf = (request) => new URL(request.url ?? request, ORIGIN).href;
const textOf = async (response) => (await response)?.text();

let builtDirectory;
let builds = 0;

beforeAll(async () => {
  builtDirectory = await mkdtemp(path.join(tmpdir(), 'fm-sw-'));
});
afterAll(() => rm(builtDirectory, { force: true, recursive: true }));
afterEach(() => vi.unstubAllGlobals());

/** Builds the worker as the build does and imports that copy, so each test gets a fresh one. */
async function importWorker(vendorAssets) {
  const file = path.join(builtDirectory, `service-worker-${++builds}.mjs`);
  const manifest = { coreAssets: [], vendorAssets, version: 'test' };
  await writeFile(file, injectPrecacheManifest(SOURCE, manifest));
  await import(/* @vite-ignore */ pathToFileURL(file).href);
}

/** Runs the worker against in-memory caches, listed oldest first, and a fake network. */
async function loadWorker(stored, { vendor = [] } = {}) {
  const stores = new Map(
    Object.entries(stored).map(([name, files]) => [
      name,
      new Map(Object.entries(files).map(([pathname, body]) => [urlOf(pathname), body]))
    ])
  );
  const open = (name) => {
    const entries = stores.get(name) ?? new Map();
    stores.set(name, entries);
    return {
      match: async (request) =>
        entries.has(urlOf(request)) ? new Response(entries.get(urlOf(request))) : undefined,
      put: async (request, response) => {
        entries.set(urlOf(request), await response.text());
      }
    };
  };
  const caches = {
    open: async (name) => open(name),
    match: async (request) => {
      for (const name of stores.keys()) {
        const found = await open(name).match(request);
        if (found) return found;
      }
      return undefined;
    }
  };
  const listeners = {};
  const fetch = vi.fn(async () => new Response('network'));
  const self = {
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
    location: { origin: ORIGIN }
  };
  vi.stubGlobal('caches', caches);
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('self', self);
  await importWorker(vendor);

  return {
    fetch,
    stores,
    request(pathname, mode = 'cors') {
      let answer;
      listeners.fetch({
        request: { method: 'GET', mode, url: ORIGIN + pathname },
        respondWith: (response) => {
          answer = response;
        }
      });
      return answer;
    },
    async send(data) {
      let work;
      listeners.message({
        data,
        origin: ORIGIN,
        waitUntil: (promise) => {
          work = promise;
        }
      });
      await work;
    }
  };
}

describe('service worker', () => {
  it('serves the start page and public files of its own release only', async () => {
    const worker = await loadWorker({
      'fm-evaluator-static-newer': { '/': 'new page', '/i18n/messages/en.json': 'new messages' },
      [CURRENT]: { '/': 'page', '/i18n/messages/en.json': 'messages' }
    });

    await expect(textOf(worker.request('/?from=bookmark', 'navigate'))).resolves.toBe('page');
    await expect(textOf(worker.request('/i18n/messages/en.json'))).resolves.toBe('messages');
    expect(worker.fetch).not.toHaveBeenCalled();
  });

  it('takes a hashed file of an older page from another cache', async () => {
    const worker = await loadWorker({
      [ROLLBACK]: { '/assets/old-1.js': 'old chunk', '/vendor/fonts.css': 'old fonts' },
      [CURRENT]: {}
    });

    await expect(textOf(worker.request('/assets/old-1.js'))).resolves.toBe('old chunk');
    await expect(textOf(worker.request('/vendor/fonts.css'))).resolves.toBe('network');
  });

  it('does not keep an error response', async () => {
    const worker = await loadWorker({ [CURRENT]: {} });
    worker.fetch.mockResolvedValueOnce(new Response('missing', { status: 404 }));

    await expect(textOf(worker.request('/assets/gone.js'))).resolves.toBe('missing');

    expect(worker.stores.get(CURRENT).size).toBe(0);
  });

  it('prefetches only the vendor files it does not have yet', async () => {
    const worker = await loadWorker(
      { [CURRENT]: { '/vendor/tesseract/a.js': 'kept' } },
      { vendor: ['/vendor/tesseract/a.js', '/vendor/tesseract/b.js'] }
    );

    await worker.send({ type: 'PREFETCH_VENDOR' });

    expect(worker.fetch).toHaveBeenCalledTimes(1);
    expect(worker.fetch).toHaveBeenCalledWith('/vendor/tesseract/b.js', { cache: 'no-cache' });
  });
});
