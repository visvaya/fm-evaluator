// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { showLanguageChoiceModal } from './languageModal';

const { setLanguage } = vi.hoisted(() => ({ setLanguage: vi.fn() }));

vi.mock('../i18n/updateUi', () => ({ setLanguage }));
vi.mock('../lib/legacyActionBridge', () => ({ continueImportFlowProcessing: vi.fn() }));

const uiButton = () => document.querySelector<HTMLButtonElement>('#language-choice-ui-btn');

describe('language choice dialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = `
      <div id="language-choice-modal">
        <h2 id="language-choice-title"></h2>
        <p id="language-choice-message"></p>
        <p id="language-choice-question"></p>
        <button id="language-choice-ui-btn"></button>
        <button id="language-choice-file-btn"></button>
      </div>`;
  });

  it('switches to the language of the latest dialog, not of an earlier one', () => {
    showLanguageChoiceModal('de', 'en');
    uiButton()?.click();
    showLanguageChoiceModal('de', 'pl');
    setLanguage.mockClear();
    uiButton()?.click();

    expect(setLanguage.mock.calls).toEqual([['pl']]);
  });
});
