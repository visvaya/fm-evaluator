/**
 * Feature Flags & Kill-Switch System
 * Switches for features that can be turned off, with localStorage overrides.
 */

export interface FeatureConfig {
  defaultState: FeatureState;
  description: string;
  name: FeatureName;
  requiresCrossOriginIsolated?: boolean;
}

export interface FeatureFlagsState {
  computed: Record<FeatureName, boolean>;
  flags: Record<FeatureName, FeatureState>;
  lastUpdated: number;
  overrides: Partial<Record<FeatureName, FeatureState>>;
  profile: 'full' | 'lite' | 'ts-only';
}

export type FeatureName = 'workerParser';

export type FeatureState = 'auto' | 'disabled' | 'enabled';

const STORAGE_KEY = 'fm-feature-flags';

export interface RuntimeSignals {
  crossOriginIsolated: boolean;
  effectiveType: string | undefined;
  hasIndexedDb: boolean;
  lowHardware: boolean;
  saveData: boolean;
  slowConnection: boolean;
}

/** What the browser and the server allow; the runtime profile follows from it alone. */
export function readRuntimeSignals(): RuntimeSignals {
  const { connection } = navigator as Navigator & {
    connection?: { effectiveType?: unknown; saveData?: unknown };
  };
  const effectiveType =
    typeof connection?.effectiveType === 'string' ? connection.effectiveType : undefined;
  const cores = navigator.hardwareConcurrency;

  return {
    crossOriginIsolated: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated,
    effectiveType,
    hasIndexedDb: typeof indexedDB !== 'undefined',
    lowHardware: typeof cores === 'number' && cores > 0 && cores <= 2,
    saveData: connection?.saveData === true,
    slowConnection: effectiveType === '2g' || effectiveType === 'slow-2g'
  };
}

export function profileOf(signals: RuntimeSignals): FeatureFlagsState['profile'] {
  if (!signals.crossOriginIsolated || !signals.hasIndexedDb) return 'ts-only';
  if (signals.saveData || signals.slowConnection || signals.lowHardware) return 'lite';
  return 'full';
}

const FEATURE_DEFINITIONS: FeatureConfig[] = [
  {
    defaultState: 'auto',
    description: 'Parser running in Web Worker',
    name: 'workerParser',
    requiresCrossOriginIsolated: true
  }
];

class FeatureFlags {
  private definitions: Map<FeatureName, FeatureConfig>;
  private listeners = new Set<(state: FeatureFlagsState) => void>();
  private state: FeatureFlagsState;

  constructor() {
    this.definitions = new Map(FEATURE_DEFINITIONS.map((d) => [d.name, d]));
    this.state = this.initState();
  }

  clearAllOverrides(): void {
    this.state.overrides = {};
    this.state.computed = this.computeEffectiveFlags(
      this.state.flags,
      this.state.overrides,
      this.state.profile
    );
    this.state.lastUpdated = Date.now();

    this.saveToStorage();
    this.notify();

    console.log('[FeatureFlags] All overrides cleared');
  }

  clearOverride(name: FeatureName): void {
    this.setOverride(name, null);
  }

  getDefinition(name: FeatureName): FeatureConfig | undefined {
    return this.definitions.get(name);
  }

  getDefinitions(): FeatureConfig[] {
    return [...FEATURE_DEFINITIONS];
  }

  getProfile(): 'full' | 'lite' | 'ts-only' {
    return this.state.profile;
  }

  getSnapshot(): FeatureFlagsState {
    return { ...this.state };
  }

  getState(name: FeatureName): FeatureState {
    return this.state.overrides[name] || this.state.flags[name];
  }

  isEnabled(name: FeatureName): boolean {
    return this.state.computed[name] ?? false;
  }

  killSwitch(names: FeatureName[]): void {
    for (const name of names) {
      this.state.overrides[name] = 'disabled';
    }

    this.state.computed = this.computeEffectiveFlags(
      this.state.flags,
      this.state.overrides,
      this.state.profile
    );
    this.state.lastUpdated = Date.now();

    this.saveToStorage();
    this.notify();

    console.warn(`[FeatureFlags] Kill-switch activated for: ${names.join(', ')}`);
  }

  refresh(): void {
    const newProfile = profileOf(readRuntimeSignals());
    if (newProfile !== this.state.profile) {
      this.state.profile = newProfile;
      this.state.computed = this.computeEffectiveFlags(
        this.state.flags,
        this.state.overrides,
        newProfile
      );
      this.state.lastUpdated = Date.now();
      this.notify();
    }
  }

  setOverride(name: FeatureName, state: FeatureState | null): void {
    if (state === null) {
      delete this.state.overrides[name];
    } else {
      this.state.overrides[name] = state;
    }

    this.state.computed = this.computeEffectiveFlags(
      this.state.flags,
      this.state.overrides,
      this.state.profile
    );
    this.state.lastUpdated = Date.now();

    this.saveToStorage();
    this.notify();

    console.log(`[FeatureFlags] ${name} set to ${state ?? 'auto (cleared)'}`);
  }

  subscribe(listener: (state: FeatureFlagsState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  toDebugString(): string {
    const lines = [`Profile: ${this.state.profile}`, '', 'Features:'];

    for (const def of FEATURE_DEFINITIONS) {
      const enabled = this.state.computed[def.name];
      const override = this.state.overrides[def.name];
      const status = enabled ? '✓' : '✗';
      const overrideInfo = override ? ` [override: ${override}]` : '';
      lines.push(`  ${status} ${def.name}: ${enabled}${overrideInfo}`);
    }

    return lines.join('\n');
  }

  private computeEffectiveFlags(
    flags: Record<FeatureName, FeatureState>,
    overrides: Partial<Record<FeatureName, FeatureState>>,
    profile: 'full' | 'lite' | 'ts-only'
  ): Record<FeatureName, boolean> {
    const result: Record<FeatureName, boolean> = {} as any;
    const crossOrigin = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;

    for (const def of FEATURE_DEFINITIONS) {
      const state = overrides[def.name] || flags[def.name];
      // The isolation requirement blocks an explicit enable too; the profile only limits auto.
      const blocked =
        def.requiresCrossOriginIsolated &&
        (!crossOrigin || (state !== 'enabled' && profile === 'ts-only'));
      result[def.name] = state !== 'disabled' && !blocked;
    }

    return result;
  }

  private initState(): FeatureFlagsState {
    const stored = this.loadFromStorage();
    const profile = profileOf(readRuntimeSignals());
    const flags: Record<FeatureName, FeatureState> = {} as any;
    const overrides: Partial<Record<FeatureName, FeatureState>> = stored?.overrides || {};

    for (const def of FEATURE_DEFINITIONS) {
      flags[def.name] = def.defaultState;
    }

    const computed = this.computeEffectiveFlags(flags, overrides, profile);

    return {
      computed,
      flags,
      lastUpdated: Date.now(),
      overrides,
      profile
    };
  }

  private loadFromStorage(): null | Partial<FeatureFlagsState> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (error) {
        console.error('[FeatureFlags] Listener error:', error);
      }
    }
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          lastUpdated: this.state.lastUpdated,
          overrides: this.state.overrides
        })
      );
    } catch {
      console.warn('[FeatureFlags] Failed to save to localStorage');
    }
  }
}

// Singleton instance
let instance: FeatureFlags | null = null;

export function getFeatureFlags(): FeatureFlags {
  if (!instance) {
    instance = new FeatureFlags();
  }
  return instance;
}

export function isFeatureEnabled(name: FeatureName): boolean {
  return getFeatureFlags().isEnabled(name);
}

export function killSwitchFeatures(names: FeatureName[]): void {
  getFeatureFlags().killSwitch(names);
}

export function setFeatureOverride(name: FeatureName, state: FeatureState | null): void {
  getFeatureFlags().setOverride(name, state);
}

// Export to window for debugging
if (typeof window !== 'undefined') {
  (window as any).featureFlags = {
    debug: () => console.log(getFeatureFlags().toDebugString()),
    get: getFeatureFlags,
    isEnabled: isFeatureEnabled,
    killSwitch: killSwitchFeatures,
    setOverride: setFeatureOverride
  };
}

export { FeatureFlags };
