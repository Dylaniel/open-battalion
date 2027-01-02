import React, { useMemo, useState } from 'react';
import { Army, Unit } from '../types/army';
import { createArmyUnit, copyArmyUnit } from '../utils/unitUtils';
import { addUnit, deleteUnit, duplicateUnit, makeWarlord } from '../utils/armyActions';
import type { ArmyAction } from '../utils/armyActions';
import {
  countArmyItems,
  getArmyChangeError,
  getArmyTotalPoints,
  keepWithinArmyLimits,
} from '../utils/armyLimits';
import { getUnitCopyOrdinals, repriceArmyUnits } from '../utils/armyPricing';
import { assignEnhancement } from '../utils/enhancements';
import type { AvailableEnhancement } from '../utils/enhancements';
import { attachUnit } from '../utils/unitAttachment';
import { getEdition } from '../editions/registry';
import { getForeignUnitWarnings } from '../utils/factionChange';
import { applyRosterEdit } from '../utils/rosterConversion';
import type { ArmyEditOutcome } from '../utils/rosterConversion';
import { getUnitsForCategory, isOfferedUnder } from '../utils/armyCategories';
import { CATEGORIES, getArmyUnits } from '../utils/armyDefinitions';
import { useFactionUnits } from '../hooks/useFactionUnits';
import { unitMatchesArmy } from '../utils/subFactions';
import AttachUnitDialog from './AttachUnitDialog';
import EditArmyModal from './EditArmyModal';
import UnitDetailTab from './UnitDetailTab';
import BattleModeTab from './BattleModeTab';
import ArmyHeaderCard from './ArmyHeaderCard';
import WarlordWarningBanner from './WarlordWarningBanner';
import CategorySection from './CategorySection';
import ArmyTopBar from './ArmyTopBar';
import CeilingAlert from './CeilingAlert';
import ArmyNotice from './ArmyNotice';

interface ArmyDetailTabProps {
  army: Army;
  /** Changes only when a refused save reverted the stored list, clearing local notices. */
  revertToken: number;
  /** Changes only when another tab replaced the stored list. */
  replaceToken: number;
  onBack: () => void;
  // Functional updater rather than a plain Army: the caller (OpenBattalionTab)
  // resolves this against the latest committed armies state, not a
  // snapshot captured at render time. This lets N rapid interactions
  // (duplicate/add/delete/etc.) all apply instead of racing against a
  // stale `army` prop and silently dropping updates.
  onArmyUpdate: (update: (prevArmy: Army) => Army) => void;
  /**
   * Whether the Edit modal is open. Owned by the parent (by army id) so that, when another tab
   * changes this army, the view and the modal close together and one notice names both.
   */
  isEditing: boolean;
  onEditStart: () => void;
  onEditEnd: () => void;
}

export default function ArmyDetailTab({
  army,
  revertToken,
  replaceToken,
  onBack,
  onArmyUpdate,
  isEditing,
  onEditStart,
  onEditEnd,
}: ArmyDetailTabProps) {
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [attachingUnitId, setAttachingUnitId] = useState<string | null>(null);
  const [isBattleModeOpen, setIsBattleModeOpen] = useState(false);
  // Store only the id of the open unit, not the Unit object itself. The
  // displayed unit is derived below from the latest `army` prop on every
  // render, so it can never go stale after an update.
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  // Why the last change was refused (`getArmyChangeError`, or a Warlord rule).
  const [ceilingError, setCeilingError] = useState<string | null>(null);
  // What the last change did besides what was asked (the Warlord mark moved).
  const [notice, setNotice] = useState<string | null>(null);
  // Clear local action notices when a refused save reverts the list (adjust during render).
  const [lastRevertToken, setLastRevertToken] = useState(revertToken);
  if (lastRevertToken !== revertToken) {
    setLastRevertToken(revertToken);
    setNotice(null);
  }
  const picker = useFactionUnits(army.edition, army.faction, army.subFaction);
  const { units: allUnits, loading } = picker;

  const allArmyUnits = getArmyUnits(army);
  const currentPoints = getArmyTotalPoints(army);
  const copyOrdinals = useMemo(() => getUnitCopyOrdinals(army), [army]);
  const unitNamesById = useMemo(() => {
    const names = new Map<string, string>();
    for (const unit of getArmyUnits(army)) {
      if (unit && unit.missingDatasheet !== true) names.set(unit.id, unit.name);
    }
    return names;
  }, [army]);
  const attachingUnit = attachingUnitId
    ? (allArmyUnits.find((u) => u.id === attachingUnitId) ?? null)
    : null;
  const isOverPoints = currentPoints > army.points;
  const compositionWarnings = [
    ...getEdition(army.edition).getCompositionWarnings(army),
    ...getForeignUnitWarnings(army, picker),
  ];
  const selectedUnit = selectedUnitId
    ? (allArmyUnits.find((u) => u.id === selectedUnitId) ?? null)
    : null;
  const otherArmyItemCounts = useMemo(
    () =>
      selectedUnitId
        ? countArmyItems(getArmyUnits(army).filter((u) => u.id !== selectedUnitId))
        : new Map<string, number>(),
    [army, selectedUnitId]
  );

  // True (and shows the message) when taking the army to `nextArmy` is refused.
  const refuseIfInvalid = (nextArmy: Army): boolean => {
    const error = getArmyChangeError(army, nextArmy);
    setCeilingError(error);
    return error !== null;
  };

  // Get available units for selection
  const getAvailableUnits = (category: string): Unit[] =>
    allUnits.filter(
      (unit: Unit) =>
        isOfferedUnder(unit, category) &&
        unitMatchesArmy(unit.faction, army.faction, army.subFaction, army.edition)
    );

  // Feedback (`error`/`notice`) reflects the rendered `army` snapshot, while `onArmyUpdate`
  // always runs `action(prevArmy)` against the latest state (so rapid same-tick double clicks
  // stay state-safe even if feedback lags by one click).
  const runAction = (action: (target: Army) => ArmyAction): void => {
    const { error, notice } = action(army);
    setCeilingError(error);
    setNotice(notice);
    if (error === null) onArmyUpdate((prevArmy) => action(prevArmy).army);
  };

  //adds unit selected to the relevant category
  const handleAddUnit = (unit: Unit, category: string): void => {
    const armyUnit = createArmyUnit(unit);
    runAction((target) => addUnit(target, category, armyUnit));
  };

  const handleDeleteUnit = (unitId: string) => {
    runAction((target) => deleteUnit(target, unitId));
    setOpenMenuId(null);
  };

  const handleDuplicateUnit = (unit: Unit, category: string) => {
    // Generated once per click (not inside the updater, which may be
    // re-invoked by React) so each of N rapid clicks yields a distinct id
    // (see copyArmyUnit in unitUtils).
    const duplicatedUnit = copyArmyUnit(unit);
    runAction((target) => duplicateUnit(target, category, duplicatedUnit));
    setOpenMenuId(null);
  };

  const handleMakeWarlord = (unitId: string, category: string) => {
    if (category !== 'Characters') return; // Only characters can be warlord

    runAction((target) => makeWarlord(target, unitId));
    setOpenMenuId(null);
  };

  // False when the change is refused.
  const handleUnitUpdate = (update: (prevUnit: Unit) => Unit): boolean => {
    if (!selectedUnitId || !selectedUnit) return false;
    const unitId = selectedUnitId;
    const replaceUnit = (target: Army): Army => {
      const updatedArmy = { ...target };
      for (const cat of CATEGORIES) {
        const list = target[cat];
        if (list) {
          const index = list.findIndex((u) => u.id === unitId);
          if (index !== -1) {
            const newList = [...list];
            newList[index] = update(list[index]);
            updatedArmy[cat] = newList;
            return repriceArmyUnits(updatedArmy);
          }
        }
      }
      return target;
    };
    if (refuseIfInvalid(replaceUnit(army))) return false;

    onArmyUpdate((prevArmy) => keepWithinArmyLimits(prevArmy, replaceUnit(prevArmy)));
    return true;
  };

  //controls which category is expanded to add available units
  const handleToggleCategory = (category: string) => {
    setExpandedCategory(expandedCategory === category ? null : category);
  };

  const handleEditArmy = (data: Partial<Army>, { rosterUnits, notice }: ArmyEditOutcome) => {
    onArmyUpdate((prevArmy) => applyRosterEdit(prevArmy, data, rosterUnits).army);
    // Both speak of the army as it was: the edit may change the points limit or detachment behind them.
    setCeilingError(null);
    setNotice(notice);
    onEditEnd();
  };

  const categories = [
    'Characters',
    'Battleline',
    'Dedicated Transports',
    'Other Datasheets',
    'Allied Units',
  ];

  const handleAssignEnhancement = (candidate: AvailableEnhancement | null): void => {
    if (!selectedUnitId) return;
    const unitId = selectedUnitId;
    const result = assignEnhancement(army, unitId, candidate);
    setCeilingError(result.error);
    if (result.error === null) {
      onArmyUpdate((prevArmy) => assignEnhancement(prevArmy, unitId, candidate).army);
    }
  };

  const handleAttachUnit = (unitId: string, bodyguardId: string | null): void => {
    const result = attachUnit(army, unitId, bodyguardId);
    setCeilingError(result.error);
    if (result.error === null) {
      onArmyUpdate((prevArmy) => attachUnit(prevArmy, unitId, bodyguardId).army);
      setAttachingUnitId(null);
    }
  };

  if (selectedUnit) {
    return (
      <UnitDetailTab
        unit={selectedUnit}
        army={army}
        otherArmyItemCounts={otherArmyItemCounts}
        listVersion={`${revertToken}:${replaceToken}`}
        refusal={<CeilingAlert message={ceilingError} />}
        onBack={() => {
          setCeilingError(null);
          setSelectedUnitId(null);
        }}
        onUpdate={handleUnitUpdate}
        onAssignEnhancement={handleAssignEnhancement}
      />
    );
  }

  if (isBattleModeOpen) {
    return <BattleModeTab army={army} onBack={() => setIsBattleModeOpen(false)} />;
  }

  return (
    <div className="relative pb-4">
      <ArmyTopBar
        currentPoints={currentPoints}
        armyPoints={army.points}
        isOverPoints={isOverPoints}
        onBack={onBack}
        onBattleMode={() => setIsBattleModeOpen(true)}
      />

      <CeilingAlert message={ceilingError} />
      <ArmyNotice message={notice} onDismiss={() => setNotice(null)} />

      <div className="px-4 relative z-10">
        <ArmyHeaderCard army={army} onEdit={onEditStart} />

        <WarlordWarningBanner warnings={compositionWarnings} />

        <div className="space-y-3">
          {categories.map((category) => (
            <CategorySection
              key={category}
              army={army}
              copyIndexById={copyOrdinals.copyIndexById}
              unitNamesById={unitNamesById}
              category={category}
              categoryUnits={getUnitsForCategory(army, category)}
              availableUnits={getAvailableUnits(category)}
              isExpanded={expandedCategory === category}
              loading={loading}
              openMenuId={openMenuId}
              onToggleCategory={() => handleToggleCategory(category)}
              onSelectUnit={(unitId) => {
                setCeilingError(null);
                setNotice(null);
                setSelectedUnitId(unitId);
              }}
              onToggleMenu={(unitId) => setOpenMenuId(openMenuId === unitId ? null : unitId)}
              onCloseMenu={() => setOpenMenuId(null)}
              onOpenAttach={(unitId) => {
                setOpenMenuId(null);
                setAttachingUnitId(unitId);
              }}
              onDetach={(unitId) => {
                setOpenMenuId(null);
                handleAttachUnit(unitId, null);
              }}
              onDuplicate={(unit) => handleDuplicateUnit(unit, category)}
              onMakeWarlord={(unitId) => handleMakeWarlord(unitId, category)}
              onDelete={handleDeleteUnit}
              onAddUnit={(unit) => handleAddUnit(unit, category)}
            />
          ))}
        </div>
      </div>
      {attachingUnit && (
        <AttachUnitDialog
          unit={attachingUnit}
          army={army}
          onAttach={(bodyguardId) => handleAttachUnit(attachingUnit.id, bodyguardId)}
          onCancel={() => setAttachingUnitId(null)}
        />
      )}
      {isEditing && (
        <EditArmyModal
          key={army.id}
          isOpen={true}
          onClose={onEditEnd}
          onSubmit={handleEditArmy}
          army={army}
        />
      )}
    </div>
  );
}
