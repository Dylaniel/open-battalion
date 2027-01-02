export const DEFAULT_SW_URL = '/sw.js';

export interface ServiceWorkerLike {
  state: string;
  postMessage: (message: { type: 'SKIP_WAITING' }) => void;
  addEventListener: (type: 'statechange', listener: () => void) => void;
  removeEventListener: (type: 'statechange', listener: () => void) => void;
}

export interface ServiceWorkerRegistrationLike {
  waiting: ServiceWorkerLike | null;
  installing: ServiceWorkerLike | null;
  addEventListener: (type: 'updatefound', listener: () => void) => void;
  removeEventListener: (type: 'updatefound', listener: () => void) => void;
}

export interface ServiceWorkerContainerLike {
  controller: unknown;
  register: (scriptURL: string) => Promise<ServiceWorkerRegistrationLike>;
  addEventListener: (type: 'controllerchange', listener: () => void) => void;
  removeEventListener: (type: 'controllerchange', listener: () => void) => void;
}

export interface RegisterOpenBattalionSWOptions {
  container?: ServiceWorkerContainerLike | null;
  isProduction?: boolean;
  scriptUrl?: string;
  onUpdateAvailable?: (worker: ServiceWorkerLike) => void;
  onControllerChange?: () => void;
}

function getDefaultContainer(): ServiceWorkerContainerLike | null {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  return navigator.serviceWorker as unknown as ServiceWorkerContainerLike;
}

/** Posts `{ type: 'SKIP_WAITING' }` to a waiting service worker without throwing. */
export function applyServiceWorkerUpdate(
  worker: Pick<ServiceWorkerLike, 'postMessage'> | null | undefined
): boolean {
  if (!worker) return false;
  try {
    worker.postMessage({ type: 'SKIP_WAITING' });
    return true;
  } catch {
    return false;
  }
}

/** Guards a reload callback so controllerchange transitions trigger at most once. */
export function createSingleReloadHandler(reload: () => void): () => void {
  let refreshing = false;
  return () => {
    if (refreshing) return;
    refreshing = true;
    reload();
  };
}

/**
 * Registers the OpenBattalion service worker in production when supported, watches for waiting
 * updates (only when an active controller already exists), and guards `controllerchange` reloads
 * so initial controller claiming is ignored and subsequent upgrades fire at most once. Never
 * throws. Returns a cleanup function or `null`.
 */
export async function registerOpenBattalionSW(
  options: RegisterOpenBattalionSWOptions = {}
): Promise<(() => void) | null> {
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';
  if (!isProduction) return null;

  const container = 'container' in options ? (options.container ?? null) : getDefaultContainer();
  if (!container) return null;

  const scriptUrl = options.scriptUrl ?? DEFAULT_SW_URL;
  const reloadOnce = createSingleReloadHandler(() => {
    options.onControllerChange?.();
  });
  let hadController = Boolean(container.controller);
  const controllerHandler = (): void => {
    if (!hadController) {
      hadController = true;
      return;
    }
    reloadOnce();
  };

  let disposed = false;
  let registration: ServiceWorkerRegistrationLike | null = null;
  let updateFoundListener: (() => void) | null = null;
  const stateCleanups: Array<() => void> = [];

  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    container.removeEventListener('controllerchange', controllerHandler);
    if (registration && updateFoundListener) {
      registration.removeEventListener('updatefound', updateFoundListener);
    }
    while (stateCleanups.length > 0) {
      stateCleanups.pop()?.();
    }
  };

  container.addEventListener('controllerchange', controllerHandler);

  try {
    registration = await container.register(scriptUrl);
  } catch {
    cleanup();
    return null;
  }

  if (disposed) {
    return null;
  }

  if (registration.waiting && container.controller) {
    options.onUpdateAvailable?.(registration.waiting);
  }

  updateFoundListener = (): void => {
    const installing = registration?.installing;
    if (!installing) return;
    const onStateChange = (): void => {
      if (installing.state === 'installed' && container.controller) {
        options.onUpdateAvailable?.(installing);
      }
      if (installing.state === 'installed' || installing.state === 'redundant') {
        installing.removeEventListener('statechange', onStateChange);
      }
    };
    installing.addEventListener('statechange', onStateChange);
    stateCleanups.push(() => installing.removeEventListener('statechange', onStateChange));
  };

  registration.addEventListener('updatefound', updateFoundListener);
  return cleanup;
}
