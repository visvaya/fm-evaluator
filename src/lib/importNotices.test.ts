import { describe, expect, it } from 'vitest';

import { addPendingImportNotices, takePendingImportNotices } from './importNotices';

describe('import notices', () => {
  it('keeps the notices of every import run until the final status takes them', () => {
    addPendingImportNotices(['first.html: refused']);
    addPendingImportNotices(['second.html: refused']);

    expect(takePendingImportNotices()).toEqual(['first.html: refused', 'second.html: refused']);
    expect(takePendingImportNotices()).toEqual([]);
  });
});
