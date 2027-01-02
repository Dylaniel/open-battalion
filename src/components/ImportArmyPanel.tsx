'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Army, ArmyEdition } from '../types/army';
import ImportArmyActions from './ImportArmyActions';
import ImportFileControl from './ImportFileControl';
import { importArmy } from '../utils/armyImport';
import { ARMY_LIMIT_MESSAGE, isArmyListFull } from '../utils/armyLimits';
import { isTenthArmyJson, portArmyFromJson } from '../utils/portToEleventh';

interface ImportArmyPanelProps {
  /** How many armies the list holds now; at the maximum the import is refused. */
  armyCount: number;
  /** Called with the imported army (it has a fresh id), through the same path as a manual create. */
  onImported: (army: Army) => void;
  /**
   * The message the form above is already showing. The same text is not shown a second time here
   * (at the army limit both would say so), and it comes back if the form's alert goes away.
   */
  duplicateOf?: string | null;
  /** Active Armies tab edition; when `'11th'`, valid 10th JSON offers direct porting. */
  edition?: ArmyEdition;
  /** Opens the guided translator for a hydrated 10th army without saving a 10th copy first. */
  onPortFrom10th?: (army: Army) => void;
}

/**
 * The "Import Army from JSON" panel of the New Army card: paste box, file picker and button.
 * All parsing, hydration and validation live in `importArmy` (`armyImport.ts`). Async because the
 * army's datasheets are loaded from the faction data; the box, the picker and the button are
 * locked meanwhile. `importArmy` never rejects, and the try/catch is a last-resort guard so a
 * pasted payload can never propagate an unhandled exception into the React tree.
 */
export default function ImportArmyPanel({
  armyCount,
  onImported,
  duplicateOf = null,
  edition,
  onPortFrom10th,
}: ImportArmyPanelProps) {
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  // A ref as well as state: state alone lets a second click in the same render start a second import.
  const importingRef = useRef(false);
  // False once the panel is gone (the card was closed), so an import that finishes after Cancel
  // creates nothing.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // The latest count, read after the import finishes: the list can fill while it runs.
  const armyCountRef = useRef(armyCount);
  armyCountRef.current = armyCount;

  const showPortOption = useMemo(
    () => edition === '11th' && onPortFrom10th !== undefined && isTenthArmyJson(importText),
    [edition, importText, onPortFrom10th]
  );

  const runAction = async (mode: 'import' | 'port') => {
    if (importingRef.current) return;
    if (isArmyListFull(armyCountRef.current)) {
      setImportError(ARMY_LIMIT_MESSAGE);
      return;
    }
    importingRef.current = true;
    setImporting(true);
    setImportError(null);
    try {
      const result =
        mode === 'port' ? await portArmyFromJson(importText) : await importArmy(importText);
      if (!mountedRef.current) return;
      if (!result.ok) {
        setImportError(result.error);
        return;
      }
      if (isArmyListFull(armyCountRef.current)) {
        setImportError(ARMY_LIMIT_MESSAGE);
        return;
      }
      if (result.warning) window.alert(result.warning);
      if (mode === 'port' && onPortFrom10th !== undefined) onPortFrom10th(result.army);
      else onImported(result.army);
      setImportText('');
      setShowImport(false);
    } catch {
      if (mountedRef.current) {
        setImportError(
          'Something went wrong importing this army. Please check the JSON and try again.'
        );
      }
    } finally {
      importingRef.current = false;
      if (mountedRef.current) setImporting(false);
    }
  };

  return (
    <div className="mt-6 pt-4 border-t border-of-border dark:border-of-border-dark">
      <button
        type="button"
        onClick={() => setShowImport((prev) => !prev)}
        className="text-sm font-medium text-of-primary dark:text-of-primary-dark hover:underline"
      >
        {showImport ? 'Hide Import' : 'Import Army from JSON'}
      </button>

      {showImport && (
        <div className="mt-3 space-y-2">
          <label
            className="block text-sm font-medium mb-1 text-of-muted dark:text-of-muted-dark"
            htmlFor="importJson"
          >
            Paste an exported army JSON string
          </label>
          <textarea
            id="importJson"
            value={importText}
            onChange={(e) => {
              setImportText(e.target.value);
              if (importError) setImportError(null);
            }}
            disabled={importing}
            rows={6}
            placeholder="Paste JSON exported from another army here..."
            className="w-full px-3 py-2 rounded-control border border-of-border dark:border-of-border-dark bg-of-inset dark:bg-of-inset-dark text-of-ink dark:text-of-ink-dark placeholder:text-of-subtle dark:placeholder:text-of-subtle-dark text-xs font-mono focus:outline-none focus:ring-2 focus:ring-of-primary dark:focus:ring-of-primary-dark disabled:cursor-not-allowed disabled:bg-of-disabled-bg disabled:text-of-disabled-ink disabled:border-of-disabled-border dark:disabled:bg-of-disabled-bg-dark dark:disabled:text-of-disabled-ink-dark dark:disabled:border-of-disabled-border-dark"
          />
          <ImportFileControl
            onText={(text) => {
              setImportText(text);
              setImportError(null);
            }}
            onError={setImportError}
            disabled={importing}
          />
          {importError && importError !== duplicateOf && (
            <div role="alert" className="text-sm text-of-danger-ink dark:text-of-danger-ink-dark">
              {importError}
            </div>
          )}
          <ImportArmyActions
            disabled={!importText.trim() || importing}
            importing={importing}
            importLabel={showPortOption ? 'Import as 10th & Switch' : 'Import Army'}
            showPortOption={showPortOption}
            onImport={() => void runAction('import')}
            onPort={() => void runAction('port')}
          />
        </div>
      )}
    </div>
  );
}
