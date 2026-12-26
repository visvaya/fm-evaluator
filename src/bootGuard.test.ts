// @vitest-environment jsdom
import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const shell = html.slice(html.indexOf('<div id="root">'), html.indexOf('<script type="module"'));

const failure = () => document.querySelector<HTMLElement>('#app-load-failed');
const spinner = () => document.querySelector<HTMLElement>('#app-loading');
const offerText = () => failure()?.textContent?.replaceAll(/\s+/g, ' ').trim();

function failScript(type: string): void {
  const script = document.createElement('script');
  script.type = type;
  document.body.append(script);
  script.dispatchEvent(new Event('error'));
}

async function startGuard(language: string): Promise<void> {
  vi.stubGlobal('navigator', { language });
  await vi.importActual('../public/bootGuard.js');
}

describe('boot guard', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    document.body.innerHTML = shell;
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is loaded by the page before the entry script, with an integrity hash', () => {
    const tag = html.indexOf('src="/bootGuard.js"');

    expect(tag).toBeGreaterThan(-1);
    expect(tag).toBeLessThan(html.indexOf('</head>'));
    expect(html.slice(tag, html.indexOf('</script>', tag))).toContain('integrity="sha384-');
  });

  it.each([
    ['pl-PL', 'Aplikacja jeszcze się nie wczytała. Odśwież'],
    ['de-DE', 'The app has not loaded yet. Reload']
  ])('offers a reload in one language when the entry script fails (%s)', async (language, text) => {
    await startGuard(language);
    expect(failure()?.hidden).toBe(true);

    failScript('module');

    expect(failure()?.hidden).toBe(false);
    expect(spinner()?.hidden).toBe(true);
    expect(offerText()).toBe(text);
  });

  it('ignores a failing script that is not the entry script', async () => {
    await startGuard('en-GB');

    failScript('text/javascript');

    expect(failure()?.hidden).toBe(true);
  });

  it('offers a reload when the app has not started within the time limit', async () => {
    await startGuard('en-GB');

    vi.advanceTimersByTime(29_000);
    expect(failure()?.hidden).toBe(true);
    vi.advanceTimersByTime(1000);

    expect(failure()?.hidden).toBe(false);
  });

  it('leaves the panel alone once the spinner is gone', async () => {
    await startGuard('en-GB');
    spinner()?.setAttribute('hidden', '');
    const before = failure()?.outerHTML;

    failScript('module');
    vi.advanceTimersByTime(30_000);

    expect(failure()?.outerHTML).toBe(before);
  });

  it('does nothing once the app has replaced the start screen', async () => {
    await startGuard('en-GB');
    document.querySelector('#root')?.replaceChildren('app');

    failScript('module');

    expect(() => vi.advanceTimersByTime(30_000)).not.toThrow();
    expect(document.querySelector('#root')?.textContent).toBe('app');
  });
});
