import { describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_SW_URL,
  applyServiceWorkerUpdate,
  createSingleReloadHandler,
  registerOpenBattalionSW,
  type ServiceWorkerContainerLike,
  type ServiceWorkerLike,
  type ServiceWorkerRegistrationLike,
} from './serviceWorker';

class FakeWorker implements ServiceWorkerLike {
  state: string;
  posted: Array<{ type: 'SKIP_WAITING' }> = [];
  private listeners = new Set<() => void>();

  constructor(initialState = 'installing') {
    this.state = initialState;
  }

  postMessage(message: { type: 'SKIP_WAITING' }): void {
    this.posted.push(message);
  }

  addEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  emitState(nextState: string): void {
    this.state = nextState;
    for (const listener of Array.from(this.listeners)) listener();
  }
}

class FakeRegistration implements ServiceWorkerRegistrationLike {
  waiting: ServiceWorkerLike | null;
  installing: ServiceWorkerLike | null;
  private listeners = new Set<() => void>();

  constructor(
    waiting: ServiceWorkerLike | null = null,
    installing: ServiceWorkerLike | null = null
  ) {
    this.waiting = waiting;
    this.installing = installing;
  }

  addEventListener(_type: 'updatefound', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'updatefound', listener: () => void): void {
    this.listeners.delete(listener);
  }

  emitUpdateFound(nextInstalling: ServiceWorkerLike): void {
    this.installing = nextInstalling;
    for (const listener of Array.from(this.listeners)) listener();
  }
}

class FakeContainer implements ServiceWorkerContainerLike {
  controller: unknown;
  register: (scriptURL: string) => Promise<ServiceWorkerRegistrationLike>;
  private listeners = new Set<() => void>();

  constructor(
    controller: unknown,
    register: (scriptURL: string) => Promise<ServiceWorkerRegistrationLike>
  ) {
    this.controller = controller;
    this.register = register;
  }

  addEventListener(_type: 'controllerchange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'controllerchange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  emitControllerChange(): void {
    for (const listener of Array.from(this.listeners)) listener();
  }
}

describe('serviceWorker registration helper', () => {
  it('skips registration outside production', async () => {
    const register = vi.fn<() => Promise<ServiceWorkerRegistrationLike>>();
    const container = new FakeContainer({}, register);

    const cleanup = await registerOpenBattalionSW({ container, isProduction: false });
    expect(cleanup).toBeNull();
    expect(register).not.toHaveBeenCalled();
  });

  it('skips registration when no container is available', async () => {
    const cleanup = await registerOpenBattalionSW({ container: null, isProduction: true });
    expect(cleanup).toBeNull();
  });

  it('returns null without throwing when container.register rejects', async () => {
    const container = new FakeContainer({}, async () => {
      throw new Error('blocked');
    });

    await expect(registerOpenBattalionSW({ container, isProduction: true })).resolves.toBeNull();
  });

  it('notifies immediately when a waiting worker exists under an active controller', async () => {
    const waiting = new FakeWorker('installed');
    const registration = new FakeRegistration(waiting);
    const register = vi.fn(async () => registration);
    const container = new FakeContainer({ id: 'active' }, register);
    const onUpdateAvailable = vi.fn<(worker: ServiceWorkerLike) => void>();

    const cleanup = await registerOpenBattalionSW({
      container,
      isProduction: true,
      onUpdateAvailable,
    });

    expect(register).toHaveBeenCalledWith(DEFAULT_SW_URL);
    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
    expect(onUpdateAvailable).toHaveBeenCalledWith(waiting);
    cleanup?.();
  });

  it('does not notify on initial install when there is no active controller', async () => {
    const waiting = new FakeWorker('installed');
    const installing = new FakeWorker('installing');
    const registration = new FakeRegistration(waiting);
    const container = new FakeContainer(null, async () => registration);
    const onUpdateAvailable = vi.fn<(worker: ServiceWorkerLike) => void>();

    const cleanup = await registerOpenBattalionSW({
      container,
      isProduction: true,
      onUpdateAvailable,
    });

    registration.emitUpdateFound(installing);
    installing.emitState('installed');

    expect(onUpdateAvailable).not.toHaveBeenCalled();
    cleanup?.();
  });

  it('notifies on updatefound when a new worker reaches installed under a controller', async () => {
    const installing = new FakeWorker('installing');
    const registration = new FakeRegistration(null);
    const container = new FakeContainer({ id: 'active' }, async () => registration);
    const onUpdateAvailable = vi.fn<(worker: ServiceWorkerLike) => void>();

    const cleanup = await registerOpenBattalionSW({
      container,
      isProduction: true,
      onUpdateAvailable,
    });

    registration.emitUpdateFound(installing);
    expect(onUpdateAvailable).not.toHaveBeenCalled();

    installing.emitState('installed');
    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
    expect(onUpdateAvailable).toHaveBeenCalledWith(installing);
    cleanup?.();
  });

  it('posts SKIP_WAITING in applyServiceWorkerUpdate and handles missing or throwing workers', () => {
    const worker = new FakeWorker('installed');
    expect(applyServiceWorkerUpdate(worker)).toBe(true);
    expect(worker.posted).toEqual([{ type: 'SKIP_WAITING' }]);

    expect(applyServiceWorkerUpdate(null)).toBe(false);
    expect(
      applyServiceWorkerUpdate({
        postMessage: () => {
          throw new Error('detached');
        },
      })
    ).toBe(false);
  });

  it('ignores initial controllerchange when controller starts null and reloads once on upgrade', async () => {
    const registration = new FakeRegistration(null);
    const container = new FakeContainer(null, async () => registration);
    const onControllerChange = vi.fn<() => void>();

    const cleanup = await registerOpenBattalionSW({
      container,
      isProduction: true,
      onControllerChange,
    });

    container.emitControllerChange();
    expect(onControllerChange).not.toHaveBeenCalled();

    container.emitControllerChange();
    expect(onControllerChange).toHaveBeenCalledTimes(1);

    container.emitControllerChange();
    expect(onControllerChange).toHaveBeenCalledTimes(1);
    cleanup?.();
  });

  it('guards controllerchange reloads so they fire at most once', async () => {
    const registration = new FakeRegistration(null);
    const container = new FakeContainer({ id: 'active' }, async () => registration);
    const onControllerChange = vi.fn<() => void>();

    const cleanup = await registerOpenBattalionSW({
      container,
      isProduction: true,
      onControllerChange,
    });

    container.emitControllerChange();
    container.emitControllerChange();
    expect(onControllerChange).toHaveBeenCalledTimes(1);
    cleanup?.();

    const single = createSingleReloadHandler(onControllerChange);
    single();
    single();
    expect(onControllerChange).toHaveBeenCalledTimes(2);
  });
});
