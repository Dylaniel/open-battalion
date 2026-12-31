'use client';

import { useEffect, useState } from 'react';
import {
  applyServiceWorkerUpdate,
  registerOpenBattalionSW,
  type ServiceWorkerLike,
} from '../utils/serviceWorker';

export default function ServiceWorkerRegistrar() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorkerLike | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | null = null;

    void registerOpenBattalionSW({
      onUpdateAvailable: (worker) => {
        if (!active) return;
        setWaitingWorker(worker);
        setDismissed(false);
      },
      onControllerChange: () => {
        window.location.reload();
      },
    }).then((dispose) => {
      if (!active) {
        dispose?.();
        return;
      }
      cleanup = dispose;
    });

    return () => {
      active = false;
      cleanup?.();
    };
  }, []);

  if (!waitingWorker || dismissed) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-2"
    >
      <div className="flex w-full max-w-[390px] items-center justify-between gap-2 rounded-card border border-of-border-strong bg-of-surface px-3 py-2 text-xs text-of-ink shadow-card dark:border-of-border-strong-dark dark:bg-of-surface-dark dark:text-of-ink-dark dark:shadow-card-dark">
        <span className="min-w-0 flex-1 font-medium">A new version of OpenBattalion is ready.</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              applyServiceWorkerUpdate(waitingWorker);
            }}
            className="rounded-control bg-of-primary px-2.5 py-1 font-semibold text-of-primary-ink hover:opacity-90 dark:bg-of-primary-dark dark:text-of-primary-ink-dark"
          >
            Reload
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="rounded-control border border-of-border-strong bg-of-inset px-2 py-1 font-medium text-of-muted hover:opacity-80 dark:border-of-border-strong-dark dark:bg-of-inset-dark dark:text-of-muted-dark"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
