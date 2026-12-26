// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { computeStructureHash } from './computeStructureHash';
import { processor } from './dataProcessor';
import { isImportCancelledError } from './importErrors';

import type { FormatContext } from '../parsing/parserTypes';

const PUBLIC_DIR = path.join(fileURLToPath(import.meta.url), '..', '..', '..', 'public');
const HTML =
  '<table><tr><th>UID</th><th>Name</th><th>Pace</th></tr>' +
  '<tr><td>1</td><td>Player</td><td>12</td></tr></table>';

function load(name: string, html = HTML): Promise<unknown> {
  return processor.parseHTML(html, null, false, new File([html], name));
}

// A dialog that stays open until the test answers it.
function stubModal(globalName: 'FormatVerificationModal' | 'HeaderMappingModal') {
  const { promise: answer, resolve } = Promise.withResolvers<unknown>();
  const { promise: shown, resolve: markShown } = Promise.withResolvers<void>();
  const show = vi.fn((..._asked: unknown[]) => {
    markShown();
    return answer;
  });
  vi.stubGlobal(globalName, function Modal() {
    return { show };
  });
  return { resolve, show, shown };
}

// What the inspector reports for a file whose formats say nothing beyond `read`.
function detected(read: Partial<FormatContext>): FormatContext {
  return {
    confidence: 1,
    currencySymbol: null,
    dateFormat: { confidence: 0.5, format: 'DD/MM', separator: '/' },
    decimalSeparator: '.',
    fileId: 'file',
    thousandSeparator: null,
    wageFrequencies: new Set(),
    ...read
  };
}

function setConfidence(confidence: number) {
  vi.spyOn(processor.formatInspector, 'analyze').mockReturnValue(detected({ confidence }));
}

const money = (value: string) =>
  '<table><tr><th>UID</th><th>Name</th><th>Transfer Value</th></tr>' +
  `<tr><td>1</td><td>Player</td><td>${value}</td></tr></table>`;

function loadedWith(name: string, value: number) {
  return expect.arrayContaining([
    expect.objectContaining({
      name,
      parsedData: [expect.objectContaining({ basic_transfer_value: value })]
    })
  ]) as unknown;
}

function table(...headers: string[]) {
  const head = `<th>${headers.join('</th><th>')}</th>`;
  const cells = headers.map(() => '<td>1</td>').join('');
  return `<table><tr>${head}</tr><tr>${cells}</tr></table>`;
}

// A mapping with one unsure choice and columns nobody knows, by default also a repeat of the
// unsure one.
function stubMapping(alsoUnknown = [{ header: 'Pac', index: 2 }]) {
  const unsure = {
    alternatives: [],
    autoMappedTo: 'attribute_pace',
    confidence: 'low' as const,
    header: 'Pac',
    index: 2,
    score: 0
  };
  vi.spyOn(processor.smartHeaderMapper, 'mapHeaders').mockReturnValue({
    ambiguousHeaders: [unsure],
    columnMap: { 0: 'basic_uid', 1: 'basic_name', 2: 'attribute_pace' },
    unmappedHeaders: [...alsoUnknown, { header: 'Zzz', index: 3 }]
  });
}

describe('parse dialogs', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string) => {
      const body = await readFile(path.join(PUBLIC_DIR, input), 'utf8');
      return new Response(body, { headers: { 'Content-Type': 'application/json' }, status: 200 });
    });
    localStorage.clear();
    processor.fileStack = [];
    processor.forgetBulkFormatSettings();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps waiting for a slow answer in the header dialog', async () => {
    const modal = stubModal('HeaderMappingModal');
    const html = HTML.replace('Pace', 'Unknown column');
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const parsed = load('slow.html', html);
    await modal.shown;
    await vi.advanceTimersByTimeAsync(60_000);
    modal.resolve({ 2: 'attribute_pace' });
    await parsed;

    expect(processor.fileStack).toMatchObject([{ columnMap: { 2: 'attribute_pace' } }]);
  });

  it('keeps waiting for a slow answer in the format dialog', async () => {
    const modal = stubModal('FormatVerificationModal');
    setConfidence(0.5);
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const parsed = load('slow.html');
    await modal.shown;
    await vi.advanceTimersByTimeAsync(60_000);
    modal.resolve({ decimalSeparator: '.' });

    await expect(parsed).resolves.toMatchObject({ rowCount: 1 });
  });

  it('keeps the loaded files when all remaining imports are cancelled', async () => {
    setConfidence(0.95);
    await load('first.html');
    const modal = stubModal('FormatVerificationModal');
    setConfidence(0.5);
    modal.resolve({ cancelAll: true, cancelled: true });

    await expect(load('second.html')).rejects.toSatisfy(isImportCancelledError);
    expect(processor.fileStack).toMatchObject([{ name: 'first.html' }]);
  });

  it('does not import a file when the optional format dialog is cancelled', async () => {
    const modal = stubModal('FormatVerificationModal');
    setConfidence(0.85);
    modal.resolve({ cancelled: true });
    // The catalog lookup echoes the key, so the message shows where the text comes from.
    vi.stubGlobal('i18n', { t: (key: string) => key });

    await expect(load('cancelled.html')).rejects.toThrow('import_format_cancelled');
    expect(processor.fileStack).toEqual([]);
  });

  it('imports with the detected formats when the optional format dialog is skipped', async () => {
    const modal = stubModal('FormatVerificationModal');
    setConfidence(0.85);
    modal.resolve(null);

    await expect(load('skipped.html')).resolves.toMatchObject({ rowCount: 1 });
  });

  it('asks once when the answer applies to all files of the batch', async () => {
    const modal = stubModal('FormatVerificationModal');
    setConfidence(0.5);
    modal.resolve({ applyToAll: true, decimalSeparator: '.' });
    await load('one.html');
    // Other columns, so that no settings saved for the first file's columns spare the question.
    await load('two.html', HTML.replace('Pace', 'Finishing'));

    expect(modal.show).toHaveBeenCalledTimes(1);
    expect(processor.fileStack).toHaveLength(2);
  });

  it('reads each file of the batch with its own separators after "apply to all"', async () => {
    const modal = stubModal('FormatVerificationModal');
    vi.spyOn(processor.formatInspector, 'analyze').mockReturnValueOnce(
      detected({ confidence: 0.5 })
    );
    modal.resolve({ applyToAll: true, decimalSeparator: '.', thousandSeparator: null });
    await load('one.html', money('900 \u20AC'));
    await load('two.html', money('1.900 \u20AC'));

    expect(modal.show).toHaveBeenCalledTimes(1);
    expect(processor.fileStack).toEqual(loadedWith('two.html', 1900));
  });

  it('applies a separator the user corrected to the other files of the batch', async () => {
    const modal = stubModal('FormatVerificationModal');
    vi.spyOn(processor.formatInspector, 'analyze').mockReturnValueOnce(
      detected({ confidence: 0.5 })
    );
    modal.resolve({ applyToAll: true, decimalSeparator: ',', thousandSeparator: null });
    await load('one.html', money('900 \u20AC'));
    await load('two.html', money('1,250 \u20AC'));

    expect(processor.fileStack).toEqual(loadedWith('two.html', 1.25));
  });

  // Both files have the same headers, so the second one finds what was saved for the first.
  it.each([
    ['.', '1.900 \u20AC', 1900],
    [',', '1,250 \u20AC', 1.25]
  ])(
    'reads a later file with the same headers after "%s" was confirmed or corrected',
    async (decimalSeparator, later, value) => {
      const modal = stubModal('FormatVerificationModal');
      vi.spyOn(processor.formatInspector, 'analyze').mockReturnValueOnce(
        detected({ confidence: 0.5 })
      );
      modal.resolve({ decimalSeparator, thousandSeparator: null });
      await load('one.html', money('900 \u20AC'));
      await load('two.html', money(later));

      expect(modal.show).toHaveBeenCalledTimes(1);
      expect(processor.fileStack).toEqual(loadedWith('two.html', value));
    }
  );

  it('asks again instead of reusing every format a former entry saved', async () => {
    const modal = stubModal('FormatVerificationModal');
    setConfidence(0.5);
    modal.resolve({ decimalSeparator: '.' });
    await load('one.html');
    const key = Object.keys(localStorage).find((name) => name.startsWith('structureHash_')) ?? '';
    localStorage.setItem(key, JSON.stringify({ formatSettings: { thousandSeparator: null } }));
    await load('two.html');

    expect(modal.show).toHaveBeenCalledTimes(2);
  });

  it('drops the guessed columns when the header dialog is cancelled', async () => {
    const modal = stubModal('HeaderMappingModal');
    modal.resolve(null);
    await load('header.html', HTML.replace('Pace', 'Unknown column'));

    expect(processor.fileStack).toMatchObject([{ columnMap: { 0: 'basic_uid', 1: 'basic_name' } }]);
  });

  it('asks about the unsure columns first, then the unknown ones, each once', async () => {
    stubMapping();
    const modal = stubModal('HeaderMappingModal');
    modal.resolve({});
    await load('asked.html', table('UID', 'Name', 'Pac', 'Zzz'));

    expect(modal.show).toHaveBeenCalledWith(
      [
        expect.objectContaining({ index: 2, isAmbiguous: true, isAutoMapped: true }),
        expect.objectContaining({ index: 3, isAmbiguous: false, isAutoMapped: false })
      ],
      expect.anything(),
      ['UID', 'Name', 'Pac', 'Zzz'],
      expect.anything(),
      expect.anything(),
      'asked.html'
    );
  });

  it('takes the columns the header dialog returns, and drops the skipped ones', async () => {
    stubMapping();
    const modal = stubModal('HeaderMappingModal');
    // The file has four columns: 4 is the first index it does not have.
    modal.resolve({ 2: null, 3: 'attribute_passing', 4: 'attribute_agility' });
    await load('answered.html', table('UID', 'Name', 'Pac', 'Zzz'));

    expect(processor.fileStack[0]?.columnMap).toEqual({
      0: 'basic_uid',
      1: 'basic_name',
      3: 'attribute_passing'
    });
  });

  it('imports without the guessed columns when the header dialog is cancelled', async () => {
    stubMapping([]);
    stubModal('HeaderMappingModal').resolve(null);
    await load('cancelled-mapping.html', table('UID', 'Name', 'Pac', 'Zzz'));

    expect(processor.fileStack[0]?.columnMap).toEqual({ 0: 'basic_uid', 1: 'basic_name' });
  });

  it('refuses the file when a cancelled header dialog leaves no name column', async () => {
    stubModal('HeaderMappingModal').resolve(null);
    vi.stubGlobal('i18n', { t: (key: string) => key });

    await expect(load('no-name.html', table('UID', 'Zzz'))).rejects.toThrow(
      'import_mapping_cancelled'
    );
    expect(processor.fileStack).toEqual([]);
  });

  it('imports a file without the required columns and names them', async () => {
    await expect(load('no-required.html', table('Pace'))).resolves.toMatchObject({
      missingRequired: expect.arrayContaining(['UID', 'Name']) as unknown,
      rowCount: 1
    });
  });

  it('uses pre-mapped columns as they are and asks nothing', async () => {
    const modal = stubModal('HeaderMappingModal');
    const html = table('UID', 'Name', 'Zzz');
    const columns = { 0: 'basic_uid', 1: 'basic_name', 2: 'attribute_pace' };
    await processor.parseHTML(html, null, false, new File([html], 'mapped.html'), columns);

    expect(modal.show).not.toHaveBeenCalled();
    expect(processor.fileStack[0]?.columnMap).toEqual(columns);
  });

  it.each([
    [0.89, 1.25],
    [0.9, 1250]
  ])(
    'reads a later file at confidence %s with the saved separators or not',
    async (sure, value) => {
      const modal = stubModal('FormatVerificationModal');
      const analyze = vi.spyOn(processor.formatInspector, 'analyze');
      analyze.mockReturnValueOnce(detected({ confidence: 0.5 }));
      analyze.mockReturnValueOnce(detected({ confidence: sure }));
      modal.resolve({ decimalSeparator: ',', thousandSeparator: null });
      await load('one.html', money('900 \u20AC'));
      await load('two.html', money('1,250 \u20AC'));

      expect(modal.show).toHaveBeenCalledTimes(1);
      expect(processor.fileStack).toEqual(loadedWith('two.html', value));
    }
  );

  it.each([
    { confidence: 0.79, asked: [false] },
    { confidence: 0.8, asked: [true] },
    { confidence: 0.89, asked: [true] },
    { confidence: 0.9, asked: [] },
    { confidence: 0.95, asked: [false], wageFrequencies: new Set(['weekly', 'yearly']) }
  ])(
    'asks about the format at confidence $confidence as $asked (optional or not)',
    async ({ asked, confidence, wageFrequencies = new Set<string>() }) => {
      const modal = stubModal('FormatVerificationModal');
      modal.resolve(null);
      vi.spyOn(processor.formatInspector, 'analyze').mockReturnValue(
        detected({ confidence, wageFrequencies })
      );
      await load('format.html');

      expect(modal.show.mock.calls.map((call: unknown[]) => call[4])).toEqual(asked);
    }
  );

  it('applies the settings for all files that the session still holds', async () => {
    const modal = stubModal('FormatVerificationModal');
    setConfidence(0.5);
    sessionStorage.setItem('bulkFormatSettings', JSON.stringify({ decimalSeparator: ',' }));
    await load('bulk.html', money('1,250 \u20AC'));

    expect(modal.show).not.toHaveBeenCalled();
    expect(processor.fileStack).toEqual(loadedWith('bulk.html', 1.25));
  });

  // Saved settings that are used spare the question; anything else in the storage is ignored.
  it.each([
    ['{"decimalSeparator":","}', 0],
    ['{"decimalSeparator":5}', 1],
    ['{"targetWageFrequency":"daily"}', 1],
    ['"comma"', 1],
    ['null', 1],
    ['{', 1]
  ])('with %s in the session asks about the format %s times', async (stored, asked) => {
    const modal = stubModal('FormatVerificationModal');
    modal.resolve(null);
    setConfidence(0.5);
    sessionStorage.setItem('bulkFormatSettings', stored);
    await load('stored.html');

    expect(modal.show).toHaveBeenCalledTimes(asked);
  });

  it.each([
    ['{"formatCorrections":{"decimalSeparator":","}}', 0],
    ['{"formatCorrections":{"thousandSeparator":null},"headers":[]}', 0],
    ['{"formatCorrections":{"decimalSeparator":5}}', 1],
    ['{"formatCorrections":"comma"}', 1],
    ['null', 1]
  ])('with %s saved for these columns asks about the format %s times', async (stored, asked) => {
    const modal = stubModal('FormatVerificationModal');
    modal.resolve(null);
    setConfidence(0.5);
    const hash = computeStructureHash(['UID', 'Name', 'Pace']);
    localStorage.setItem(`structureHash_${hash}`, stored);
    await load('saved.html');

    expect(modal.show).toHaveBeenCalledTimes(asked);
  });

  it.each([
    ['FormatVerificationModal', 'skip', 0.5],
    ['FormatVerificationModal', undefined, 0.5],
    ['FormatVerificationModal', { decimalSeparator: 5 }, 0.5],
    ['FormatVerificationModal', { targetWageFrequency: 'daily' }, 0.5],
    ['HeaderMappingModal', 'skip', 0.95],
    ['HeaderMappingModal', undefined, 0.95],
    ['HeaderMappingModal', { 2: 5 }, 0.95]
  ] as const)('refuses a file when the %s answers %j', async (dialog, answer, confidence) => {
    stubModal(dialog).resolve(answer);
    setConfidence(confidence);
    vi.stubGlobal('i18n', { t: (key: string) => key });

    await expect(load('odd.html', HTML.replace('Pace', 'Unknown column'))).rejects.toMatchObject({
      cause: { name: 'ZodError' },
      message: 'import_app_incomplete'
    });
    expect(processor.fileStack).toEqual([]);
  });
});
