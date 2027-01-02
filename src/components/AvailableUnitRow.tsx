import React, { useState } from 'react';
import { Unit } from '../types/army';
import { hasInvulnerableSave } from '../utils/characteristics';
import { pickerSaveLines } from '../utils/invulnerableSave';
import { drawPickerItemEffects, pickerItemNoteLines } from '../utils/itemEffects';
import { resolveUnit } from '../utils/resolveUnit';
import { getDisplayStats, getUnitPickerPrice } from '../utils/unitUtils';
import ActionButton from './ActionButton';
import PointsBadge from './PointsBadge';
import StatGrid from './StatGrid';
import WeaponRows from './WeaponRows';

interface AvailableUnitRowProps {
  unit: Unit;
  price?: number;
  onAdd: () => void;
}

export default function AvailableUnitRow({ unit, price, onAdd }: AvailableUnitRowProps) {
  const [expanded, setExpanded] = useState(false);
  // Task 6.4 schema: prefer the unit's modelGroups for the preview
  // statline; a unit with no model groups shows its flat stats.
  // A [Crucible] character shows no weapon it has to pick first. `onAdd` adds the datasheet itself.
  const drawn = resolveUnit(unit);
  // The default squad's statline as its items make it.
  const items = drawPickerItemEffects(drawn);
  const displayStats = getDisplayStats(items.unit);
  const displayedPrice = price ?? getUnitPickerPrice(unit);

  return (
    <div className="scroll-mt-of-under-topbar overflow-hidden rounded-control border border-of-border bg-of-inset dark:border-of-border-dark dark:bg-of-inset-dark">
      <div
        className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-of-border dark:hover:bg-of-border-strong-dark"
        onClick={() => setExpanded(!expanded)}
      >
        <span className="min-w-0 flex-1 break-words text-sm font-medium text-of-ink dark:text-of-ink-dark">
          {unit.name}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <PointsBadge
            label={`${displayedPrice} pts`}
            isZero={displayedPrice === 0}
            size="sm"
            className="shrink-0"
          />
          <ActionButton
            variant="create"
            size="sm"
            className="scroll-mt-of-under-topbar"
            onClick={(e) => {
              e.stopPropagation();
              onAdd();
            }}
          >
            Add
          </ActionButton>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-of-border bg-of-surface p-3 text-sm dark:border-of-border-dark dark:bg-of-surface-dark">
          <div className="mb-3">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-of-muted dark:text-of-muted-dark">
              Stats
            </h4>
            <StatGrid stats={displayStats} showInvulnerable={hasInvulnerableSave(items.unit)} />
            {[...pickerSaveLines(items.unit), ...pickerItemNoteLines(items)].map((line) => (
              <p
                key={line}
                className="mt-1 break-words text-xs text-of-muted dark:text-of-muted-dark"
              >
                {line}
              </p>
            ))}
          </div>

          {drawn.weapons && drawn.weapons.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-of-muted dark:text-of-muted-dark">
                Weapons
              </h4>
              <WeaponRows weapons={drawn.weapons} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
