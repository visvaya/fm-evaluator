import { describe, expect, it, vi } from 'vitest';

import {
  attachServiceWorkerLifecycle,
  watchServiceWorkerUpdate,
  type ServiceWorkerUpdateState
} from './serviceWorkerLifecycle';

class FakeWorker extends EventTarget {
  postMessage = vi.fn<(message: unknown) => void>();
  state: ServiceWorkerState;

  constructor(state: ServiceWorkerState = 'installed') {
    super();
    this.state = state;
  }
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
}

function moveTo(worker: FakeWorker, state: ServiceWorkerState) {
  worker.state = state;
  worker.dispatchEvent(new Event('statechange'));
}

function findUpdate(registration: FakeRegistration) {
  const worker = new FakeWorker('installing');
  registration.installing = worker;
  registration.dispatchEvent(new Event('updatefound'));
  return worker;
}

function createScheduler() {
  const callbacks: (() => void)[] = [];
  const schedule = vi.fn((callback: () => void, _delayMs: number) => {
    callbacks.push(callback);
  });
  return {
    advance() {
      callbacks.splice(0).forEach((callback) => callback());
    },
    schedule
  };
}

function watchHarness({
  controlled = true,
  waiting = null
}: { controlled?: boolean; waiting?: FakeWorker | null } = {}) {
  const registration = new FakeRegistration();
  registration.waiting = waiting;
  const scheduler = createScheduler();
  const states: ServiceWorkerUpdateState[] = [];
  watchServiceWorkerUpdate({
    isControlled: () => controlled,
    onChange: (state) => states.push(state),
    registration,
    schedule: scheduler.schedule
  });
  return { registration, scheduler, states };
}

function createLifecycleHarness(waiting: FakeWorker | null = null) {
  const registration = new FakeRegistration();
  registration.waiting = waiting;
  const reload = vi.fn();
  const lifecycle = attachServiceWorkerLifecycle({ registration, reload });
  return { lifecycle, registration, reload };
}

describe('watchServiceWorkerUpdate', () => {
  it('shows a worker that is already waiting once the delay passes', () => {
    const worker = new FakeWorker();
    const { scheduler, states } = watchHarness({ waiting: worker });

    expect(scheduler.schedule).toHaveBeenCalledWith(expect.any(Function), 1500);
    expect(states).toEqual([]);

    scheduler.advance();

    expect(states).toEqual(['ready']);
  });

  it('shows a worker found after the page opened', () => {
    const { registration, scheduler, states } = watchHarness();
    const worker = findUpdate(registration);
    registration.waiting = worker;
    registration.installing = null;
    moveTo(worker, 'installed');
    scheduler.advance();

    expect(states).toEqual(['ready']);
  });

  it('shows nothing when the worker leaves waiting within the delay', () => {
    const worker = new FakeWorker();
    const { registration, scheduler, states } = watchHarness({ waiting: worker });

    registration.waiting = null;
    moveTo(worker, 'activating');
    moveTo(worker, 'activated');
    scheduler.advance();

    expect(states).toEqual([]);
  });

  it('shows nothing on the first visit', () => {
    const worker = new FakeWorker();
    const { scheduler, states } = watchHarness({ controlled: false, waiting: worker });

    scheduler.advance();
    moveTo(worker, 'activated');
    scheduler.advance();

    expect(states).toEqual([]);
  });

  it('reports an update activated elsewhere', () => {
    const worker = new FakeWorker();
    const { registration, scheduler, states } = watchHarness({ waiting: worker });
    scheduler.advance();

    registration.waiting = null;
    moveTo(worker, 'activated');

    expect(states).toEqual(['ready', 'updated-elsewhere']);
  });

  it('reports an update that another window applied before the delay ended', () => {
    const { registration, scheduler, states } = watchHarness();
    const worker = findUpdate(registration);

    moveTo(worker, 'installed');
    moveTo(worker, 'activated');
    scheduler.advance();

    expect(states).toEqual(['updated-elsewhere']);
  });

  it('keeps asking for a refresh when another window applies one more update', () => {
    const { registration, scheduler, states } = watchHarness();
    const second = findUpdate(registration);
    moveTo(second, 'installed');
    scheduler.advance();
    moveTo(second, 'activated');
    const third = findUpdate(registration);

    moveTo(third, 'installed');
    moveTo(second, 'redundant');
    moveTo(third, 'activated');

    expect(states).toEqual(['ready', 'updated-elsewhere', 'updated-elsewhere']);
  });

  it('shows nothing when the first install activates', () => {
    const { registration, scheduler, states } = watchHarness({ controlled: false });
    const worker = findUpdate(registration);

    moveTo(worker, 'installed');
    moveTo(worker, 'activated');
    scheduler.advance();

    expect(states).toEqual([]);
  });

  it('does not report our own activation as elsewhere', () => {
    const worker = new FakeWorker();
    const { scheduler, states } = watchHarness({ waiting: worker });
    scheduler.advance();
    const { lifecycle } = createLifecycleHarness(worker);

    lifecycle.applyUpdate();
    moveTo(worker, 'activating');
    moveTo(worker, 'activated');

    expect(states).toEqual(['ready']);
  });

  it('returns to hidden when the waiting worker becomes redundant', () => {
    const worker = new FakeWorker();
    const { registration, scheduler, states } = watchHarness({ waiting: worker });
    scheduler.advance();

    registration.waiting = null;
    moveTo(worker, 'redundant');

    expect(states).toEqual(['ready', 'hidden']);
  });

  it('replaces a shown worker by a newer one after the delay', () => {
    const older = new FakeWorker();
    const { registration, scheduler, states } = watchHarness({ waiting: older });
    scheduler.advance();
    const newer = findUpdate(registration);

    moveTo(older, 'redundant');
    moveTo(newer, 'installed');
    scheduler.advance();

    expect(states).toEqual(['ready', 'hidden', 'ready']);
  });

  it('keeps showing a waiting worker when a newer download fails', () => {
    const { registration, scheduler, states } = watchHarness({ waiting: new FakeWorker() });
    scheduler.advance();
    const failed = findUpdate(registration);

    moveTo(failed, 'redundant');

    expect(states).toEqual(['ready']);
  });

  it('hides the bar when the requested worker is dropped', () => {
    const worker = new FakeWorker();
    const { registration, scheduler, states } = watchHarness({ waiting: worker });
    scheduler.advance();
    attachServiceWorkerLifecycle({ registration, reload: vi.fn() }).applyUpdate();

    moveTo(worker, 'redundant');

    expect(states).toEqual(['ready', 'hidden']);
  });
});

describe('attachServiceWorkerLifecycle', () => {
  it('does not activate or reload after a background update', () => {
    const waiting = new FakeWorker();
    const { registration, reload } = createLifecycleHarness(waiting);

    registration.dispatchEvent(new Event('updatefound'));
    moveTo(waiting, 'activated');

    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('activates the waiting worker and reloads once, also after two clicks', () => {
    const waiting = new FakeWorker();
    const { lifecycle, reload } = createLifecycleHarness(waiting);

    expect(lifecycle.applyUpdate()).toBe(true);
    expect(lifecycle.applyUpdate()).toBe(true);
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    moveTo(waiting, 'activating');
    expect(reload).not.toHaveBeenCalled();
    moveTo(waiting, 'activated');

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload when the requested worker becomes redundant', () => {
    const waiting = new FakeWorker();
    const { lifecycle, reload } = createLifecycleHarness(waiting);

    expect(lifecycle.applyUpdate()).toBe(true);
    moveTo(waiting, 'redundant');

    expect(reload).not.toHaveBeenCalled();
  });

  it('reports no update when nothing is waiting', () => {
    const { lifecycle } = createLifecycleHarness();

    expect(lifecycle.applyUpdate()).toBe(false);
  });
});
