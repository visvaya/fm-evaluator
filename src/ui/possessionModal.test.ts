// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/legacyRuntime/legacyActionAttributes', () => ({
  legacyClubActionAttrs: () => '',
  legacyResultActionAttrs: () => ''
}));

vi.mock('../storage/db', () => ({
  saveSettings: vi.fn(() => Promise.resolve())
}));

vi.mock('../lib/legacyActionBridge', () => ({
  rerunCurrentAnalysis: vi.fn()
}));

vi.mock('../ocr/ocrImageProcessing', () => ({
  cropImage: vi.fn(),
  preprocessImageForOCRFromCanvas: vi.fn()
}));

vi.mock('../ocr/ocrMatching', () => ({
  correctCommonOCRErrors: vi.fn(),
  normalizeTextForMatching: vi.fn((value: string) => value)
}));

vi.mock('../ocr/ocrParsing', () => ({
  parseOCRText: vi.fn(),
  updateReferenceDatabase: vi.fn()
}));

vi.mock('../ocr/ocrSettings', () => ({
  currentCropImage: null,
  currentSelectionStep: 0,
  loadOCRAreas: vi.fn(),
  ocrAreas: {},
  ocrSettings: {},
  pendingFiles: [],
  resetOCRAreas: vi.fn(),
  saveOCRAreas: vi.fn(),
  setCurrentCropImage: vi.fn(),
  setCurrentSelectionStep: vi.fn(),
  setOcrAreas: vi.fn(),
  setPendingFiles: vi.fn()
}));

vi.mock('../ocr/ocrWorkerPool', () => ({
  ocrWorkerPool: {}
}));

import { clearPlayerRuntimeRows, setPlayerRuntimeRows } from '@/lib/playerRuntimeCache';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useTableStore } from '@/store/useTableStore';

import { saveSettings } from '../storage/db';

import { renderPossessionClubList } from './possessionClubList';
import { bindPossessionModalListeners, openPossessionModal } from './possessionModal';

describe('possessionModal', () => {
  beforeEach(() => {
    document.body.innerHTML = `<div id="possession-club-list"></div>`;
    (window as any).collator = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });
    (window as any).normalizeDiacritics = (value: string) => value;
    (window as any).processor = {
      calculatedScores: [],
      getTeamPossession: (club: string) => (club === 'Legia' ? 55 : null),
      mergedData: [],
      teamPossessionMap: new Map(),
      normalizeClubName: (club: string) => club
    };
    clearPlayerRuntimeRows();
    useTableStore.setState({
      analysisReady: false,
      data: []
    });
  });

  it('saves the default possession to the settings record on Save', () => {
    document.body.innerHTML = `<div id="possession-modal"></div><button id="possession-save"></button>`;
    useSettingsStore.getState().applySettings({ defaultPossession: 62 });
    bindPossessionModalListeners();

    document.querySelector<HTMLButtonElement>('#possession-save')?.click();

    expect(saveSettings).toHaveBeenCalledWith(expect.objectContaining({ defaultPossession: 62 }));
  });

  it.each(['#possession-close', '#possession-close-x', '#possession-modal'])(
    'restores the default possession when closed without saving (%s)',
    (target) => {
      document.body.innerHTML = `
        <div id="possession-modal" class="hidden">
          <input id="possession-default-value" />
          <button id="possession-close"></button>
          <button id="possession-close-x"></button>
          <div id="possession-club-list"></div>
        </div>`;
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      useSettingsStore.getState().applySettings({ defaultPossession: 62 });
      bindPossessionModalListeners();
      openPossessionModal();
      const input = document.querySelector<HTMLInputElement>('#possession-default-value');
      if (!input) throw new Error('default possession input is missing');
      input.value = '70';
      input.dispatchEvent(new Event('change'));

      document.querySelector<HTMLElement>(target)?.click();

      expect(useSettingsStore.getState().settings.defaultPossession).toBe(62);
      expect(document.querySelector('#possession-modal')?.classList.contains('hidden')).toBe(true);
    }
  );

  it('shows the current default possession when the dialog opens', () => {
    document.body.innerHTML = `
      <div id="possession-modal" class="hidden">
        <input id="possession-default-value" />
        <div id="possession-club-list"></div>
      </div>`;
    useSettingsStore.getState().applySettings({ defaultPossession: 64 });

    openPossessionModal();

    expect(document.querySelector<HTMLInputElement>('#possession-default-value')?.value).toBe('64');
  });

  it('renders clubs from shared runtime rows before analysis', () => {
    setPlayerRuntimeRows([
      { club: 'Legia', uid: '1' },
      { Club: 'Lech', uid: '2' }
    ] as any[]);

    renderPossessionClubList('');

    expect(document.querySelector('#possession-club-list')?.textContent).toContain('Legia');
    expect(document.querySelector('#possession-club-list')?.textContent).toContain('Lech');
    expect(document.querySelector('#possession-club-list')?.textContent).toContain('55%');
  });

  it('prefers analyzed store rows when analysis is ready', () => {
    setPlayerRuntimeRows([{ club: 'Imported Club', uid: 'imported' }] as any[]);
    useTableStore.setState({
      analysisReady: true,
      data: [{ club: 'Analyzed Club', uid: 'analyzed' }] as any[]
    });

    renderPossessionClubList('');

    const content = document.querySelector('#possession-club-list')?.textContent ?? '';
    expect(content).toContain('Analyzed Club');
    expect(content).not.toContain('Imported Club');
  });
});
