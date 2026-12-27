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
async function importWorker(coreAssets, vendorAssets) {
  const file = path.join(builtDirectory, `service-worker-${++builds}.mjs`);
  const manifest = { coreAssets, vendorAssets, version: 'test' };
  await writeFile(file, injectPrecacheManifest(SOURCE, manifest));
  await import(/* @vite-ignore */ pathToFileURL(file).href);
}

/** Runs the worker against in-memory caches, listed oldest first, and a fake network. */
async function loadWorker(stored, { core = [], vendor = [] } = {}) {
  const stores = new Map(
    Object.entries(stored).map(([name, files]) => [
      name,
      new Map(Object.entries(files).map(([pathname, body]) => [urlOf(pathname), body]))
    ])
  );
  const precached = [];
  const open = (name) => {
    const entries = stores.get(name) ?? new Map();
    stores.set(name, entries);
    return {
      addAll: async (requests) => {
        precached.push(...requests);
      },
      delete: async (request) => entries.delete(urlOf(request)),
      keys: async () => [...entries.keys()].map((url) => ({ url })),
      match: async (request) =>
        entries.has(urlOf(request)) ? new Response(entries.get(urlOf(request))) : undefined,
      put: async (request, response) => {
        entries.set(urlOf(request), await response.text());
      }
    };
  };
  const caches = {
    delete: async (name) => stores.delete(name),
    keys: async () => [...stores.keys()],
    open: async (name) => open(name),
    match: async (request, { cacheName } = {}) => {
      for (const name of cacheName ? [cacheName] : stores.keys()) {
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
    location: { origin: ORIGIN },
    clients: { claim: () => undefined }
  };
  const dispatch = async (type, event = {}) => {
    let work;
    listeners[type]({
      ...event,
      waitUntil: (promise) => {
        work = promise;
      }
    });
    await work;
  };
  vi.stubGlobal('caches', caches);
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('self', self);
  // Node's Request rejects the relative URLs that a worker resolves against its own.
  vi.stubGlobal(
    'Request',
    vi.fn(function request(url, init) {
      return { url, ...init };
    })
  );
  await importWorker(core, vendor);

  return {
    fetch,
    precached,
    stores,
    activate: () => dispatch('activate'),
    install: () => dispatch('install'),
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
    send: (data) => dispatch('message', { data, origin: ORIGIN })
  };
}

describe('service worker', () => {
  it('fills the precache from the server, not from the HTTP cache', async () => {
    const worker = await loadWorker({}, { core: ['/', '/i18n/messages/en.json'] });

    await worker.install();

    expect(worker.precached).toEqual([
      { cache: 'reload', url: '/' },
      { cache: 'reload', url: '/i18n/messages/en.json' }
    ]);
  });

  it('keeps the release that was in use for rollback, not one that only waited', async () => {
    const used = 'fm-evaluator-static-a';
    const superseded = 'fm-evaluator-static-b';
    const metadata = JSON.stringify({ activatedAt: 1 });
    const worker = await loadWorker({
      [used]: { '/': 'used page', '/__sw_metadata__': metadata },
      [superseded]: { '/': 'never shown' },
      [CURRENT]: {}
    });

    await worker.activate();

    expect(worker.stores.get(ROLLBACK).get(`${ORIGIN}/`)).toBe('used page');
    expect([...worker.stores.keys()]).toEqual([CURRENT, ROLLBACK]);
  });

  it('deletes no release when it cannot tell which of them was in use', async () => {
    const worker = await loadWorker({
      [ROLLBACK]: { '/': 'oldest page' },
      'fm-evaluator-static-a': { '/': 'used page' },
      'fm-evaluator-static-b': { '/': 'never shown' },
      [CURRENT]: {}
    });

    await worker.activate();

    expect(worker.stores.get(ROLLBACK).get(`${ORIGIN}/`)).toBe('oldest page');
    expect([...worker.stores.keys()]).toEqual([
      ROLLBACK,
      'fm-evaluator-static-a',
      'fm-evaluator-static-b',
      CURRENT
    ]);
  });

  it('keeps the only earlier release for rollback, also without a record of use', async () => {
    const worker = await loadWorker({
      'fm-evaluator-static-a': { '/': 'used page' },
      [CURRENT]: {}
    });

    await worker.activate();

    expect(worker.stores.get(ROLLBACK).get(`${ORIGIN}/`)).toBe('used page');
    expect([...worker.stores.keys()]).toEqual([CURRENT, ROLLBACK]);
  });

  it('records that its release is in use', async () => {
    const worker = await loadWorker({ [CURRENT]: {} });

    await worker.activate();

    const metadata = JSON.parse(worker.stores.get(CURRENT).get(`${ORIGIN}/__sw_metadata__`));
    expect(metadata.activatedAt).toEqual(expect.any(Number));
  });

  it('serves the start page and public files of its own release only', async () => {
    const worker = await loadWorker({
      'fm-evaluator-static-newer': { '/': 'new page', '/i18n/messages/en.json': 'new messages' },
      [CURRENT]: { '/': 'page', '/i18n/messages/en.json': 'messages' }
    });

    await expect(textOf(worker.request('/?from=bookmark', 'navigate'))).resolves.toBe('page');
    await expect(textOf(worker.request('/i18n/messages/en.json'))).resolves.toBe('messages');
    expect(worker.fetch).not.toHaveBeenCalled();
  });

  it('opens a file by its address, not the app', async () => {
    const worker = await loadWorker({ [CURRENT]: { '/': 'page', '/licenses.md': 'licences' } });

    await expect(textOf(worker.request('/licenses.md', 'navigate'))).resolves.toBe('licences');
    await expect(textOf(worker.request('/no-such-page', 'navigate'))).resolves.toBe('network');
  });

  it.each(['/release.json', '/.well-known/security.txt'])(
    'leaves %s to the network',
    async (file) => {
      const worker = await loadWorker({ [CURRENT]: { '/': 'page', [file]: 'old copy' } });

      expect(worker.request(file, 'navigate')).toBeUndefined();
      expect(worker.request(file)).toBeUndefined();
    }
  );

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
