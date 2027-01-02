/**
 * Browser-local IndexedDB storage for optional Data Packs (`openbattalion-datapacks`), completely
 * separate from `localStorage['armies-v2']`. Also holds the read-only in-memory overlay registry
 * read by display views (`UnitDetailTab`, `BattleModeTab`). Never holds army state.
 */
import type { ArmyEdition, Unit } from '../types/army';
import type { DataPack, DataPackSummary } from '../types/dataPack';
import {
  MAX_DATAPACK_JSON_LENGTH,
  applyDataPackToUnit,
  parseDataPackJson,
  parseDataPackValue,
  summarizeDataPack,
} from './dataPackImport';

export const DATAPACK_DB_NAME = 'openbattalion-datapacks';
export const DATAPACK_STORE_NAME = 'packs';
export const DATAPACK_DB_VERSION = 1;

export type DataPackWriteResult = { ok: true } | { ok: false; error: string };

export interface DataPackStatusResult {
  available: boolean;
  packs: Record<ArmyEdition, DataPackSummary>;
}

export interface DataPackStorageAdapter {
  isAvailable(): boolean;
  get(edition: ArmyEdition): Promise<DataPack | null>;
  set(pack: DataPack): Promise<void>;
  delete(edition: ArmyEdition): Promise<void>;
}

const getSafeIndexedDb = (): IDBFactory | null => {
  try {
    if (typeof indexedDB === 'undefined' || indexedDB === null) return null;
    return indexedDB;
  } catch {
    return null;
  }
};

const openDataPackDb = (factory: IDBFactory): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DATAPACK_DB_NAME, DATAPACK_DB_VERSION);
    } catch (error) {
      reject(error instanceof Error ? error : new Error('IndexedDB open failed.'));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DATAPACK_STORE_NAME)) {
        db.createObjectStore(DATAPACK_STORE_NAME, { keyPath: 'edition' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open Data Pack storage.'));
    request.onblocked = () => reject(new Error('Data Pack storage is blocked by another tab.'));
  });

const withStore = async <T>(
  factory: IDBFactory,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const db = await openDataPackDb(factory);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(DATAPACK_STORE_NAME, mode);
      const request = run(tx.objectStore(DATAPACK_STORE_NAME));
      let result: T;
      let hasResult = false;
      request.onsuccess = () => {
        result = request.result;
        hasResult = true;
      };
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
      tx.oncomplete = () => {
        if (hasResult) resolve(result);
        else resolve(undefined as T);
      };
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
    });
  } finally {
    db.close();
  }
};

/** Default browser IndexedDB adapter guarded safely for SSR and blocked storage. */
export const createIndexedDbDataPackAdapter = (): DataPackStorageAdapter => ({
  isAvailable: () => getSafeIndexedDb() !== null,
  async get(edition: ArmyEdition): Promise<DataPack | null> {
    const factory = getSafeIndexedDb();
    if (factory === null) return null;
    const raw: unknown = await withStore(factory, 'readonly', (store) => store.get(edition));
    if (raw === undefined || raw === null) return null;
    const parsed = parseDataPackValue(raw);
    if (!parsed.ok || parsed.pack.edition !== edition) return null;
    return parsed.pack;
  },
  async set(pack: DataPack): Promise<void> {
    const factory = getSafeIndexedDb();
    if (factory === null) throw new Error('IndexedDB is unavailable in this browser.');
    await withStore(factory, 'readwrite', (store) => store.put(pack));
  },
  async delete(edition: ArmyEdition): Promise<void> {
    const factory = getSafeIndexedDb();
    if (factory === null) throw new Error('IndexedDB is unavailable in this browser.');
    await withStore(factory, 'readwrite', (store) => store.delete(edition));
  },
});

const DEFAULT_ADAPTER: DataPackStorageAdapter = createIndexedDbDataPackAdapter();

/** Loads and validates one edition's Data Pack. Never throws; returns `null` when absent/unavailable. */
export const loadDataPack = async (
  edition: ArmyEdition,
  adapter: DataPackStorageAdapter = DEFAULT_ADAPTER
): Promise<DataPack | null> => {
  try {
    if (!adapter.isAvailable()) return null;
    const raw: unknown = await adapter.get(edition);
    if (raw === null || raw === undefined) return null;
    const parsed = parseDataPackValue(raw);
    if (!parsed.ok || parsed.pack.edition !== edition) return null;
    return parsed.pack;
  } catch {
    return null;
  }
};

/** Validates and saves a Data Pack to IndexedDB. Never throws. */
export const saveDataPack = async (
  pack: DataPack,
  adapter: DataPackStorageAdapter = DEFAULT_ADAPTER
): Promise<DataPackWriteResult> => {
  const validated = parseDataPackValue(pack);
  if (!validated.ok) return { ok: false, error: validated.error };
  try {
    if (!adapter.isAvailable()) {
      return {
        ok: false,
        error: 'IndexedDB is unavailable in this browser, so the Data Pack could not be saved.',
      };
    }
    await adapter.set(validated.pack);
    return { ok: true };
  } catch (error) {
    const detail = error instanceof Error && error.message.trim() !== '' ? error.message : null;
    return {
      ok: false,
      error: detail
        ? `Could not save Data Pack: ${detail}`
        : 'Could not save Data Pack. Storage may be full or blocked.',
    };
  }
};

/** Deletes one edition's Data Pack from IndexedDB. Never throws. */
export const clearDataPack = async (
  edition: ArmyEdition,
  adapter: DataPackStorageAdapter = DEFAULT_ADAPTER
): Promise<DataPackWriteResult> => {
  try {
    if (!adapter.isAvailable()) {
      return {
        ok: false,
        error: 'IndexedDB is unavailable in this browser, so the Data Pack could not be cleared.',
      };
    }
    await adapter.delete(edition);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not clear the Data Pack from browser storage.' };
  }
};

/** Reads availability and compact summaries for both editions. Never throws. */
export const getDataPackStatus = async (
  adapter: DataPackStorageAdapter = DEFAULT_ADAPTER
): Promise<DataPackStatusResult> => {
  let available = false;
  try {
    available = adapter.isAvailable();
  } catch {
    available = false;
  }
  if (!available) {
    return {
      available: false,
      packs: {
        '10th': summarizeDataPack('10th', null),
        '11th': summarizeDataPack('11th', null),
      },
    };
  }
  const [tenth, eleventh] = await Promise.all([
    loadDataPack('10th', adapter),
    loadDataPack('11th', adapter),
  ]);
  return {
    available: true,
    packs: {
      '10th': summarizeDataPack('10th', tenth),
      '11th': summarizeDataPack('11th', eleventh),
    },
  };
};

// --- Read-only in-memory prose overlay registry (never holds army state) ---

const loadedPacks = new Map<ArmyEdition, DataPack>();

/** Returns the currently loaded optional prose overlay for `edition`, or `null`. */
export const getLoadedDataPack = (edition: ArmyEdition): DataPack | null =>
  loadedPacks.get(edition) ?? null;

/** Sets or clears the read-only in-memory prose overlay for `edition`. */
export const setLoadedDataPack = (edition: ArmyEdition, pack: DataPack | null): void => {
  if (pack === null) loadedPacks.delete(edition);
  else loadedPacks.set(edition, pack);
};

/** Clears all loaded prose overlays from memory. */
export const clearLoadedDataPacks = (): void => {
  loadedPacks.clear();
};

/** Enriches a display `Unit` with the currently loaded overlay for `edition`. */
export const applyLoadedDataPack = (unit: Unit, edition: ArmyEdition): Unit =>
  applyDataPackToUnit(unit, getLoadedDataPack(edition));

export interface DataPackFileLike {
  size: number;
  text(): Promise<string>;
}

export type DataPackImportOutcome =
  | { ok: true; pack: DataPack; status: DataPackStatusResult }
  | { ok: false; error: string };

/**
 * Validates, parses, persists, and loads a Data Pack file into the overlay registry.
 * Enforces `MAX_DATAPACK_JSON_LENGTH` against `file.size` before reading text. Never throws.
 */
export const importDataPackFile = async (
  file: DataPackFileLike,
  adapter: DataPackStorageAdapter = DEFAULT_ADAPTER
): Promise<DataPackImportOutcome> => {
  if (file.size > MAX_DATAPACK_JSON_LENGTH) {
    const limit = MAX_DATAPACK_JSON_LENGTH.toLocaleString('en-US');
    return {
      ok: false,
      error: `That file is too large (${file.size.toLocaleString('en-US')} bytes, limit ${limit}).`,
    };
  }
  if (file.size === 0) return { ok: false, error: 'That Data Pack file is empty.' };
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { ok: false, error: 'Could not read that file. Please try again.' };
  }
  const parsed = parseDataPackJson(text);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const saved = await saveDataPack(parsed.pack, adapter);
  if (!saved.ok) return { ok: false, error: saved.error };
  setLoadedDataPack(parsed.pack.edition, parsed.pack);
  const status = await getDataPackStatus(adapter);
  return { ok: true, pack: parsed.pack, status };
};
