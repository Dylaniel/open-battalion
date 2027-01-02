'use client';

import { useId } from 'react';
import type { BattleSize } from '../types/army';
import { BATTLE_SIZE_PRESETS } from '../utils/battleSize';
import { FORM_LABEL_CLASS } from './formStyles';

interface BattleSizePickerProps {
  value: BattleSize;
  onSelect: (nextSize: BattleSize, nextPointsText?: string) => void;
}

const BUTTON_BASE =
  'rounded-control border px-2 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-of-primary dark:focus-visible:ring-of-primary-dark';
const ACTIVE_CLASS =
  'border-transparent bg-of-primary text-of-primary-ink dark:bg-of-primary-dark dark:text-of-primary-ink-dark';
const INACTIVE_CLASS =
  'border-of-border-strong bg-of-inset text-of-ink hover:bg-of-border dark:border-of-border-strong-dark dark:bg-of-inset-dark dark:text-of-ink-dark dark:hover:bg-of-border-strong-dark';

/** 11th-edition Battle Size preset buttons wired to `battleSize` and `pointsText`. */
export default function BattleSizePicker({ value, onSelect }: BattleSizePickerProps) {
  const labelId = useId();

  return (
    <div className="mb-2 flex items-start">
      <span id={labelId} className={`${FORM_LABEL_CLASS} pt-1`}>
        Size
      </span>
      <div role="group" aria-labelledby={labelId} className="flex min-w-0 flex-1 flex-wrap gap-1.5">
        {BATTLE_SIZE_PRESETS.map((preset) => {
          const active = value === preset.id;
          const label =
            preset.points !== null
              ? `${preset.label} ${preset.points.toLocaleString('en-US')}`
              : preset.label;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() =>
                onSelect(preset.id, preset.points !== null ? String(preset.points) : undefined)
              }
              className={`${BUTTON_BASE} ${active ? ACTIVE_CLASS : INACTIVE_CLASS}`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
