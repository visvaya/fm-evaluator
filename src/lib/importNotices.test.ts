import { describe, expect, it } from 'vitest';

import {
  addPendingImportNotices,
  dropPendingImportNotices,
  takePendingImportNotices
} from './importNotices';

describe('import notices', () => {
  it('keeps the notices of every import run until the final status takes them', () => {
    addPendingImportNotices(['first.html: refused'], []);
    addPendingImportNotices(['second.html: refused'], []);

    expect(takePendingImportNotices()).toEqual({
      canRetry: false,
      notices: ['first.html: refused', 'second.html: refused']
    });
    expect(takePendingImportNotices()).toEqual({ canRetry: false, notices: [] });
  });

  it('drops only the notices of a run that failed', () => {
    addPendingImportNotices(['same.html: refused', 'other.html: refused'], []);
    addPendingImportNotices(['same.html: refused'], []);

    dropPendingImportNotices(['same.html: refused']);

    expect(takePendingImportNotices()).toEqual({
      canRetry: false,
      notices: ['other.html: refused', 'same.html: refused']
    });
  });

  it('marks a run with retryable failures so the final status can offer retry', () => {
    addPendingImportNotices(['same.html: refused'], ['broken.html: parse failed']);

    expect(takePendingImportNotices()).toEqual({
      canRetry: true,
      notices: ['same.html: refused', 'broken.html: parse failed']
    });
    expect(takePendingImportNotices()).toEqual({ canRetry: false, notices: [] });
  });

  it('drops the retryable notices of a run that failed', () => {
    addPendingImportNotices(['same.html: refused'], ['broken.html: parse failed']);

    dropPendingImportNotices(['broken.html: parse failed']);

    expect(takePendingImportNotices()).toEqual({
      canRetry: false,
      notices: ['same.html: refused']
    });
  });
});
