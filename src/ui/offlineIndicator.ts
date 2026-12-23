/**
 * Network state behind the window globals; the visible banner is components/NetworkBanner.tsx.
 */

export type NetworkState = 'offline' | 'online';

export interface OfflineIndicatorConfig {
  onStateChange?: (online: boolean) => void;
}

class OfflineIndicator {
  private listeners = new Set<(state: NetworkState) => void>();
  private state: NetworkState = 'online';
  private config: OfflineIndicatorConfig;

  constructor(config: OfflineIndicatorConfig = {}) {
    this.config = config;
    this.state = navigator.onLine ? 'online' : 'offline';
  }

  getState(): NetworkState {
    return this.state;
  }

  init(): void {
    this.bindEvents();
  }

  isOffline(): boolean {
    return this.state === 'offline';
  }

  isOnline(): boolean {
    return this.state === 'online';
  }

  subscribe(listener: (state: NetworkState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private bindEvents(): void {
    window.addEventListener('online', () => this.handleChange('online'));
    window.addEventListener('offline', () => this.handleChange('offline'));
  }

  private handleChange(state: NetworkState): void {
    this.setState(state);
    this.config.onStateChange?.(state === 'online');
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (error) {
        console.error('[OfflineIndicator] Listener error:', error);
      }
    }
  }

  private setState(newState: NetworkState): void {
    if (this.state !== newState) {
      this.state = newState;
      this.notify();
    }
  }
}

// Singleton instance
let instance: null | OfflineIndicator = null;

export function getNetworkState(): NetworkState {
  return getOfflineIndicator().getState();
}

export function getOfflineIndicator(config?: OfflineIndicatorConfig): OfflineIndicator {
  if (!instance) {
    instance = new OfflineIndicator(config);
  }
  return instance;
}

export function initOfflineIndicator(config?: OfflineIndicatorConfig): void {
  getOfflineIndicator(config).init();
}

export function isOffline(): boolean {
  return getOfflineIndicator().isOffline();
}

export function isOnline(): boolean {
  return getOfflineIndicator().isOnline();
}

// Export to window
if (typeof window !== 'undefined') {
  (window as any).offlineIndicator = {
    get: getOfflineIndicator,
    getState: getNetworkState,
    init: initOfflineIndicator,
    isOffline,
    isOnline
  };
}
