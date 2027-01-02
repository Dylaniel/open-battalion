import { useCallback, useEffect, useState } from 'react';
import { getDataPackStatus, loadDataPack, setLoadedDataPack } from '../utils/dataPackStore';

export interface DataPacksState {
  /** Bumps whenever installed Data Packs are loaded or updated, triggering overlay re-reads. */
  version: number;
  /** False when the browser does not expose IndexedDB or blocks it. */
  available: boolean;
  /** Re-reads both editions from IndexedDB into the read-only overlay registry. */
  refresh: () => void;
}

/**
 * Loads optional browser-local 10th and 11th Data Packs from IndexedDB into the read-only
 * in-memory overlay registry on mount and on `refresh()`. Never touches `localStorage` or army
 * state.
 */
export function useDataPacks(): DataPacksState {
  const [version, setVersion] = useState(0);
  const [available, setAvailable] = useState(true);
  const [requestToken, setRequestToken] = useState(0);

  const refresh = useCallback(() => {
    setRequestToken((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const sync = async () => {
      const status = await getDataPackStatus();
      if (!active) return;
      if (!status.available) {
        setAvailable(false);
        setLoadedDataPack('10th', null);
        setLoadedDataPack('11th', null);
        setVersion((n) => n + 1);
        return;
      }
      const [tenth, eleventh] = await Promise.all([loadDataPack('10th'), loadDataPack('11th')]);
      if (!active) return;
      setAvailable(true);
      setLoadedDataPack('10th', tenth);
      setLoadedDataPack('11th', eleventh);
      setVersion((n) => n + 1);
    };
    void sync();
    return () => {
      active = false;
    };
  }, [requestToken]);

  return { version, available, refresh };
}
