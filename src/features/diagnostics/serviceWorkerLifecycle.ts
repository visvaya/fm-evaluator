export type ServiceWorkerUpdateState = 'applying' | 'hidden' | 'ready' | 'updated-elsewhere';

type UpdateWorker = EventTarget &
  Pick<ServiceWorker, 'state'> & {
    postMessage: (message: unknown) => void;
  };

type UpdateRegistration = EventTarget & {
  readonly installing: null | UpdateWorker;
  readonly waiting: null | UpdateWorker;
};

interface LifecycleOptions {
  registration: Pick<UpdateRegistration, 'waiting'>;
  reload: () => void;
}

interface WatchOptions {
  /** Whether an older release controls the page: on a first visit there is nothing to update. */
  isControlled: () => boolean;
  onChange: (state: ServiceWorkerUpdateState) => void;
  registration: UpdateRegistration;
  schedule: (callback: () => void, delayMs: number) => void;
}

// Right after an update the browser can report the new worker as waiting for a moment before it
// takes over; the bar must not flash then.
const READY_DELAY_MS = 1500;

// Workers this page asked to take over: their activation did not happen in another window.
const requested = new WeakSet<UpdateWorker>();

/**
 * Service worker update policy: a new worker waits until the user asks for it. Imported
 * players live only in memory, so the page never reloads by itself, neither when the first
 * install claims it nor after a background update; `applyUpdate` (a user action) activates
 * the waiting worker and reloads once that worker is active. Not on `controllerchange`: a page
 * loaded with a forced reload has no controller.
 */
export function attachServiceWorkerLifecycle({ registration, reload }: LifecycleOptions) {
  const applyUpdate = (): boolean => {
    const { waiting } = registration;
    if (!waiting) return false;
    if (!requested.has(waiting)) {
      requested.add(waiting);
      waiting.addEventListener('statechange', () => {
        if (waiting.state === 'activated') reload();
      });
    }
    waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  };
  return { applyUpdate };
}

/** Reports what the update bar should show, for as long as the page is open. */
export function watchServiceWorkerUpdate({
  isControlled,
  onChange,
  registration,
  schedule
}: WatchOptions) {
  // Workers the bar offers now.
  const shown = new WeakSet<UpdateWorker>();
  // Workers downloaded while an older release controlled this page. Another window can activate
  // one before the delay ends here: timers of a hidden tab run as rarely as once a minute.
  const downloaded = new WeakSet<UpdateWorker>();

  const showWhenStillWaiting = (worker: UpdateWorker) => {
    if (worker.state !== 'installed' || requested.has(worker) || !isControlled()) return;
    shown.add(worker);
    onChange('ready');
  };

  const report = (worker: UpdateWorker) => {
    if (worker.state === 'installed') {
      schedule(() => showWhenStillWaiting(worker), READY_DELAY_MS);
    } else if (worker.state === 'activated' && !requested.has(worker)) {
      if (shown.has(worker) || downloaded.has(worker)) onChange('updated-elsewhere');
      // The page still runs the older release when a later one replaces this worker.
      shown.delete(worker);
    } else if (worker.state === 'redundant' && (shown.has(worker) || requested.has(worker))) {
      // A newer worker that replaced this one is reported on its own.
      onChange('hidden');
    }
  };

  const follow = (worker: null | UpdateWorker) => {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && isControlled()) downloaded.add(worker);
      report(worker);
    });
    report(worker);
  };

  follow(registration.waiting);
  follow(registration.installing);
  registration.addEventListener('updatefound', () => follow(registration.installing));
}
