'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import type { Army, BattleSize } from '../types/army';
import { getArmyTotalPoints } from '../utils/armyLimits';
import {
  buildPortPreviewArmy,
  finalizePortedArmy,
  mapFactionToEleventh,
  planPortToEleventh,
} from '../utils/portToEleventh';
import type { PortPlan } from '../utils/portToEleventh';
import { loadRoster } from '../utils/rosterLoader';
import ActionButton from './ActionButton';
import FormDialog from './FormDialog';
import PortDetachmentStep from './PortDetachmentStep';
import PortUnitStep from './PortUnitStep';

interface PortToEleventhModalProps {
  sourceArmy: Army;
  armyCount: number;
  onCancel: () => void;
  onSaved: (army: Army) => void;
  /** Optional pre-built plan (used by SSR tests without triggering async roster loading). */
  initialPlan?: PortPlan;
}

/** Guided modal translating a 10th-edition army into a brand-new 11th-edition copy. */
export default function PortToEleventhModal({
  sourceArmy,
  armyCount,
  onCancel,
  onSaved,
  initialPlan,
}: PortToEleventhModalProps) {
  const headingId = useId();
  const [plan, setPlan] = useState<PortPlan | null>(initialPlan ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detachments, setDetachments] = useState<string[]>(initialPlan?.suggestedDetachments ?? []);
  const [battleSize, setBattleSize] = useState<BattleSize>(
    initialPlan?.battleSize ?? 'strike-force'
  );
  const [points, setPoints] = useState<number>(initialPlan?.points ?? sourceArmy.points);
  const [variantChoices, setVariantChoices] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPlan !== undefined) return;
    let active = true;
    const mapping = mapFactionToEleventh(sourceArmy.faction, sourceArmy.subFaction);
    const loadTarget = async (): Promise<void> => {
      try {
        const roster = mapping.mapped
          ? await loadRoster(mapping.targetSubFaction ?? mapping.targetFaction, '11th')
          : [];
        if (!active) return;
        const built = planPortToEleventh(sourceArmy, roster);
        setPlan(built);
        setDetachments(built.suggestedDetachments);
        setBattleSize(built.battleSize);
        setPoints(built.points);
        setVariantChoices({});
        setLoadError(null);
      } catch {
        if (active) setLoadError('Could not load 11th-edition faction data. Please try again.');
      }
    };
    void loadTarget();
    return () => {
      active = false;
    };
  }, [initialPlan, sourceArmy]);

  const previewTotal = useMemo(() => {
    if (plan === null) return 0;
    return getArmyTotalPoints(
      buildPortPreviewArmy(plan, { detachments, battleSize, points, variantChoices })
    );
  }, [battleSize, detachments, plan, points, variantChoices]);

  const handleSave = (): void => {
    if (plan === null) return;
    const result = finalizePortedArmy(
      plan,
      { detachments, battleSize, points, variantChoices },
      armyCount
    );
    if (!result.ok) return setSaveError(result.error);
    setSaveError(null);
    onSaved(result.army);
  };

  return (
    <FormDialog headingId={headingId} onCancel={onCancel}>
      <h3
        id={headingId}
        tabIndex={-1}
        className="mb-3 text-center text-lg font-bold text-of-ink outline-none dark:text-of-ink-dark"
      >
        Port to 11th: {sourceArmy.armyName}
      </h3>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
        {loadError !== null && (
          <div role="alert" className="text-sm text-of-danger-ink dark:text-of-danger-ink-dark">
            {loadError}
          </div>
        )}
        {plan === null && loadError === null && (
          <p className="py-4 text-center text-sm text-of-muted dark:text-of-muted-dark">
            Loading 11th-edition datasheets…
          </p>
        )}
        {plan !== null && (
          <>
            <PortDetachmentStep
              plan={plan}
              battleSize={battleSize}
              points={points}
              previewTotal={previewTotal}
              detachments={detachments}
              onBattleSizeChange={(nextSize, nextPts) => {
                setBattleSize(nextSize);
                if (nextPts !== undefined) setPoints(Number(nextPts));
                setSaveError(null);
              }}
              onDetachmentsChange={(next) => {
                setDetachments(next);
                setSaveError(null);
              }}
            />
            <PortUnitStep
              plan={plan}
              variantChoices={variantChoices}
              onSelectVariant={(sourceUnitId, candidateId) => {
                setVariantChoices((prev) => ({ ...prev, [sourceUnitId]: candidateId }));
                setSaveError(null);
              }}
            />
          </>
        )}
      </div>
      {saveError !== null && (
        <div role="alert" className="mt-3 text-sm text-of-danger-ink dark:text-of-danger-ink-dark">
          {saveError}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <ActionButton type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </ActionButton>
        <ActionButton type="button" variant="create" onClick={handleSave} disabled={plan === null}>
          Save 11th Copy
        </ActionButton>
      </div>
    </FormDialog>
  );
}
