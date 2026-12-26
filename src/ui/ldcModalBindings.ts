/* eslint-disable @typescript-eslint/no-floating-promises, @typescript-eslint/no-misused-promises -- Legacy LDC modal actions still bridge DOM-owned inputs and mutable singleton settings. */

import { t } from '@/i18n';
import { errorText } from '@/utils/errorText';

import { loadDefaultLDCData } from '../computing/ldc';
import { ldcSettings } from '../config/ldcConfig';

import { showAlertModal, showConfirmModal } from './ldcModalHelpers';
import { saveLDCSettings } from './ldcSettings';

interface AttachLoadDefaultButtonOptions {
  calculateLDC: () => void;
  onSettingsChanged: () => void;
}

export async function loadDefaultLeaguesAction(
  options: AttachLoadDefaultButtonOptions
): Promise<void> {
  return new Promise((resolve) => {
    showConfirmModal(
      t('ldc_default_leagues_confirm_title'),
      t('ldc_default_leagues_confirm_msg'),
      async () => {
        try {
          const defaultLeagues = await loadDefaultLDCData();

          if (defaultLeagues.length === 0) {
            showAlertModal(t('ldc_load_error_title'), t('ldc_load_error_msg'));
            return;
          }

          ldcSettings.leagues = defaultLeagues;
          ldcSettings.leagues.forEach((league, index) => (league.rank = index + 1));
          options.calculateLDC();
          saveLDCSettings();
          options.onSettingsChanged();
          showAlertModal(
            t('ldc_default_leagues_loaded_title'),
            t('ldc_default_leagues_loaded_msg', 'ui', { count: defaultLeagues.length })
          );
        } catch (error) {
          console.error('Error loading default leagues:', error);
          showAlertModal(
            t('ldc_load_error_title'),
            t('ldc_default_leagues_error_msg', 'ui', { error: errorText(error) })
          );
          if ((window as any).addAudit) {
            (window as any).addAudit('ldc_load_default_error', { error: String(error) }, 'error');
          }
        } finally {
          resolve();
        }
      },
      () => {
        resolve();
      }
    );
  });
}
