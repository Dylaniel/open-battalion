import React from 'react';
import type { FocusEvent } from 'react';
import type { TypeView } from '../utils/typeWargear';
import StepperButton from './StepperButton';

interface WargearTypeHeaderProps {
  view: TypeView;
  label: string;
  increaseId: string;
  decreaseId: string;
  increaseNote: boolean;
  decreaseNote: boolean;
  increaseReason: string | undefined;
  decreaseReason: string | undefined;
  increaseReasonId: string;
  decreaseReasonId: string;
  onCountChange: (typeId: string, delta: number) => void;
  onCounterFocus: () => void;
  onCounterBlur: (e: FocusEvent<HTMLDivElement>) => void;
}

const describe = (ids: Array<string | false>): string | undefined => {
  const found = ids.filter((id): id is string => id !== false);
  return found.length > 0 ? found.join(' ') : undefined;
};

/**
 * Header row for a `WargearTypeBlock`: the type's label (or optional-single checkbox), its model
 * counter (or bare fixed count), and touch-visible muted reasons for disabled header controls.
 */
export default function WargearTypeHeader({
  view,
  label,
  increaseId,
  decreaseId,
  increaseNote,
  decreaseNote,
  increaseReason,
  decreaseReason,
  increaseReasonId,
  decreaseReasonId,
  onCountChange,
  onCounterFocus,
  onCounterBlur,
}: WargearTypeHeaderProps) {
  const bothReasons = increaseReason !== undefined && decreaseReason !== undefined;
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        {view.kind === 'optionalOne' ? (
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-of-ink dark:text-of-ink-dark">
            <input
              type="checkbox"
              checked={view.models > 0}
              disabled={view.models > 0 ? !view.canDecrease : !view.canIncrease}
              onChange={() => onCountChange(view.id, view.models > 0 ? -1 : 1)}
              title={view.models > 0 ? decreaseReason : increaseReason}
              aria-describedby={describe([
                increaseNote && increaseId,
                decreaseNote && decreaseId,
                view.models === 0 && increaseReason !== undefined && increaseReasonId,
                view.models > 0 && decreaseReason !== undefined && decreaseReasonId,
              ])}
              className="h-4 w-4 accent-of-primary dark:accent-of-primary-dark"
            />
            {label}
          </label>
        ) : (
          <h3 className="text-sm font-bold text-of-ink dark:text-of-ink-dark">{label}</h3>
        )}
        {view.showsCounter && (
          <div
            role="group"
            aria-label={`${label} models`}
            onFocusCapture={onCounterFocus}
            onBlurCapture={onCounterBlur}
            className="flex shrink-0 items-center space-x-3 rounded-control border border-of-border bg-of-inset p-1 dark:border-of-border-dark dark:bg-of-inset-dark"
          >
            <StepperButton
              variant="secondary"
              aria-label={`Remove one ${label}`}
              title={decreaseReason}
              aria-describedby={describe([
                decreaseNote && decreaseId,
                decreaseReason !== undefined && decreaseReasonId,
              ])}
              onClick={() => onCountChange(view.id, -1)}
              disabled={!view.canDecrease}
            >
              -
            </StepperButton>
            <span className="min-w-[2ch] text-center text-base font-bold tabular-nums text-of-ink dark:text-of-ink-dark">
              {view.models}
            </span>
            <StepperButton
              variant="primary"
              aria-label={`Add one ${label}`}
              title={increaseReason}
              aria-describedby={describe([
                increaseNote && increaseId,
                increaseReason !== undefined && increaseReasonId,
              ])}
              onClick={() => onCountChange(view.id, 1)}
              disabled={!view.canIncrease}
            >
              +
            </StepperButton>
          </div>
        )}
        {view.kind === 'fixed' && !view.showsCounter && (
          <span className="min-w-[2ch] px-2 text-center text-base font-bold tabular-nums text-of-ink dark:text-of-ink-dark">
            {view.models}
            <span className="sr-only"> models</span>
          </span>
        )}
      </div>
      {decreaseReason !== undefined && (
        <p
          id={decreaseReasonId}
          className="text-[11px] leading-snug text-of-subtle dark:text-of-subtle-dark"
        >
          {bothReasons ? `−: ${decreaseReason}` : decreaseReason}
        </p>
      )}
      {increaseReason !== undefined && (
        <p
          id={increaseReasonId}
          className="text-[11px] leading-snug text-of-subtle dark:text-of-subtle-dark"
        >
          {bothReasons ? `+: ${increaseReason}` : increaseReason}
        </p>
      )}
    </>
  );
}
