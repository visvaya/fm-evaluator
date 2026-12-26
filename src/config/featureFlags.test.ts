// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { silenceConsole } from '../test/silenceConsole';

import { FeatureFlags, type FeatureName } from './featureFlags';

// Reset singleton between tests
let ff: FeatureFlags;

function resetSingleton() {
  // Access the module-level variable to reset it
  // We create a fresh instance each time via direct constructor
  ff = new FeatureFlags();
}

describe('FeatureFlags', () => {
  beforeEach(() => {
    vi.stubGlobal('crossOriginIsolated', true);
    vi.stubGlobal('indexedDB', {});
    vi.stubGlobal('navigator', {
      ...navigator,
      connection: undefined,
      hardwareConcurrency: 8,
      language: 'en',
      languages: ['en'],
      onLine: true
    });
    localStorage.clear();
    resetSingleton();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('profile detection', () => {
    it('should detect full profile when cross-origin isolated + IDB', () => {
      expect(ff.getProfile()).toBe('full');
    });

    it('should detect ts-only when no cross-origin isolation', () => {
      vi.stubGlobal('crossOriginIsolated', false);
      ff = new FeatureFlags();
      expect(ff.getProfile()).toBe('ts-only');
    });

    it('should detect ts-only when no indexedDB', () => {
      vi.stubGlobal('indexedDB', undefined);
      ff = new FeatureFlags();
      expect(ff.getProfile()).toBe('ts-only');
    });

    it('should detect lite when saveData is true', () => {
      vi.stubGlobal('navigator', {
        ...navigator,
        connection: { saveData: true },
        hardwareConcurrency: 8,
        language: 'en',
        languages: ['en'],
        onLine: true
      });
      ff = new FeatureFlags();
      expect(ff.getProfile()).toBe('lite');
    });

    it('should detect lite when slow connection', () => {
      vi.stubGlobal('navigator', {
        ...navigator,
        connection: { effectiveType: 'slow-2g' },
        hardwareConcurrency: 8,
        language: 'en',
        languages: ['en'],
        onLine: true
      });
      ff = new FeatureFlags();
      expect(ff.getProfile()).toBe('lite');
    });

    it('should detect lite when low hardware concurrency', () => {
      vi.stubGlobal('navigator', {
        ...navigator,
        connection: undefined,
        hardwareConcurrency: 2,
        language: 'en',
        languages: ['en'],
        onLine: true
      });
      ff = new FeatureFlags();
      expect(ff.getProfile()).toBe('lite');
    });
  });

  describe('isEnabled', () => {
    it('should enable workerParser in auto mode with full profile', () => {
      expect(ff.isEnabled('workerParser')).toBe(true);
    });

    it('should disable workerParser when not isolated', () => {
      vi.stubGlobal('crossOriginIsolated', false);
      ff = new FeatureFlags();
      expect(ff.isEnabled('workerParser')).toBe(false);
    });

    it('should disable workerParser in auto mode without IndexedDB', () => {
      vi.stubGlobal('indexedDB', undefined);
      ff = new FeatureFlags();
      expect(ff.isEnabled('workerParser')).toBe(false);
    });
  });

  describe('overrides', () => {
    it('should allow disabling via override', () => {
      ff.setOverride('workerParser', 'disabled');
      expect(ff.isEnabled('workerParser')).toBe(false);
    });

    it('should clear an override with null', () => {
      ff.setOverride('workerParser', 'disabled');
      ff.setOverride('workerParser', null);
      expect(ff.isEnabled('workerParser')).toBe(true);
    });

    it('should clearOverride by name', () => {
      ff.setOverride('workerParser', 'disabled');
      ff.clearOverride('workerParser');
      expect(ff.isEnabled('workerParser')).toBe(true);
    });

    it('should clearAllOverrides', () => {
      ff.setOverride('workerParser', 'disabled');
      ff.clearAllOverrides();
      expect(ff.isEnabled('workerParser')).toBe(true);
    });

    it('should persist override to localStorage', () => {
      ff.setOverride('workerParser', 'disabled');
      const stored = JSON.parse(localStorage.getItem('fm-feature-flags'));
      expect(stored.overrides.workerParser).toBe('disabled');
    });

    it('should not allow enabling when hard requirement missing (COOP)', () => {
      vi.stubGlobal('crossOriginIsolated', false);
      ff = new FeatureFlags();
      ff.setOverride('workerParser', 'enabled');
      // Hard requirement blocks even explicit enable
      expect(ff.isEnabled('workerParser')).toBe(false);
    });
  });

  describe('killSwitch', () => {
    it('should disable specified features', () => {
      const consoleWarn = silenceConsole('warn', '[FeatureFlags] Kill-switch activated for:');
      ff.killSwitch(['workerParser']);
      expect(ff.isEnabled('workerParser')).toBe(false);
      expect(consoleWarn).toHaveBeenCalledWith(
        expect.stringContaining('[FeatureFlags] Kill-switch activated for:')
      );
    });
  });

  describe('subscribe', () => {
    it('should notify listeners on override change', () => {
      const spy = vi.fn();
      ff.subscribe(spy);
      ff.setOverride('workerParser', 'disabled');
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('should return unsubscribe function', () => {
      const spy = vi.fn();
      const unsub = ff.subscribe(spy);
      unsub();
      ff.setOverride('workerParser', 'disabled');
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('getState / getDefinitions', () => {
    it('should return current state for a feature', () => {
      expect(ff.getState('workerParser')).toBe('auto');
    });

    it('lists only switches that something in the app reads', () => {
      expect(ff.getDefinitions().map((definition) => definition.name)).toEqual(['workerParser']);
    });

    it('should return definition by name', () => {
      expect(ff.getDefinition('workerParser')?.requiresCrossOriginIsolated).toBe(true);
    });

    it('should return undefined for unknown definition', () => {
      expect(ff.getDefinition('nonexistent' as FeatureName)).toBeUndefined();
    });
  });

  describe('getSnapshot', () => {
    it('should return a snapshot of current state', () => {
      const snapshot = ff.getSnapshot();
      expect(snapshot).toHaveProperty('flags');
      expect(snapshot).toHaveProperty('overrides');
      expect(snapshot).toHaveProperty('computed');
      expect(snapshot).toHaveProperty('profile');
      expect(snapshot).toHaveProperty('lastUpdated');
    });
  });

  describe('refresh', () => {
    it('should re-detect profile on refresh', () => {
      expect(ff.getProfile()).toBe('full');
      vi.stubGlobal('crossOriginIsolated', false);
      ff.refresh();
      expect(ff.getProfile()).toBe('ts-only');
    });

    it('should notify listeners when profile changes on refresh', () => {
      const spy = vi.fn();
      ff.subscribe(spy);
      vi.stubGlobal('crossOriginIsolated', false);
      ff.refresh();
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('should not notify when profile unchanged', () => {
      const spy = vi.fn();
      ff.subscribe(spy);
      ff.refresh();
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('toDebugString', () => {
    it('should return formatted debug output', () => {
      const debug = ff.toDebugString();
      expect(debug).toContain('Profile:');
      expect(debug).toContain('Features:');
      expect(debug).toContain('workerParser');
    });
  });

  describe('load from storage', () => {
    it('should load overrides from localStorage on init', () => {
      localStorage.setItem(
        'fm-feature-flags',
        // A name stored by an earlier version is ignored.
        JSON.stringify({ overrides: { webVitals: 'enabled', workerParser: 'disabled' } })
      );
      ff = new FeatureFlags();
      expect(ff.isEnabled('workerParser')).toBe(false);
    });

    it('should handle corrupted localStorage gracefully', () => {
      localStorage.setItem('fm-feature-flags', '{invalid json');
      expect(() => new FeatureFlags()).not.toThrow();
    });
  });
});
