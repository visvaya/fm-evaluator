import { beforeEach, describe, expect, it } from 'vitest';

import { defaultSettings } from '@/config/settingsModel';

import { getEffectiveMinMins, useSettingsStore } from './useSettingsStore';

beforeEach(() => {
  useSettingsStore.setState({ settings: { ...defaultSettings } });
});

describe('useSettingsStore', () => {
  describe('initial state', () => {
    it('starts with defaultSettings', () => {
      expect(useSettingsStore.getState().settings).toEqual(defaultSettings);
    });
  });

  describe('applySettings', () => {
    it('merges patch into existing settings (immutable)', () => {
      const before = useSettingsStore.getState().settings;

      useSettingsStore.getState().applySettings({ percentile: 80 });

      const after = useSettingsStore.getState().settings;
      expect(after.percentile).toBe(80);
      expect(after).not.toBe(before);
    });

    it('does not mutate unrelated fields', () => {
      useSettingsStore.getState().applySettings({ percentile: 80 });
      const settings = useSettingsStore.getState().settings;

      expect(settings.minMins).toBe(defaultSettings.minMins);
      expect(settings.normalizeAttr).toBe(defaultSettings.normalizeAttr);
      expect(settings.pAdjEnabled).toBe(defaultSettings.pAdjEnabled);
    });

    it('supports partial updates with multiple fields', () => {
      useSettingsStore.getState().applySettings({ minMins: 300, percentile: 85 });
      const settings = useSettingsStore.getState().settings;

      expect(settings.percentile).toBe(85);
      expect(settings.minMins).toBe(300);
    });

    it('accepts null for minMins and adaptiveMinMins', () => {
      useSettingsStore.getState().applySettings({ adaptiveMinMins: 270, minMins: 300 });
      useSettingsStore.getState().applySettings({ adaptiveMinMins: null, minMins: null });

      const settings = useSettingsStore.getState().settings;
      expect(settings.minMins).toBeNull();
      expect(settings.adaptiveMinMins).toBeNull();
    });
  });

  describe('getEffectiveMinMins', () => {
    it('uses the automatic threshold until the user sets one', () => {
      useSettingsStore.getState().applySettings({ adaptiveMinMins: 270, minMins: null });
      expect(getEffectiveMinMins()).toBe(270);

      useSettingsStore.getState().applySettings({ minMins: 90 });
      expect(getEffectiveMinMins()).toBe(90);
    });
  });

  describe('initFromLoaded', () => {
    it('replaces a stored percentile that is not a number', () => {
      useSettingsStore.getState().initFromLoaded({ percentile: Number.NaN });

      expect(useSettingsStore.getState().settings.percentile).toBe(95);
    });

    it('merges loaded partial into current settings', () => {
      useSettingsStore.getState().initFromLoaded({ percentile: 75, normalizeTotal: true });
      const settings = useSettingsStore.getState().settings;

      expect(settings.percentile).toBe(75);
      expect(settings.normalizeTotal).toBe(true);
      expect(settings.minMins).toBe(defaultSettings.minMins);
    });

    it('does not overwrite unspecified fields', () => {
      useSettingsStore.getState().applySettings({ pAdjEnabled: false });
      useSettingsStore.getState().initFromLoaded({ percentile: 75 });

      expect(useSettingsStore.getState().settings.pAdjEnabled).toBe(false);
    });

    it('handles empty object without error', () => {
      expect(() => useSettingsStore.getState().initFromLoaded({})).not.toThrow();
      expect(useSettingsStore.getState().settings).toEqual(defaultSettings);
    });
  });
});
