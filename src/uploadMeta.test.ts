import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';

import { createFileMetaHelper } from './uploadMeta';

describe('file meta helper content claims', () => {
  it('refuses a renamed copy while the first import of the content runs', async () => {
    const helper = createFileMetaHelper();
    const first = new File(['<table>same</table>'], 'first.html', { type: 'text/html' });
    const copy = new File(['<table>same</table>'], 'copy.html', { type: 'text/html' });

    expect(await helper.isDuplicateOrClaim(first, () => [])).toBe(false);
    expect(await helper.isDuplicateOrClaim(copy, () => [])).toBe(true);
  });

  it('admits the content again after a run released its claim without recording it', async () => {
    const helper = createFileMetaHelper();
    const first = new File(['<table>retry</table>'], 'first.html', { type: 'text/html' });
    const again = new File(['<table>retry</table>'], 'first.html', { type: 'text/html' });

    await helper.isDuplicateOrClaim(first, () => []);
    helper.releaseClaim(first);

    expect(await helper.isDuplicateOrClaim(again, () => [])).toBe(false);
  });

  it('refuses a loaded file and admits it again once it is removed', async () => {
    const helper = createFileMetaHelper();
    const first = new File(['<table>gone</table>'], 'first.html', { type: 'text/html' });
    const again = new File(['<table>gone</table>'], 'again.html', { type: 'text/html' });

    await helper.isDuplicateOrClaim(first, () => []);
    await helper.recordFile(first);

    expect(await helper.isDuplicateOrClaim(again, () => [first])).toBe(true);
    expect(await helper.isDuplicateOrClaim(again, () => [])).toBe(false);
  });

  it('refuses a copy whose first import ends while the copy is being hashed', async () => {
    const helper = createFileMetaHelper();
    const first = new File(['<table>late</table>'], 'first.html', { type: 'text/html' });
    const copy = new File(['<table>late</table>'], 'copy.html', { type: 'text/html' });
    await helper.isDuplicateOrClaim(first, () => []);

    // The first run ends between the two reads: the list is the old one and the claim is gone.
    const verdict = helper.isDuplicateOrClaim(copy, () => {
      helper.releaseClaim(first);
      return [];
    });

    expect(await verdict).toBe(true);
  });
});
