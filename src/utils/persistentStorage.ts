/**
 * Safe access to the browser's StorageManager persistence API (`navigator.storage`).
 *
 * Asking for persistent storage tells supporting browsers not to evict this site's data
 * under storage pressure or inactivity. This helper never touches `localStorage`, never
 * throws, and never affects army loading or saving when unsupported or refused.
 */

export type StoragePersistenceStatus = 'granted' | 'denied' | 'unsupported' | 'unknown';

export interface StorageManagerLike {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

/** Reads `win.navigator.storage` safely, returning `null` if unavailable or reading throws. */
export const getBrowserStorageManager = (
  win: { navigator?: { storage?: StorageManagerLike } } | undefined
): StorageManagerLike | null => {
  if (win === undefined) return null;
  try {
    return win.navigator?.storage ?? null;
  } catch {
    return null;
  }
};

/** Checks whether storage is currently persistent via `manager.persisted()`. Never throws. */
export const checkStoragePersistence = async (
  manager: StorageManagerLike | null | undefined
): Promise<StoragePersistenceStatus> => {
  if (manager === null || manager === undefined) return 'unsupported';
  try {
    if (typeof manager.persisted !== 'function') return 'unsupported';
    return (await manager.persisted()) === true ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
};

/**
 * Ensures persistent storage if possible without prompting when already granted.
 * Checks `persisted()` first; if not already granted (or if checking fails/is missing),
 * attempts `persist()`. Never throws.
 */
export const requestStoragePersistence = async (
  manager: StorageManagerLike | null | undefined
): Promise<StoragePersistenceStatus> => {
  if (manager === null || manager === undefined) return 'unsupported';
  const current = await checkStoragePersistence(manager);
  if (current === 'granted') return 'granted';
  try {
    if (typeof manager.persist !== 'function') return 'unsupported';
    return (await manager.persist()) === true ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
};
