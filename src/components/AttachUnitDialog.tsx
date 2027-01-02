import React, { useId } from 'react';
import type { Army, Unit } from '../types/army';
import { getArmyUnits } from '../utils/armyDefinitions';
import { canAttachUnit } from '../utils/unitAttachment';
import ActionButton from './ActionButton';
import FormDialog from './FormDialog';

interface AttachUnitDialogProps {
  unit: Unit;
  army: Army;
  onAttach: (bodyguardId: string | null) => void;
  onCancel: () => void;
}

/**
 * Dialog for attaching a 11th-edition Leader or Support unit to a Bodyguard unit in the army.
 * Lists every other non-stub unit with disabled reasons from `canAttachUnit` wired via
 * `aria-describedby`.
 */
export default function AttachUnitDialog({
  unit,
  army,
  onAttach,
  onCancel,
}: AttachUnitDialogProps) {
  const headingId = useId();
  const baseId = useId();
  const candidates = getArmyUnits(army).filter(
    (entry) => entry && entry.missingDatasheet !== true && entry.id !== unit.id
  );
  const currentTarget =
    unit.attachedToUnitId !== undefined
      ? candidates.find((entry) => entry.id === unit.attachedToUnitId)
      : undefined;

  return (
    <FormDialog headingId={headingId} onCancel={onCancel}>
      <h2
        id={headingId}
        tabIndex={-1}
        className="text-center text-base font-bold text-of-ink outline-none dark:text-of-ink-dark"
      >
        Attach {unit.name}
      </h2>

      <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
        {currentTarget !== undefined && (
          <div className="flex items-center justify-between gap-2 rounded-control border border-of-border bg-of-inset px-3 py-2 dark:border-of-border-dark dark:bg-of-inset-dark">
            <span className="min-w-0 flex-1 break-words text-xs text-of-muted dark:text-of-muted-dark">
              Currently attached to{' '}
              <strong className="text-of-ink dark:text-of-ink-dark">{currentTarget.name}</strong>
            </span>
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() => onAttach(null)}
              aria-label={`Detach ${unit.name} from ${currentTarget.name}`}
            >
              Detach
            </ActionButton>
          </div>
        )}

        {candidates.length === 0 ? (
          <p className="py-2 text-center text-sm text-of-muted dark:text-of-muted-dark">
            No other units in this army.
          </p>
        ) : (
          <ul className="space-y-2">
            {candidates.map((candidate, index) => {
              const check = canAttachUnit(army, unit.id, candidate.id);
              const isCurrent = unit.attachedToUnitId === candidate.id;
              const reasonId = `${baseId}-reason-${index}`;
              return (
                <li
                  key={candidate.id}
                  className="rounded-control border border-of-border bg-of-inset px-3 py-2 dark:border-of-border-dark dark:bg-of-inset-dark"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 break-words text-sm font-medium text-of-ink dark:text-of-ink-dark">
                      {candidate.name}
                    </span>
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      disabled={isCurrent || !check.allowed}
                      title={!isCurrent ? (check.reason ?? undefined) : undefined}
                      aria-describedby={
                        !isCurrent && !check.allowed && check.reason ? reasonId : undefined
                      }
                      aria-label={`Attach ${unit.name} to ${candidate.name}`}
                      onClick={() => onAttach(candidate.id)}
                    >
                      {isCurrent ? 'Attached' : 'Attach'}
                    </ActionButton>
                  </div>
                  {!isCurrent && !check.allowed && check.reason && (
                    <p id={reasonId} className="mt-1 text-xs text-of-muted dark:text-of-muted-dark">
                      {check.reason}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-4 flex justify-center">
        <ActionButton variant="secondary" onClick={onCancel}>
          Cancel
        </ActionButton>
      </div>
    </FormDialog>
  );
}
