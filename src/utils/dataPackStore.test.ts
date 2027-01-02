import { afterEach, describe, expect, it } from 'vitest';
import type { ArmyEdition } from '../types/army';
import { DATAPACK_FORMAT, DATAPACK_SCHEMA_VERSION, type DataPack } from '../types/dataPack';
import {
  clearDataPack,
  clearLoadedDataPacks,
  createIndexedDbDataPackAdapter,
  getDataPackStatus,
  getLoadedDataPack,
  importDataPackFile,
  loadDataPack,
  saveDataPack,
  setLoadedDataPack,
  type DataPackStorageAdapter,
} from './dataPackStore';
import { MAX_DATAPACK_JSON_LENGTH } from './dataPackImport';

const makePack = (edition: ArmyEdition, label = 'Test Pack'): DataPack => ({
  format: DATAPACK_FORMAT,
  schemaVersion: DATAPACK_SCHEMA_VERSION,
  edition,
  label,
  exportedAt: '2027-01-02T00:00:00Z',
  units: {
    'unit-a': {
      abilities: { Alpha: 'Sample ability text.' },
    },
  },
  detachments: {
    'det-a': {
      rules: { 'rule-1': 'Sample detachment rule text.' },
    },
  },
});

const createFakeAdapter = (
  options: {
    available?: boolean;
    failGet?: boolean;
    failSet?: Error;
    failDelete?: boolean;
  } = {}
): DataPackStorageAdapter & { store: Map<ArmyEdition, DataPack> } => {
  const store = new Map<ArmyEdition, DataPack>();
  return {
    store,
    isAvailable: () => options.available ?? true,
    async get(edition) {
      if (options.failGet) throw new Error('read failed');
      return store.get(edition) ?? null;
    },
    async set(pack) {
      if (options.failSet) throw options.failSet;
      store.set(pack.edition, pack);
    },
    async delete(edition) {
      if (options.failDelete) throw new Error('delete failed');
      store.delete(edition);
    },
  };
};

afterEach(() => {
  clearLoadedDataPacks();
});

describe('dataPackStore CRUD with injectable adapter', () => {
  it('saves, loads, summarizes, and clears 10th and 11th packs independently', async () => {
    const adapter = createFakeAdapter();
    const tenth = makePack('10th', 'Local 10th');
    const eleventh = makePack('11th', 'Local 11th');

    expect(await saveDataPack(tenth, adapter)).toEqual({ ok: true });
    expect(await saveDataPack(eleventh, adapter)).toEqual({ ok: true });

    expect(await loadDataPack('10th', adapter)).toEqual(tenth);
    expect(await loadDataPack('11th', adapter)).toEqual(eleventh);

    const status = await getDataPackStatus(adapter);
    expect(status.available).toBe(true);
    expect(status.packs['10th']).toEqual({
      edition: '10th',
      installed: true,
      label: 'Local 10th',
      exportedAt: '2027-01-02T00:00:00Z',
      unitCount: 1,
      detachmentCount: 1,
    });
    expect(status.packs['11th'].label).toBe('Local 11th');

    expect(await clearDataPack('10th', adapter)).toEqual({ ok: true });
    expect(await loadDataPack('10th', adapter)).toBeNull();
    expect(await loadDataPack('11th', adapter)).toEqual(eleventh);
  });

  it('rejects invalid packs on save and ignores tampered/mismatched packs on load', async () => {
    const adapter = createFakeAdapter();
    const badPack = { ...makePack('10th'), schemaVersion: 99 } as unknown as DataPack;
    const saveRes = await saveDataPack(badPack, adapter);
    expect(saveRes.ok).toBe(false);
    expect(adapter.store.size).toBe(0);

    // Put an 11th pack under the 10th key to simulate tampered IndexedDB state.
    adapter.store.set('10th', makePack('11th'));
    expect(await loadDataPack('10th', adapter)).toBeNull();
  });

  it('handles adapter read/write/delete errors without throwing', async () => {
    const failGet = createFakeAdapter({ failGet: true });
    expect(await loadDataPack('10th', failGet)).toBeNull();

    const failSet = createFakeAdapter({ failSet: new Error('quota exceeded') });
    const res = await saveDataPack(makePack('10th'), failSet);
    expect(res).toEqual({ ok: false, error: 'Could not save Data Pack: quota exceeded' });

    const failDelete = createFakeAdapter({ failDelete: true });
    expect(await clearDataPack('11th', failDelete)).toEqual({
      ok: false,
      error: 'Could not clear the Data Pack from browser storage.',
    });
  });

  it('handles unavailable IndexedDB gracefully (SSR and blocked environments)', async () => {
    const unavailable = createFakeAdapter({ available: false });
    expect(await loadDataPack('10th', unavailable)).toBeNull();
    expect((await saveDataPack(makePack('10th'), unavailable)).ok).toBe(false);
    expect((await clearDataPack('10th', unavailable)).ok).toBe(false);

    const status = await getDataPackStatus(unavailable);
    expect(status.available).toBe(false);
    expect(status.packs['10th'].installed).toBe(false);
    expect(status.packs['11th'].installed).toBe(false);

    const defaultAdapter = createIndexedDbDataPackAdapter();
    // In Node (SSR) `indexedDB` is undefined.
    expect(defaultAdapter.isAvailable()).toBe(false);
    expect(await defaultAdapter.get('10th')).toBeNull();
    await expect(defaultAdapter.set(makePack('10th'))).rejects.toThrow(/unavailable/i);
    await expect(defaultAdapter.delete('10th')).rejects.toThrow(/unavailable/i);
  });

  it('handles throwing isAvailable() in getDataPackStatus without throwing', async () => {
    const throwingAdapter: DataPackStorageAdapter = {
      isAvailable: () => {
        throw new Error('blocked');
      },
      get: async () => null,
      set: async () => {},
      delete: async () => {},
    };
    const status = await getDataPackStatus(throwingAdapter);
    expect(status.available).toBe(false);
  });
});

describe('in-memory Data Pack overlay registry', () => {
  it('stores, isolates, replaces, and clears editions independently', () => {
    expect(getLoadedDataPack('10th')).toBeNull();
    expect(getLoadedDataPack('11th')).toBeNull();

    const tenth = makePack('10th', 'Overlay 10');
    const eleventh = makePack('11th', 'Overlay 11');
    setLoadedDataPack('10th', tenth);
    expect(getLoadedDataPack('10th')).toBe(tenth);
    expect(getLoadedDataPack('11th')).toBeNull();

    setLoadedDataPack('11th', eleventh);
    expect(getLoadedDataPack('11th')).toBe(eleventh);

    setLoadedDataPack('10th', null);
    expect(getLoadedDataPack('10th')).toBeNull();
    expect(getLoadedDataPack('11th')).toBe(eleventh);

    clearLoadedDataPacks();
    expect(getLoadedDataPack('11th')).toBeNull();
  });
});

describe('importDataPackFile', () => {
  it('enforces size cap, rejects empty/invalid files, and persists valid packs', async () => {
    const adapter = createFakeAdapter();
    let readCalled = false;
    const huge = await importDataPackFile(
      {
        size: MAX_DATAPACK_JSON_LENGTH + 1,
        text: async () => {
          readCalled = true;
          return '';
        },
      },
      adapter
    );
    expect(huge.ok).toBe(false);
    expect(readCalled).toBe(false);

    const empty = await importDataPackFile({ size: 0, text: async () => '' }, adapter);
    expect(empty.ok).toBe(false);

    const badJson = await importDataPackFile({ size: 4, text: async () => '{bad' }, adapter);
    expect(badJson.ok).toBe(false);

    const pack = makePack('11th', 'Imported Pack');
    const text = JSON.stringify(pack);
    const ok = await importDataPackFile({ size: text.length, text: async () => text }, adapter);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.status.packs['11th'].installed).toBe(true);
      expect(getLoadedDataPack('11th')).toEqual(pack);
    }
  });
});
