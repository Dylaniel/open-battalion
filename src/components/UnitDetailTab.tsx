import React, { useMemo, type ReactNode } from 'react';
import { Army, Unit } from '../types/army';
import { useRemovedPicks } from '../hooks/useRemovedPicks';
import { shownAbilities } from '../utils/chapterRule';
import { calculateUnitPoints, getSafeUnitPoints } from '../utils/unitUtils';
import { getTypeLabels } from '../utils/typeLabels';
import { getHeaderReasons } from '../utils/typeReasons';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  applyUnitGearChange,
  describeRemovedPicks,
  getUnitGearView,
  getUnitTypeView,
  getUnitTypeWarnings,
  nextRemovedPicks,
  NOTHING_REMOVED,
  type OnPicksRemoved,
} from '../utils/unitTypeWargear';
import { describePickChanges, resolveUnit } from '../utils/resolveUnit';
import { applyLoadedDataPack } from '../utils/dataPackStore';
import type { AvailableEnhancement } from '../utils/enhancements';
import type { WargearAction } from '../utils/wargearSelection';
import ActionButton from './ActionButton';
import CrucibleChoiceSections from './CrucibleChoiceSections';
import CrucibleNoticeBanner from './CrucibleNoticeBanner';
import MissingDatasheetView from './MissingDatasheetView';
import PointsBadge from './PointsBadge';
import UnitAbilitiesSection from './UnitAbilitiesSection';
import UnitCompositionSection from './UnitCompositionSection';
import UnitEnhancementSection from './UnitEnhancementSection';
import UnitModelsSection from './UnitModelsSection';
import UnitStatsCard from './UnitStatsCard';
import UnitUnresolvedNote from './UnitUnresolvedNote';

interface UnitDetailTabProps {
  unit: Unit;
  /** The army holding the unit: its chapter rule and 11th enhancement limits. */
  army: Army;
  onBack: () => void;
  /** Functional updater against latest committed unit state; returns false when refused. */
  onUpdate: (update: (prevUnit: Unit) => Unit) => boolean;
  onAssignEnhancement?: (candidate: AvailableEnhancement | null) => void;
  /** Item counts carried by all other units in the army (for [Crucible] `armyMax` checks). */
  otherArmyItemCounts?: ReadonlyMap<string, number>;
  /** Changes when the stored list was put back or replaced (`useRemovedPicks`). */
  listVersion: string;
  /** A refusal's `CeilingAlert`: drawn after the top bar, so it sticks under it and never covers it. */
  refusal: ReactNode;
}

export default function UnitDetailTab({
  unit,
  army,
  onBack,
  onUpdate,
  onAssignEnhancement,
  otherArmyItemCounts,
  listVersion,
  refusal,
}: UnitDetailTabProps) {
  const typeViews = useMemo(() => getUnitTypeView(unit), [unit]);
  const unitGearViews = useMemo(() => getUnitGearView(unit), [unit]);
  const typeLabels = useMemo(() => getTypeLabels(unit), [unit]);
  const typeWarnings = useMemo(() => getUnitTypeWarnings(unit), [unit]);
  const typeReasons = useMemo(() => getHeaderReasons(unit, typeViews), [unit, typeViews]);
  const pickChanges = useMemo(() => describePickChanges(unit), [unit]);
  const resolved = useMemo(() => resolveUnit(unit), [unit]);
  const drawn = applyLoadedDataPack(resolved, army.edition);
  const [removed, setRemoved] = useRemovedPicks(listVersion);
  if (unit.missingDatasheet === true)
    return <MissingDatasheetView name={unit.name} onBack={onBack} />;
  const modelGroups =
    drawn.modelGroups && Object.keys(drawn.modelGroups).length > 0 ? drawn.modelGroups : null;
  const change = (apply: (from: Unit, onRemoved?: OnPicksRemoved) => Unit) => {
    let said = NOTHING_REMOVED;
    apply(unit, (takenOff, withModel, counts) => (said = { takenOff, withModel, counts }));
    const accepted = onUpdate((prevUnit) => apply(prevUnit));
    setRemoved((standing) => nextRemovedPicks(standing, said, accepted));
  };
  const handleItemChange = (typeId: string, itemKey: string, action: 'add' | 'remove') =>
    change((from, onRemoved) => applyTypeItemChange(from, typeId, itemKey, action, onRemoved));
  const handleCountChange = (typeId: string, delta: number) =>
    change((from, onRemoved) => applyTypeCountChange(from, typeId, delta, onRemoved));
  const handleGroupChange = (typeId: string, optionId: string, action: WargearAction) =>
    change((from, onRemoved) => applyTypeWargearChange(from, typeId, optionId, action, onRemoved));
  const handleUnitGearChange = (optionId: string, action: WargearAction) =>
    change((from) => applyUnitGearChange(from, optionId, action));
  const handleQuantityChange = (delta: number) => {
    onUpdate((prevUnit) => {
      const next = Math.max(1, (prevUnit.quantity || 1) + delta);
      const updatedUnit: Unit = { ...prevUnit, quantity: next };
      updatedUnit.totalPoints = calculateUnitPoints(updatedUnit, updatedUnit.selectedOptions);
      return updatedUnit;
    });
  };
  const unitPoints = getSafeUnitPoints(unit);
  const abilities = shownAbilities(drawn, army);
  const isCrucible = unit.crucible === true;
  return (
    <div className="relative pb-4">
      <div className="sticky top-0 z-40 h-of-topbar bg-of-surface/95 dark:bg-of-surface-dark/95 backdrop-blur-sm border-b border-of-border dark:border-of-border-dark px-4 py-2.5 mb-3 flex justify-between items-center gap-2">
        <ActionButton variant="secondary" size="sm" onClick={onBack}>
          Back to Roster
        </ActionButton>
        <PointsBadge label={`${unitPoints} pts`} isZero={unitPoints === 0} size="sm" />
      </div>
      {/* One sticky stack: each sticking alone, the alert would cover the line. */}
      <div className="pointer-events-none sticky top-of-topbar z-30 [&>*]:pointer-events-auto">
        {refusal}
        <CrucibleNoticeBanner
          notice={describeRemovedPicks(removed.takenOff, removed.withModel, removed.counts)}
          onDismiss={() => setRemoved(NOTHING_REMOVED)}
        />
      </div>
      <div className="px-4 relative z-10 space-y-4">
        <UnitStatsCard
          unit={drawn}
          modelGroups={modelGroups}
          typeLabels={typeLabels}
          changes={isCrucible ? pickChanges : undefined}
        />
        {army.edition === '11th' && onAssignEnhancement && (
          <UnitEnhancementSection unit={unit} army={army} onAssign={onAssignEnhancement} />
        )}
        {modelGroups ? (
          isCrucible ? (
            <CrucibleChoiceSections
              unit={unit}
              typeViews={typeViews}
              otherArmyItemCounts={otherArmyItemCounts}
              labels={typeLabels}
              warnings={typeWarnings}
              totalPoints={unitPoints}
              onGroupChange={handleGroupChange}
            />
          ) : (
            <UnitModelsSection
              views={typeViews}
              labels={typeLabels}
              reasons={typeReasons}
              warnings={typeWarnings}
              unitGearViews={unitGearViews}
              totalPoints={unitPoints}
              onItemChange={handleItemChange}
              onCountChange={handleCountChange}
              onGroupChange={handleGroupChange}
              onUnitGearChange={handleUnitGearChange}
            />
          )
        ) : (
          <UnitCompositionSection unit={unit} onQuantityChange={handleQuantityChange} />
        )}
        {abilities.length > 0 && <UnitAbilitiesSection abilities={abilities} />}
        <UnitUnresolvedNote unit={drawn} />
      </div>
    </div>
  );
}
