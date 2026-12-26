// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { CompatibilityHost } from './CompatibilityHost';

const catalogSchema = z.object({
  ui: z.object({ import_no_table: z.string(), supported_file_types: z.string() })
});

describe('supported import file types', () => {
  it('lets the file picker offer HTML exports only', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(<CompatibilityHost />);

    expect(host.querySelector('#files-input')?.getAttribute('accept')).toBe('.html,.htm');
  });

  it.each(['en', 'pl'])('names them when a file has no table, in %s', (locale) => {
    const file = path.resolve(process.cwd(), `public/i18n/messages/${locale}.json`);
    const { ui } = catalogSchema.parse(JSON.parse(readFileSync(file, 'utf8')));

    expect(ui.supported_file_types).toBe('HTML, HTM');
    expect(ui.import_no_table).toContain('HTML');
    expect(ui.import_no_table).toContain('HTM');
    expect(ui.import_no_table).not.toContain('CSV');
  });
});
