import { describe, expect, it } from 'vitest';

import {
  addPendingImportNotices,
  dropPendingImportNotices,
  takePendingImportNotices
} from './importNotices';

describe('import notices', () => {
  it('keeps the notices of every import run until the final status takes them', () => {
    addPendingImportNotices(['first.html: refused']);
    addPendingImportNotices(['second.html: refused']);

    expect(takePendingImportNotices()).toEqual(['first.html: refused', 'second.html: refused']);
    expect(takePendingImportNotices()).toEqual([]);
  });

  it('drops only the notices of a run that failed', () => {
    addPendingImportNotices(['same.html: refused', 'other.html: refused']);
    addPendingImportNotices(['same.html: refused']);

    dropPendingImportNotices(['same.html: refused']);

    expect(takePendingImportNotices()).toEqual(['other.html: refused', 'same.html: refused']);
  });
});
