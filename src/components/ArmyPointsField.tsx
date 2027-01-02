'use client';

import { useId } from 'react';
import type { ArmyEdition, BattleSize } from '../types/army';
import BattleSizePicker from './BattleSizePicker';
import { FORM_FIELD_CLASS, FORM_LABEL_CLASS } from './formStyles';

const INPUT_CLASS = `min-w-0 flex-1 text-ellipsis ${FORM_FIELD_CLASS}`;

interface ArmyPointsFieldProps {
  edition: ArmyEdition;
  label: string;
  pointsText: string;
  battleSize?: BattleSize;
  required?: boolean;
  onPointsChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onBattleSizeSelect?: (nextSize: BattleSize, nextPointsText?: string) => void;
}

/** Points input shared by both army modals; shows 11th Battle Size presets above the input. */
export default function ArmyPointsField({
  edition,
  label,
  pointsText,
  battleSize,
  required,
  onPointsChange,
  onBattleSizeSelect,
}: ArmyPointsFieldProps) {
  const inputId = useId();

  return (
    <>
      {edition === '11th' && battleSize !== undefined && onBattleSizeSelect && (
        <BattleSizePicker value={battleSize} onSelect={onBattleSizeSelect} />
      )}
      <div className="mb-2 flex items-center">
        <label className={FORM_LABEL_CLASS} htmlFor={inputId}>
          {label}
        </label>
        <input
          id={inputId}
          name="points"
          type="text"
          inputMode="numeric"
          value={pointsText}
          onChange={onPointsChange}
          className={INPUT_CLASS}
          placeholder="2000"
          required={required}
        />
      </div>
    </>
  );
}
