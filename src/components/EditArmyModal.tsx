'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Army } from '../types/army';
import ArmyNoteField from './ArmyNoteField';
import FactionSelects from './FactionSelects';
import { getArmyFormError, parsePointsText } from '../utils/armyForm';
import { createFactionChangeGate } from '../utils/factionChange';
import { getEdition } from '../editions/registry';
import ActionButton from './ActionButton';
import SurfaceCard from './SurfaceCard';
import { FORM_FIELD_CLASS, FORM_LABEL_CLASS } from './formStyles';

const INPUT_CLASS = `min-w-0 flex-1 text-ellipsis ${FORM_FIELD_CLASS}`;
const ERROR_CLASS =
  'mt-4 max-h-[40dvh] shrink-0 overflow-y-auto break-words text-sm text-of-danger-ink dark:text-of-danger-ink-dark';

interface EditArmyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (formData: Partial<Army>) => void;
  army: Army;
}

// Form state is seeded from `army` once, on mount. Parents mount this per open and
// key it on army.id, so a cross-tab reload (new army object, same record) keeps the
// typed text, while opening on another army or reopening starts from stored values.
export default function EditArmyModal({ isOpen, onClose, onSubmit, army }: EditArmyModalProps) {
  const idPrefix = useId();
  const [formData, setFormData] = useState({
    armyName: army.armyName,
    faction: army.faction,
    subFaction: army.subFaction,
    detachment: army.detachment,
    note: army.note ?? '',
  });
  // The raw text of the points field: kept as typed and checked on save (a number state would
  // swallow "1.5", "0" or an empty field without telling the user).
  const [pointsText, setPointsText] = useState(String(army.points));

  const [error, setError] = useState<string | null>(null);

  // A change of faction or chapter waits for the new roster (`factionChange.ts`). Any further
  // edit, and closing the pop-up, drops the waiting check.
  const [checking, setChecking] = useState(false);
  const [gate] = useState(() => createFactionChangeGate(setChecking));
  useEffect(() => () => gate.cancel(), [gate]);
  const armyRef = useRef(army);
  useLayoutEffect(() => {
    armyRef.current = army;
  }, [army]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const points = parsePointsText(pointsText);
    const problem = getArmyFormError({ ...formData, points });
    setError(problem);
    if (problem !== null) return;
    const note = formData.note.trim() || undefined;
    void gate.submit({
      getArmy: () => armyRef.current,
      selection: formData,
      save: () => onSubmit({ ...formData, points, note }),
      refuse: setError,
    });
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    gate.cancel();
    setError(null);

    if (name === 'points') {
      setPointsText(value);
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <SurfaceCard className="mx-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col">
        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-col">
          {/* Scrolls on a short screen; the error and the buttons stay. -m-1 p-1: focus rings. */}
          <div className="-m-1 min-h-0 space-y-4 overflow-y-auto p-1">
            <h3 className="text-xl font-bold mb-4 text-center text-of-ink dark:text-of-ink-dark">
              Edit Army
            </h3>
            <div className="flex items-center mb-2">
              <label className={FORM_LABEL_CLASS} htmlFor={`${idPrefix}-armyName`}>
                Army Name
              </label>
              <input
                id={`${idPrefix}-armyName`}
                name="armyName"
                type="text"
                value={formData.armyName}
                onChange={handleInputChange}
                className={INPUT_CLASS}
                required
              />
            </div>
            <div className="text-sm text-of-muted dark:text-of-muted-dark">
              <div className="flex items-center">
                <span className={FORM_LABEL_CLASS}>Edition</span>
                <span className="font-semibold">{getEdition(army.edition).pillLabel}</span>
              </div>
              <p className="mt-1 text-xs">The edition can&apos;t be changed after creation.</p>
            </div>
            <FactionSelects
              edition={army.edition}
              value={{
                faction: formData.faction,
                subFaction: formData.subFaction,
                detachment: formData.detachment,
              }}
              onChange={(next) => {
                gate.cancel();
                setError(null);
                setFormData((prev) => ({ ...prev, ...next, subFaction: next.subFaction }));
              }}
            />
            <div className="flex items-center mb-2">
              <label className={FORM_LABEL_CLASS} htmlFor={`${idPrefix}-points`}>
                Points Limit
              </label>
              <input
                id={`${idPrefix}-points`}
                name="points"
                type="text"
                inputMode="numeric"
                value={pointsText}
                onChange={handleInputChange}
                className={INPUT_CLASS}
                required
              />
            </div>
            <ArmyNoteField value={formData.note} onChange={handleInputChange} />
          </div>
          {error && (
            <div role="alert" className={ERROR_CLASS}>
              {error}
            </div>
          )}
          <div className="mt-4 flex shrink-0 justify-end gap-2">
            <ActionButton type="button" variant="secondary" onClick={onClose}>
              Cancel
            </ActionButton>
            <ActionButton type="submit" variant="primary" disabled={checking}>
              Save Changes
            </ActionButton>
          </div>
        </form>
      </SurfaceCard>
    </div>
  );
}
