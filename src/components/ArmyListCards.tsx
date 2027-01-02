'use client';

import type { Army, ArmyEdition } from '../types/army';
import { inListOrder } from '../utils/armyDefinitions';
import { armiesOfEdition } from '../utils/editionView';
import ArmyCard from './ArmyCard';
import PortToEleventhModal from './PortToEleventhModal';

interface ArmyListCardsProps {
  armies: readonly Army[];
  edition: ArmyEdition;
  readOnly: boolean;
  portingArmy: Army | null;
  onPortCancel: () => void;
  onPortSaved: (created: Army) => void;
  onDelete: (armyId: string) => void;
  onView: (armyId: string) => void;
  onEdit: (armyId: string) => void;
  onPort: (army: Army) => void;
}

/** Filtered, ordered list of `ArmyCard` entries plus the guided Port-to-11th modal. */
export default function ArmyListCards({
  armies,
  edition,
  readOnly,
  portingArmy,
  onPortCancel,
  onPortSaved,
  onDelete,
  onView,
  onEdit,
  onPort,
}: ArmyListCardsProps) {
  return (
    <>
      <div>
        {inListOrder(armiesOfEdition(armies, edition)).map((army) => (
          <ArmyCard
            key={army.id}
            army={army}
            onDelete={() => onDelete(army.id)}
            onView={() => onView(army.id)}
            onEdit={() => onEdit(army.id)}
            onPort={() => onPort(army)}
            readOnly={readOnly}
          />
        ))}
      </div>
      {portingArmy !== null && (
        <PortToEleventhModal
          sourceArmy={portingArmy}
          armyCount={armies.length}
          onCancel={onPortCancel}
          onSaved={onPortSaved}
        />
      )}
    </>
  );
}
