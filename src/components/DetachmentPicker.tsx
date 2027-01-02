'use client';

import { useId } from 'react';
import type { BattleSize, DetachmentMeta } from '../types/army';
import {
  canAddDetachment,
  findDetachmentMeta,
  formatDpStatus,
  getDetachmentDpUsed,
  getDpBudget,
  isIncursionSingle3Dp,
} from '../utils/battleSize';
import DetachmentRow, { DP_BADGE_CLASS, DP_OVER_BADGE_CLASS } from './DetachmentRow';
import { FORM_LABEL_CLASS } from './formStyles';

interface DetachmentPickerProps {
  faction: string;
  selected: readonly string[];
  options: readonly string[];
  metaList: readonly DetachmentMeta[];
  battleSize?: BattleSize;
  points: number;
  onChange: (next: string[]) => void;
}

/** 11th-edition multi-detachment picker with DP budget, Force Dispositions and UNIQUE refusal. */
export default function DetachmentPicker({
  faction,
  selected,
  options,
  metaList,
  battleSize,
  points,
  onChange,
}: DetachmentPickerProps) {
  const idPrefix = useId();
  const dpLabel = formatDpStatus(selected, metaList, battleSize, points);
  const used = getDetachmentDpUsed(selected, metaList);
  const budget = getDpBudget(battleSize, points);
  const isOverBudget =
    budget !== null &&
    used > budget &&
    !isIncursionSingle3Dp(selected, metaList, battleSize, points);

  const candidates = options.filter((name) => !selected.includes(name));

  return (
    <div className="mb-2 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${idPrefix}-label`} className={FORM_LABEL_CLASS}>
          Detachments
        </span>
        <span className={isOverBudget ? DP_OVER_BADGE_CLASS : DP_BADGE_CLASS} aria-live="polite">
          {dpLabel}
        </span>
      </div>

      {!faction ? (
        <p className="text-xs text-of-subtle dark:text-of-subtle-dark">
          Select a faction to choose detachments.
        </p>
      ) : (
        <div role="group" aria-labelledby={`${idPrefix}-label`} className="space-y-2">
          {selected.length === 0 ? (
            <p className="text-xs text-of-subtle dark:text-of-subtle-dark">
              No detachments selected.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {selected.map((name) => (
                <DetachmentRow
                  key={name}
                  name={name}
                  meta={findDetachmentMeta(name, metaList)}
                  actionLabel="Remove"
                  ariaLabel={`Remove ${name}`}
                  variant="secondary"
                  onAction={() => onChange(selected.filter((item) => item !== name))}
                />
              ))}
            </ul>
          )}

          {candidates.length > 0 && (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
              {candidates.map((name, index) => {
                const check = canAddDetachment(selected, name, metaList, battleSize, points);
                return (
                  <DetachmentRow
                    key={name}
                    name={name}
                    meta={findDetachmentMeta(name, metaList)}
                    actionLabel="Add"
                    ariaLabel={`Add ${name}`}
                    variant="create"
                    disabled={!check.allowed}
                    reason={check.reason}
                    reasonId={`${idPrefix}-reason-${index}`}
                    onAction={() => onChange([...selected, name])}
                  />
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
