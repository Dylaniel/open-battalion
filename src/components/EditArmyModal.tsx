'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Army, BattleSize } from '../types/army';
import ArmyNoteField from './ArmyNoteField';
import ArmyPointsField from './ArmyPointsField';
import FactionSelects from './FactionSelects';
import FormDialog from './FormDialog';
import { getArmyFormError, parsePointsText } from '../utils/armyForm';
import { createFactionChangeGate } from '../utils/factionChange';
import { submitArmyEdit, type ArmyEditOutcome } from '../utils/rosterConversion';
import { getArmyDetachments } from '../utils/subFactions';
import { getEdition } from '../editions/registry';
import ActionButton from './ActionButton';
import { FORM_FIELD_CLASS, FORM_LABEL_CLASS } from './formStyles';

const INPUT_CLASS = `min-w-0 flex-1 text-ellipsis ${FORM_FIELD_CLASS}`;
const TITLE_CLASS =
  'text-xl font-bold mb-4 text-center text-of-ink dark:text-of-ink-dark outline-none';
const ERROR_CLASS =
  'mt-4 max-h-[40dvh] shrink-0 overflow-y-auto break-words text-sm text-of-danger-ink dark:text-of-danger-ink-dark';

interface EditArmyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (formData: Partial<Army>, outcome: ArmyEditOutcome) => void;
  army: Army;
}

// Form state seeds once on mount (parent keys by army.id) so unrelated reloads keep typed text.
export default function EditArmyModal({ isOpen, onClose, onSubmit, army }: EditArmyModalProps) {
  const idPrefix = useId();
  const isEleventh = army.edition === '11th';
  const [formData, setFormData] = useState({
    armyName: army.armyName,
    faction: army.faction,
    subFaction: army.subFaction,
    detachment: army.detachment,
    detachments: isEleventh ? getArmyDetachments(army) : undefined,
    battleSize: isEleventh ? ((army.battleSize ?? 'custom') as BattleSize) : undefined,
    note: army.note ?? '',
  });
  // Raw points text checked on save (number state would swallow "1.5", "0" or empty silently).
  const [pointsText, setPointsText] = useState(String(army.points));
  const [error, setError] = useState<string | null>(null);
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
    const problem = getArmyFormError({ ...formData, edition: army.edition, points });
    setError(problem);
    if (problem !== null) return;
    const note = formData.note.trim() || undefined;
    const data = { ...formData, points, note };
    void submitArmyEdit(gate, () => armyRef.current, data, onSubmit, setError);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    gate.cancel();
    setError(null);
    if (name === 'points') setPointsText(value);
    else setFormData((prev) => ({ ...prev, [name]: value }));
  };

  if (!isOpen) return null;

  return (
    <FormDialog headingId={`${idPrefix}-title`} onCancel={onClose}>
      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-col">
        {/* Scrolls on a short screen; the error and the buttons stay. p-1: focus rings. */}
        <div className="-m-1 min-h-0 scroll-p-1 space-y-4 overflow-y-auto p-1">
          <h3 id={`${idPrefix}-title`} tabIndex={-1} className={TITLE_CLASS}>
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
            battleSize={formData.battleSize}
            points={parsePointsText(pointsText)}
            value={{
              faction: formData.faction,
              subFaction: formData.subFaction,
              detachment: formData.detachment,
              detachments: formData.detachments,
            }}
            onChange={(next) => {
              gate.cancel();
              setError(null);
              setFormData((prev) => ({ ...prev, ...next, subFaction: next.subFaction }));
            }}
          />
          <ArmyPointsField
            edition={army.edition}
            label="Points Limit"
            pointsText={pointsText}
            battleSize={formData.battleSize}
            required
            onPointsChange={handleInputChange}
            onBattleSizeSelect={(size, nextPoints) => {
              gate.cancel();
              setError(null);
              setFormData((prev) => ({ ...prev, battleSize: size }));
              if (nextPoints !== undefined) setPointsText(nextPoints);
            }}
          />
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
          {/* Not `disabled`, which drops the focus; the gate ignores a second press. */}
          <ActionButton type="submit" variant="primary" aria-disabled={checking}>
            Save Changes
          </ActionButton>
        </div>
      </form>
    </FormDialog>
  );
}
