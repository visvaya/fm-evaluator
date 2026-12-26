import { readFileSync } from 'node:fs';
import path from 'node:path';

import { vi } from 'vitest';

import { init, setLocale } from '@/i18n';

/** Loads the shipped message catalogs, so a test reads the text a user would see. */
export async function loadCatalogs(locale: 'en' | 'pl' = 'en'): Promise<void> {
  vi.spyOn(console, 'info').mockReturnValue();
  vi.spyOn(console, 'log').mockReturnValue();
  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(new Response(readFileSync(path.join(process.cwd(), 'public', url), 'utf8')))
  );
  await init();
  // Both are cached now, so a test can switch the language without fetching.
  await setLocale('pl');
  await setLocale('en');
  await setLocale(locale);
  vi.unstubAllGlobals();
}
