import { describe, expect, it, vi } from 'vitest';
import {
  checkStoragePersistence,
  getBrowserStorageManager,
  requestStoragePersistence,
  type StorageManagerLike,
} from './persistentStorage';

describe('getBrowserStorageManager', () => {
  it('returns navigator.storage when available', () => {
    const storage: StorageManagerLike = {
      persisted: async () => true,
      persist: async () => true,
    };
    expect(getBrowserStorageManager({ navigator: { storage } })).toBe(storage);
  });

  it('returns null for undefined window (SSR) or missing navigator/storage', () => {
    expect(getBrowserStorageManager(undefined)).toBeNull();
    expect(getBrowserStorageManager({})).toBeNull();
    expect(getBrowserStorageManager({ navigator: {} })).toBeNull();
    expect(
      getBrowserStorageManager({ navigator: { storage: null as unknown as StorageManagerLike } })
    ).toBeNull();
  });

  it('returns null without throwing when navigator.storage getter throws', () => {
    const navigator = {};
    Object.defineProperty(navigator, 'storage', {
      get: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    expect(() => getBrowserStorageManager({ navigator })).not.toThrow();
    expect(getBrowserStorageManager({ navigator })).toBeNull();
  });

  it('returns null without throwing when navigator getter throws', () => {
    const win = {};
    Object.defineProperty(win, 'navigator', {
      get: () => {
        throw new Error('Blocked navigator');
      },
    });
    expect(() => getBrowserStorageManager(win)).not.toThrow();
    expect(getBrowserStorageManager(win)).toBeNull();
  });
});

describe('checkStoragePersistence', () => {
  it('returns granted when persisted() resolves true', async () => {
    expect(await checkStoragePersistence({ persisted: async () => true })).toBe('granted');
  });

  it('returns denied when persisted() resolves false', async () => {
    expect(await checkStoragePersistence({ persisted: async () => false })).toBe('denied');
  });

  it('returns unsupported when manager or persisted() is missing', async () => {
    expect(await checkStoragePersistence(null)).toBe('unsupported');
    expect(await checkStoragePersistence(undefined)).toBe('unsupported');
    expect(await checkStoragePersistence({})).toBe('unsupported');
  });

  it('returns unsupported when persisted() rejects or throws synchronously', async () => {
    expect(
      await checkStoragePersistence({ persisted: () => Promise.reject(new Error('nope')) })
    ).toBe('unsupported');
    expect(
      await checkStoragePersistence({
        persisted: () => {
          throw new Error('sync fail');
        },
      })
    ).toBe('unsupported');
  });
});

describe('requestStoragePersistence', () => {
  it('returns granted without calling persist() when already persisted', async () => {
    const persisted = vi.fn(async () => true);
    const persist = vi.fn(async () => false);
    expect(await requestStoragePersistence({ persisted, persist })).toBe('granted');
    expect(persisted).toHaveBeenCalledTimes(1);
    expect(persist).not.toHaveBeenCalled();
  });

  it('returns granted when persist() resolves true', async () => {
    const persisted = vi.fn(async () => false);
    const persist = vi.fn(async () => true);
    expect(await requestStoragePersistence({ persisted, persist })).toBe('granted');
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('returns denied when persist() resolves false', async () => {
    const persisted = vi.fn(async () => false);
    const persist = vi.fn(async () => false);
    expect(await requestStoragePersistence({ persisted, persist })).toBe('denied');
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('returns unsupported when persist() rejects', async () => {
    const persist = vi.fn(() => Promise.reject(new Error('denied internally')));
    expect(await requestStoragePersistence({ persisted: async () => false, persist })).toBe(
      'unsupported'
    );
  });

  it('returns unsupported when persist() throws synchronously', async () => {
    const persist = vi.fn(() => {
      throw new Error('sync throw');
    });
    expect(await requestStoragePersistence({ persisted: async () => false, persist })).toBe(
      'unsupported'
    );
  });

  it('still calls persist() and returns granted when persisted() rejects', async () => {
    const persisted = vi.fn(() => Promise.reject(new Error('check failed')));
    const persist = vi.fn(async () => true);
    expect(await requestStoragePersistence({ persisted, persist })).toBe('granted');
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('still calls persist() when persisted() throws synchronously', async () => {
    const persisted = vi.fn(() => {
      throw new Error('check threw');
    });
    const persist = vi.fn(async () => true);
    expect(await requestStoragePersistence({ persisted, persist })).toBe('granted');
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('returns unsupported when manager or methods are missing', async () => {
    expect(await requestStoragePersistence(null)).toBe('unsupported');
    expect(await requestStoragePersistence(undefined)).toBe('unsupported');
    expect(await requestStoragePersistence({})).toBe('unsupported');
    expect(await requestStoragePersistence({ persisted: async () => false })).toBe('unsupported');
  });

  it('still calls persist() when persisted() is missing', async () => {
    const persist = vi.fn(async () => true);
    expect(await requestStoragePersistence({ persist })).toBe('granted');
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('returns unsupported when accessing persist getter throws', async () => {
    const manager: StorageManagerLike = { persisted: async () => false };
    Object.defineProperty(manager, 'persist', {
      get: () => {
        throw new Error('getter threw');
      },
    });
    expect(await requestStoragePersistence(manager)).toBe('unsupported');
  });
});
