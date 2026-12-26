// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import './goldenLegacyGlobals';
import { processor } from './dataProcessor';
import { isImportCancelledError } from './importErrors';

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
  const show = vi.fn(() => {
    markShown();
    return answer;
  });
  vi.stubGlobal(globalName, function Modal() {
    return { show };
  });
  return { resolve, show, shown };
}

function setConfidence(confidence: number) {
  vi.spyOn(processor.formatInspector, 'analyze').mockReturnValue({
    confidence,
    decimalSeparator: '.'
  });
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
    await load('two.html');

    expect(modal.show).toHaveBeenCalledTimes(1);
    expect(processor.fileStack).toHaveLength(2);
  });

  it('reads each file of the batch with its own separators after "apply to all"', async () => {
    const modal = stubModal('FormatVerificationModal');
    vi.spyOn(processor.formatInspector, 'analyze').mockReturnValueOnce({
      confidence: 0.5,
      decimalSeparator: '.',
      thousandSeparator: null
    });
    modal.resolve({ applyToAll: true, decimalSeparator: '.', thousandSeparator: null });
    await load('one.html', money('900 \u20AC'));
    await load('two.html', money('1.900 \u20AC'));

    expect(modal.show).toHaveBeenCalledTimes(1);
    expect(processor.fileStack).toEqual(loadedWith('two.html', 1900));
  });

  it('applies a separator the user corrected to the other files of the batch', async () => {
    const modal = stubModal('FormatVerificationModal');
    vi.spyOn(processor.formatInspector, 'analyze').mockReturnValueOnce({
      confidence: 0.5,
      decimalSeparator: '.',
      thousandSeparator: null
    });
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
      vi.spyOn(processor.formatInspector, 'analyze').mockReturnValueOnce({
        confidence: 0.5,
        decimalSeparator: '.',
        thousandSeparator: null
      });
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
});
