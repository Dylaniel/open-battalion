import React, { useMemo } from 'react';
import { ArmyEdition, Unit } from '../types/army';
import { getEnhancementPoints } from '../utils/armyPricing';
import { isSupportUnit } from '../utils/unitAttachment';
import { describeUnitComposition, getSafeUnitPoints } from '../utils/unitUtils';
import { getUnitTypeWarnings } from '../utils/unitTypeWargear';
import PointsBadge from './PointsBadge';
import UnitMenu from './UnitMenu';

interface ArmyUnitRowProps {
  unit: Unit;
  category: string;
  edition?: ArmyEdition;
  copyOrdinal?: number;
  attachedToName?: string;
  isMenuOpen: boolean;
  onSelect: () => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onOpenAttach?: () => void;
  onDetach?: () => void;
  onDuplicate: () => void;
  onMakeWarlord: () => void;
  onDelete: () => void;
}

export default function ArmyUnitRow({
  unit,
  category,
  edition,
  copyOrdinal,
  attachedToName,
  isMenuOpen,
  onSelect,
  onToggleMenu,
  onCloseMenu,
  onOpenAttach,
  onDetach,
  onDuplicate,
  onMakeWarlord,
  onDelete,
}: ArmyUnitRowProps) {
  const warnings = useMemo(() => getUnitTypeWarnings(unit), [unit]);
  const unitPoints = getSafeUnitPoints(unit);
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  const showAttachBadge = unit.missingDatasheet !== true && attachedToName !== undefined;
  const showUnattachedSupport =
    unit.missingDatasheet !== true && attachedToName === undefined && isSupportUnit(unit);
  return (
    <div
      key={unit.id}
      onClick={() => onSelect()}
      className="relative flex scroll-mt-of-under-topbar cursor-pointer items-center justify-between gap-2 rounded-control border border-of-border bg-of-inset px-3 py-2.5 transition-colors hover:bg-of-border dark:border-of-border-dark dark:bg-of-inset-dark dark:hover:bg-of-border-strong-dark"
    >
      <div className="min-w-0 flex-1 flex flex-col">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="break-words font-medium text-of-ink dark:text-of-ink-dark">
            {unit.name}
          </span>
          {unit.isWarlord && (
            <span className="rounded border border-of-points-border bg-of-points-bg px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-of-points-ink dark:border-of-points-border-dark dark:bg-of-points-bg-dark dark:text-of-points-ink-dark">
              HQ
            </span>
          )}
          {copyOrdinal !== undefined && (
            <span className="rounded border border-of-border-strong bg-of-surface px-1.5 py-0.5 text-[10px] font-semibold text-of-muted dark:border-of-border-strong-dark dark:bg-of-surface-dark dark:text-of-muted-dark">
              Copy #{copyOrdinal}
            </span>
          )}
          {unit.missingDatasheet !== true && unit.enhancement !== undefined && (
            <span className="rounded border border-of-primary/40 bg-of-nav-active-bg px-1.5 py-0.5 text-[10px] font-semibold text-of-nav-active-ink dark:border-of-primary-dark/40 dark:bg-of-nav-active-bg-dark dark:text-of-nav-active-ink-dark">
              {unit.enhancement.name} (+{getEnhancementPoints(unit)} pts)
            </span>
          )}
          {showAttachBadge && (
            <span className="rounded border border-of-border-strong bg-of-surface px-1.5 py-0.5 text-[10px] font-semibold text-of-muted dark:border-of-border-strong-dark dark:bg-of-surface-dark dark:text-of-muted-dark">
              Attached to {attachedToName}
            </span>
          )}
          {showUnattachedSupport && (
            <span className="rounded border border-of-warning-border bg-of-warning-bg px-1.5 py-0.5 text-[10px] font-bold text-of-warning-ink dark:border-of-warning-border-dark dark:bg-of-warning-bg-dark dark:text-of-warning-ink-dark">
              Unattached Support
            </span>
          )}
        </div>
        {unit.missingDatasheet === true ? (
          <div className="mt-1">
            <span className="inline-block rounded border border-of-border-strong bg-of-surface px-1.5 py-0.5 text-[10px] font-bold text-of-muted dark:border-of-border-strong-dark dark:bg-of-surface-dark dark:text-of-muted-dark">
              Datasheet unavailable; not counted in points
            </span>
          </div>
        ) : (
          <div className="mt-1 text-xs text-of-muted dark:text-of-muted-dark">
            {describeUnitComposition(unit)}
          </div>
        )}
        {warnings.length > 0 && (
          <div className="mt-1">
            <span
              title={warnings.join('\n')}
              className="inline-block rounded border border-of-warning-border bg-of-warning-bg px-1.5 py-0.5 text-[10px] font-bold text-of-warning-ink dark:border-of-warning-border-dark dark:bg-of-warning-bg-dark dark:text-of-warning-ink-dark"
            >
              {warnings.length === 1 ? '1 thing to check' : `${warnings.length} things to check`}
            </span>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <PointsBadge
          label={`${unitPoints} pts`}
          isZero={unitPoints === 0}
          size="sm"
          className="shrink-0"
        />
        <button
          type="button"
          aria-label={`Actions for ${unit.name}`}
          onClick={stop(onToggleMenu)}
          className="scroll-mt-of-under-topbar rounded-control p-1 text-of-muted transition-colors hover:text-of-ink dark:text-of-muted-dark dark:hover:text-of-ink-dark"
        >
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            className="h-5 w-5"
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
          </svg>
        </button>

        {isMenuOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={stop(onCloseMenu)} />
            <UnitMenu
              unit={unit}
              category={category}
              edition={edition}
              attachedToName={attachedToName}
              onOpenAttach={onOpenAttach}
              onDetach={onDetach}
              onDuplicate={onDuplicate}
              onMakeWarlord={onMakeWarlord}
              onDelete={onDelete}
              onCloseMenu={onCloseMenu}
            />
          </>
        )}
      </div>
    </div>
  );
}
