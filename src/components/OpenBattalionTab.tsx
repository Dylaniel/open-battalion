'use client';

import { useState, Dispatch, SetStateAction } from 'react';
import ArmyCard from './ArmyCard';
import EditionToggle from './EditionToggle';
import { useArmyViewState } from '../hooks/useArmyViewState';
import NewArmyModal from './NewArmyModal';
import { Army, ArmyEdition } from '../types/army';
import ArmyDetailTab from './ArmyDetailTab';
import EditArmyModal from './EditArmyModal';
import { applyRosterEdit, describeListNotice, shownListNotice } from '../utils/rosterConversion';
import type { ListNotice } from '../utils/rosterConversion';
import { inListOrder } from '../utils/armyDefinitions';
import { withNewArmyId } from '../utils/armyId';
import { describeFullList, MAX_ARMIES } from '../utils/armyLimits';
import {
  armiesOfEdition,
  chooseEdition,
  findArmyInEdition,
  hiddenArmiesMessages,
  showAddedArmy,
} from '../utils/editionView';
import type { EditionViewState } from '../utils/editionView';
import { READ_ONLY_REASON, listPermissions, shouldCloseScreens } from '../utils/readOnlyList';
import ActionButton from './ActionButton';
import ArmyNotice from './ArmyNotice';
import UnofficialNotice from './UnofficialNotice';

interface OpenBattalionTabProps {
  armies: Army[];
  setArmies: Dispatch<SetStateAction<Army[]>>;
  /** Changes only when another tab replaced the stored list. */
  replaceToken: number;
  /** Changes only when a refused save reverted the stored list. */
  revertToken: number;
  /** Shows a notice on this tab (the army view or edit closed because another tab changed the army). */
  onNotice: (message: string) => void;
  /** The list is shown but nothing may change (task 8.31). */
  readOnly: boolean;
  /** The edition toggle's choice: only its armies are listed, opened and created. */
  edition: ArmyEdition;
  onEditionViewChange: Dispatch<SetStateAction<EditionViewState>>;
}

export default function OpenBattalionTab({
  armies,
  setArmies,
  replaceToken,
  revertToken,
  onNotice,
  readOnly,
  edition,
  onEditionViewChange,
}: OpenBattalionTabProps) {
  const { canCreate, canChange, canView } = listPermissions(readOnly);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { viewingArmyId, setViewingArmyId, editingArmyId, setEditingArmyId } = useArmyViewState(
    armies,
    replaceToken,
    onNotice
  );

  // What an edit from the list did to its army's units, until something else is done there.
  const [notice, setNotice] = useState<ListNotice | null>(null);
  const [lastRevertToken, setLastRevertToken] = useState(revertToken);
  if (lastRevertToken !== revertToken) {
    setLastRevertToken(revertToken);
    setNotice(null);
  }

  // When a reload turns read-only on, close whatever was open. Their ids and flag are kept state,
  // so without this they would reappear if a later reload turned read-only off (task 8.32). Set
  // during render (React's way to adjust state when a prop changes), so there is no effect to loop.
  const [wasReadOnly, setWasReadOnly] = useState(readOnly);
  if (wasReadOnly !== readOnly) {
    setWasReadOnly(readOnly);
    if (shouldCloseScreens(wasReadOnly, readOnly)) {
      setIsModalOpen(false);
      setViewingArmyId(null);
      setEditingArmyId(null);
    }
  }

  // A New Army card or Edit modal never carries over to the other edition.
  const [lastEdition, setLastEdition] = useState(edition);
  if (lastEdition !== edition) {
    setLastEdition(edition);
    setIsModalOpen(false);
    setEditingArmyId(null);
    setNotice(null);
  }

  const handleCreateArmy = (formData: Omit<Army, 'id'>) => {
    if (armies.length < MAX_ARMIES) {
      // Functional updater — resolves against the latest committed armies
      // state rather than the `armies` prop closed over at render time, so
      // a concurrent update (e.g. a Delete Army click landing in the same
      // tick) isn't silently overwritten. See the same fix in
      // `onArmyUpdate` below and in `ArmyDetailTab.tsx:22-28`.
      // Every created or imported army gets a fresh id here (`withNewArmyId`), whatever the
      // form data carries.
      const created = withNewArmyId(formData);
      setArmies((prevArmies) =>
        prevArmies.length < MAX_ARMIES ? [...prevArmies, created] : prevArmies
      );
      setIsModalOpen(false);
      // An imported file may be of the other edition: the toggle follows it.
      onEditionViewChange((view) => showAddedArmy(view, created));
    }
  };

  // A reload can turn read-only on while a screen is open: then the screens are not shown at all.
  const viewingArmy = canView ? findArmyInEdition(armies, viewingArmyId, edition) : undefined;
  const editingArmy = canChange ? findArmyInEdition(armies, editingArmyId, edition) : undefined;
  const fullList = describeFullList(armies);

  if (viewingArmyId !== null && viewingArmy !== undefined) {
    return (
      <ArmyDetailTab
        army={viewingArmy}
        revertToken={revertToken}
        replaceToken={replaceToken}
        onBack={() => {
          setEditingArmyId(null);
          setViewingArmyId(null);
        }}
        // The Edit modal opened from the army screen is tracked here, by army id, so it closes
        // with the view and the notice names both.
        isEditing={editingArmyId === viewingArmy.id}
        onEditStart={() => setEditingArmyId(viewingArmy.id)}
        onEditEnd={() => setEditingArmyId(null)}
        onArmyUpdate={(update) => {
          // Resolve against the latest committed `armies` state (the
          // functional form of setArmies), not the `armies` prop closed
          // over at render time — otherwise N rapid updates collapse into
          // 1 because each one is computed from the same stale snapshot.
          setArmies((prevArmies) => {
            const prevArmy = prevArmies.find((a) => a.id === viewingArmyId);
            if (!prevArmy) return prevArmies;
            const updated = update(prevArmy);
            return prevArmies.map((a) => (a === prevArmy ? updated : a));
          });
        }}
      />
    );
  }

  return (
    <>
      <ArmyNotice
        message={shownListNotice(notice, armies)}
        onDismiss={() => setNotice(null)}
        noTopBar
      />
      <section className="mx-4 mt-4">
        <EditionToggle
          edition={edition}
          onChoose={(next) => onEditionViewChange((view) => chooseEdition(view, next))}
        />
        <ActionButton
          variant="create"
          fullWidth
          onClick={() => {
            setEditingArmyId(null);
            setIsModalOpen(true);
          }}
          disabled={!canCreate || armies.length >= MAX_ARMIES}
          title={canCreate ? undefined : READ_ONLY_REASON}
          className="mb-4 py-3 text-base font-bold shadow-card dark:shadow-card-dark"
        >
          {canCreate && armies.length >= MAX_ARMIES
            ? `Army Limit Reached (${MAX_ARMIES})`
            : 'Create Army'}
        </ActionButton>
        {[...(fullList === null ? [] : [fullList]), ...hiddenArmiesMessages(armies)].map((line) => (
          <p key={line} className="mb-3 text-sm text-of-muted dark:text-of-muted-dark">
            {line}
          </p>
        ))}

        {isModalOpen && canCreate && (
          <NewArmyModal
            isOpen={true}
            onClose={() => setIsModalOpen(false)}
            armyCount={armies.length}
            edition={edition}
            onSubmit={handleCreateArmy}
          />
        )}

        <div>
          {inListOrder(armiesOfEdition(armies, edition)).map((army) => (
            <ArmyCard
              key={army.id}
              army={army}
              // Resolve against the army this card renders by its id, not a render-time
              // index, so several updates queued in one tick each hit their own army.
              onDelete={() => setArmies((prevArmies) => prevArmies.filter((a) => a.id !== army.id))}
              onView={() => {
                setIsModalOpen(false);
                setEditingArmyId(null);
                setNotice(null);
                setViewingArmyId(army.id);
              }}
              onEdit={() => {
                setIsModalOpen(false);
                setNotice(null);
                setEditingArmyId(army.id);
              }}
              readOnly={readOnly}
            />
          ))}
        </div>

        {editingArmyId !== null && editingArmy !== undefined && (
          <EditArmyModal
            key={editingArmy.id}
            isOpen={true}
            onClose={() => setEditingArmyId(null)}
            onSubmit={(data, { rosterUnits, notice: changes }) => {
              // Functional updater, same reasoning as handleCreateArmy/onDelete
              // above. Replace only the entry with the id this modal was opened for
              // (the id is kept: the form data has none); if it is gone, change nothing.
              const editedId = editingArmyId;
              setArmies((prevArmies) =>
                prevArmies.map((a) =>
                  a.id === editedId ? applyRosterEdit(a, data, rosterUnits).army : a
                )
              );
              const editedName = data.armyName ?? editingArmy.armyName;
              setNotice(describeListNotice(editingArmy.id, editedName, changes));
              setEditingArmyId(null);
            }}
            army={editingArmy}
          />
        )}

        <UnofficialNotice compact className="mt-6 mb-4 px-2" />
      </section>
    </>
  );
}
