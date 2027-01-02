'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ArmyEdition } from '../types/army';
import { summarizeDataPack } from '../utils/dataPackImport';
import {
  clearDataPack,
  getDataPackStatus,
  importDataPackFile,
  setLoadedDataPack,
  type DataPackStatusResult,
} from '../utils/dataPackStore';
import ConfirmDialog from './ConfirmDialog';
import DataPackRow from './DataPackRow';
import SurfaceCard from './SurfaceCard';

interface DataPackSectionProps {
  /** Called after a Data Pack is saved or cleared so display views re-read overlays. */
  onChanged?: () => void;
  /** Initial snapshot (used by SSR render tests; client refreshes from IndexedDB on mount). */
  initialStatus?: DataPackStatusResult;
}

const EDITIONS: readonly ArmyEdition[] = ['10th', '11th'];
const EMPTY_STATUS: DataPackStatusResult = {
  available: true,
  packs: { '10th': summarizeDataPack('10th', null), '11th': summarizeDataPack('11th', null) },
};
const editionLabel = (ed: ArmyEdition): string => (ed === '10th' ? '10th Ed' : '11th Ed');

/** Profile tab card for importing or clearing optional browser-local IndexedDB Data Packs. */
export default function DataPackSection({ onChanged, initialStatus }: DataPackSectionProps) {
  const inputId = useId();
  const [status, setStatus] = useState<DataPackStatusResult>(initialStatus ?? EMPTY_STATUS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmEdition, setConfirmEdition] = useState<ArmyEdition | null>(null);
  const requestId = useRef(0);

  const refreshStatus = useCallback(async () => {
    const myId = ++requestId.current;
    const next = await getDataPackStatus();
    if (myId === requestId.current) setStatus(next);
  }, []);

  useEffect(() => {
    void refreshStatus();
    return () => {
      requestId.current += 1;
    };
  }, [refreshStatus]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy || !status.available) return;
    setError(null);
    setNotice(null);
    const myId = ++requestId.current;
    setBusy(true);
    void importDataPackFile(file).then((result) => {
      if (myId !== requestId.current) return;
      if (!result.ok) setError(result.error);
      else {
        setStatus(result.status);
        setNotice(
          `Installed ${result.pack.label ?? 'Data Pack'} for ${editionLabel(result.pack.edition)}.`
        );
        onChanged?.();
      }
      setBusy(false);
    });
  };

  const handleClear = async (edition: ArmyEdition) => {
    setConfirmEdition(null);
    if (busy || !status.available) return;
    setError(null);
    setNotice(null);
    const myId = ++requestId.current;
    setBusy(true);
    const cleared = await clearDataPack(edition);
    if (myId !== requestId.current) return;
    if (!cleared.ok) setError(cleared.error);
    else {
      setLoadedDataPack(edition, null);
      const nextStatus = await getDataPackStatus();
      if (myId !== requestId.current) return;
      setStatus(nextStatus);
      setNotice(`Cleared ${editionLabel(edition)} Data Pack.`);
      onChanged?.();
    }
    setBusy(false);
  };

  return (
    <SurfaceCard className="mb-6">
      <h3 className="text-lg font-semibold mb-2 text-of-ink dark:text-of-ink-dark">Data Packs</h3>
      <p className="text-sm text-of-muted dark:text-of-muted-dark mb-3">
        Optionally import a local rules-text JSON pack into this browser (IndexedDB). Saved armies
        and exports stay prose-free.
      </p>
      {!status.available && (
        <p
          role="status"
          className="mb-3 rounded-control border border-of-warning-border bg-of-warning-bg p-2.5 text-sm text-of-warning-ink dark:border-of-warning-border-dark dark:bg-of-warning-bg-dark dark:text-of-warning-ink-dark"
        >
          IndexedDB is unavailable in this browser. Data Packs cannot be imported or stored.
        </p>
      )}
      <ul className="space-y-2 mb-3">
        {EDITIONS.map((edition) => (
          <DataPackRow
            key={edition}
            edition={edition}
            summary={status.packs[edition]}
            disabled={busy || !status.available}
            onClear={setConfirmEdition}
          />
        ))}
      </ul>
      <label
        htmlFor={inputId}
        className="block text-sm font-medium mb-1 text-of-muted dark:text-of-muted-dark"
      >
        Import Data Pack (.json)
      </label>
      <input
        id={inputId}
        type="file"
        accept=".json,application/json"
        onChange={handleFileChange}
        disabled={busy || !status.available}
        className="block w-full text-xs text-of-muted dark:text-of-muted-dark file:mr-2 file:px-2.5 file:py-1 file:rounded-control file:border-0 file:font-semibold file:bg-of-primary file:text-of-primary-ink dark:file:bg-of-primary-dark dark:file:text-of-primary-ink-dark hover:file:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
      />
      {error !== null && (
        <p role="alert" className="mt-2 text-sm text-of-danger-ink dark:text-of-danger-ink-dark">
          {error}
        </p>
      )}
      {notice !== null && (
        <p role="status" className="mt-2 text-sm text-of-create-ink dark:text-of-create-ink-dark">
          {notice}
        </p>
      )}
      {confirmEdition !== null && (
        <ConfirmDialog
          heading={`Clear ${editionLabel(confirmEdition)} Data Pack?`}
          message="Removes locally stored rules text for this edition. Saved armies are not affected."
          onConfirm={() => void handleClear(confirmEdition)}
          onCancel={() => setConfirmEdition(null)}
        />
      )}
    </SurfaceCard>
  );
}
