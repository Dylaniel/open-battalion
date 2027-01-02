import React, { useId } from 'react';
import type { Army, Unit } from '../types/army';
import { getEnhancementPoints } from '../utils/armyPricing';
import { canAssignEnhancement, getAvailableEnhancements } from '../utils/enhancements';
import type { AvailableEnhancement } from '../utils/enhancements';
import ActionButton from './ActionButton';
import PointsBadge from './PointsBadge';
import SurfaceCard from './SurfaceCard';

interface UnitEnhancementSectionProps {
  unit: Unit;
  army: Army;
  onAssign: (candidate: AvailableEnhancement | null) => void;
}

/**
 * 11th-edition enhancement selector for a unit screen. Renders nothing for 10th armies or when
 * the selected detachments offer no enhancements and none is assigned.
 */
export default function UnitEnhancementSection({
  unit,
  army,
  onAssign,
}: UnitEnhancementSectionProps) {
  const baseId = useId();
  if (army.edition !== '11th') return null;

  const available = getAvailableEnhancements(army);
  const assigned = unit.enhancement;
  if (available.length === 0 && assigned === undefined) return null;

  const assignedPts = getEnhancementPoints(unit);

  return (
    <SurfaceCard padding="md" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-of-ink dark:text-of-ink-dark">Enhancement</h3>
        {assigned !== undefined && (
          <PointsBadge label={`+${assignedPts} pts`} isZero={assignedPts === 0} size="sm" />
        )}
      </div>

      {assigned !== undefined ? (
        <div className="flex items-start justify-between gap-2 rounded-control border border-of-border bg-of-inset px-3 py-2 dark:border-of-border-dark dark:bg-of-inset-dark">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="break-words text-sm font-medium text-of-ink dark:text-of-ink-dark">
                {assigned.name}
              </span>
              {assigned.upgrade === true && (
                <span className="rounded border border-of-border-strong bg-of-surface px-1.5 py-0.5 text-[10px] font-semibold text-of-muted dark:border-of-border-strong-dark dark:bg-of-surface-dark dark:text-of-muted-dark">
                  (Upgrade)
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-of-muted dark:text-of-muted-dark">
              {assigned.detachment}
            </p>
          </div>
          <ActionButton
            variant="secondary"
            size="sm"
            onClick={() => onAssign(null)}
            aria-label={`Remove ${assigned.name}`}
          >
            Remove
          </ActionButton>
        </div>
      ) : (
        <ul className="space-y-2">
          {available.map((candidate, index) => {
            const check = canAssignEnhancement(army, unit, candidate);
            const reasonId = `${baseId}-reason-${index}`;
            const pts =
              typeof candidate.points === 'number' &&
              Number.isFinite(candidate.points) &&
              candidate.points > 0
                ? candidate.points
                : 0;
            return (
              <li
                key={`${candidate.detachment}::${candidate.id}`}
                className="rounded-control border border-of-border bg-of-inset px-3 py-2 dark:border-of-border-dark dark:bg-of-inset-dark"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="break-words text-sm font-medium text-of-ink dark:text-of-ink-dark">
                        {candidate.name}
                      </span>
                      {candidate.upgrade === true && (
                        <span className="rounded border border-of-border-strong bg-of-surface px-1.5 py-0.5 text-[10px] font-semibold text-of-muted dark:border-of-border-strong-dark dark:bg-of-surface-dark dark:text-of-muted-dark">
                          (Upgrade)
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-of-muted dark:text-of-muted-dark">
                      {candidate.detachment} · +{pts} pts
                    </p>
                  </div>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    disabled={!check.allowed}
                    title={check.reason ?? undefined}
                    aria-describedby={!check.allowed && check.reason ? reasonId : undefined}
                    aria-label={`Assign ${candidate.name}`}
                    onClick={() => onAssign(candidate)}
                  >
                    Assign
                  </ActionButton>
                </div>
                {!check.allowed && check.reason && (
                  <p id={reasonId} className="mt-1 text-xs text-of-muted dark:text-of-muted-dark">
                    {check.reason}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SurfaceCard>
  );
}
