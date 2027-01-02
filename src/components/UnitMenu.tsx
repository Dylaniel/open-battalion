import React, { useState } from 'react';
import { ArmyEdition, Unit } from '../types/army';
import { getAttachmentRole } from '../utils/unitAttachment';
import { isUnitChanged } from '../utils/unitChanges';
import ConfirmDialog from './ConfirmDialog';

interface UnitMenuProps {
  unit: Unit;
  category: string;
  edition?: ArmyEdition;
  attachedToName?: string;
  onOpenAttach?: () => void;
  onDetach?: () => void;
  onDuplicate: () => void;
  onMakeWarlord: () => void;
  onDelete: () => void;
  onCloseMenu: () => void;
}

const ITEM_CLS = 'w-full px-3 py-2 text-left transition-colors';
const PLAIN_CLS = 'text-of-ink hover:bg-of-inset dark:text-of-ink-dark dark:hover:bg-of-inset-dark';
const DISABLED_CLS = 'cursor-not-allowed text-of-disabled-ink dark:text-of-disabled-ink-dark';

/**
 * The content of a unit's ⋮ menu. It is mounted only while the menu is open, so the delete
 * question is gone when the menu closes. The question takes the menu's place, and cancelling it
 * closes the menu. Clicks stop here, or the row behind would open.
 */
export default function UnitMenu({
  unit,
  category,
  edition,
  attachedToName,
  onOpenAttach,
  onDetach,
  onDuplicate,
  onMakeWarlord,
  onDelete,
  onCloseMenu,
}: UnitMenuProps) {
  const [asking, setAsking] = useState(false);
  const canAttach =
    edition === '11th' && unit.missingDatasheet !== true && getAttachmentRole(unit) !== null;

  if (asking) {
    return (
      <ConfirmDialog
        heading={`Delete ${unit.name}?`}
        message={
          unit.missingDatasheet === true
            ? "It can't be added again."
            : 'Your changes to it will be lost.'
        }
        onConfirm={onDelete}
        onCancel={onCloseMenu}
      />
    );
  }

  return (
    <div
      className="absolute right-0 top-10 z-[50] mt-1 w-40 overflow-hidden rounded-control border border-of-border bg-of-surface shadow-card dark:border-of-border-dark dark:bg-of-surface-dark dark:shadow-card-dark"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-col py-1 text-sm">
        <button
          type="button"
          onClick={() => {
            if (unit.inPlayOnly !== true) onDuplicate();
          }}
          disabled={unit.inPlayOnly === true}
          className={`${ITEM_CLS} ${unit.inPlayOnly === true ? DISABLED_CLS : PLAIN_CLS}`}
        >
          Duplicate
          {unit.inPlayOnly === true && (
            <span className="block text-xs font-normal">No longer offered</span>
          )}
        </button>
        {canAttach && onOpenAttach !== undefined && (
          <button
            type="button"
            onClick={() => onOpenAttach()}
            className={`${ITEM_CLS} ${PLAIN_CLS}`}
          >
            Attach to...
          </button>
        )}
        {canAttach &&
          (attachedToName !== undefined || unit.attachedToUnitId !== undefined) &&
          onDetach !== undefined && (
            <button type="button" onClick={() => onDetach()} className={`${ITEM_CLS} ${PLAIN_CLS}`}>
              Detach
            </button>
          )}
        {category === 'Characters' && (
          <button
            type="button"
            onClick={() => {
              if (!unit.isWarlord) onMakeWarlord();
            }}
            disabled={unit.isWarlord}
            className={`${ITEM_CLS} ${unit.isWarlord ? DISABLED_CLS : PLAIN_CLS}`}
          >
            Make Warlord (HQ)
          </button>
        )}
        <button
          type="button"
          onClick={() => (isUnitChanged(unit) ? setAsking(true) : onDelete())}
          className={`${ITEM_CLS} text-of-danger-ink hover:bg-of-danger-bg dark:text-of-danger-ink-dark dark:hover:bg-of-danger-bg-dark`}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
