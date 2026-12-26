import type { ReactNode } from 'react';
import type { WargearAction, WargearOptionView } from '../utils/wargearSelection';
import StepperButton from './StepperButton';
import WargearChildGroups from './WargearChildGroups';
import WargearPriceChip from './WargearPriceChip';
import type { WargearGroupView } from '../utils/wargearSelection';

interface WargearGroupOptionRowProps {
  kind: 'select' | 'counter';
  option: WargearOptionView;
  optionCount: number;
  ownerLabel: string;
  radioName: string;
  unavailable: boolean;
  unavailableId: string;
  disabledReason: string;
  baseId: string;
  childGroups?: WargearGroupView[];
  onChange: (optionId: string, action: WargearAction) => void;
  renderOptionDetail?: (option: WargearOptionView) => ReactNode;
}

/** One option row (radio/checkbox or counter) of a `WargearGroupBlock`, plus any nested child groups. */
export default function WargearGroupOptionRow({
  kind,
  option,
  optionCount,
  ownerLabel,
  radioName,
  unavailable,
  unavailableId,
  disabledReason,
  baseId,
  childGroups,
  onChange,
  renderOptionDetail,
}: WargearGroupOptionRowProps) {
  const selectDisabled = option.count === 0 && !option.canAdd;
  const selectReasonId = `${baseId}-${option.id}-sel-reason`;
  const addReasonId = `${baseId}-${option.id}-add-reason`;
  const describe = (fallbackId: string): string | undefined =>
    unavailable ? unavailableId : fallbackId;
  return (
    <li>
      {kind === 'select' ? (
        <label
          className={`flex ${renderOptionDetail ? 'items-start' : 'items-center'} gap-2 rounded-control border border-of-border bg-of-inset px-2.5 py-1.5 dark:border-of-border-dark dark:bg-of-inset-dark ${selectDisabled ? 'cursor-not-allowed text-of-disabled-ink dark:text-of-disabled-ink-dark' : 'cursor-pointer text-of-ink dark:text-of-ink-dark'}`}
        >
          <input
            type={optionCount > 1 ? 'radio' : 'checkbox'}
            name={radioName}
            checked={option.count > 0}
            disabled={selectDisabled}
            title={selectDisabled ? disabledReason : undefined}
            aria-describedby={selectDisabled ? describe(selectReasonId) : undefined}
            onClick={() => {
              if (option.count > 0 && option.canRemove) onChange(option.id, 'remove');
            }}
            onChange={() => {
              if (option.count === 0) onChange(option.id, 'select');
            }}
            className={`${renderOptionDetail ? 'mt-0.5 ' : ''}h-4 w-4 shrink-0 accent-of-primary dark:accent-of-primary-dark`}
          />
          {selectDisabled && !unavailable && (
            <span id={selectReasonId} className="sr-only">
              {disabledReason}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <span className="break-words text-sm">
              {option.name}
              {option.points !== undefined && <WargearPriceChip points={option.points} />}
            </span>
            {renderOptionDetail?.(option)}
          </div>
        </label>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-control border border-of-border bg-of-inset px-2.5 py-1.5 dark:border-of-border-dark dark:bg-of-inset-dark">
          <div className="min-w-0 flex-1">
            <span className="break-words text-sm text-of-ink dark:text-of-ink-dark">
              {option.name}
              {option.points !== undefined && <WargearPriceChip points={option.points} />}
            </span>
            {renderOptionDetail?.(option)}
          </div>
          <div className="flex shrink-0 items-center space-x-3">
            <StepperButton
              variant="secondary"
              aria-label={`Remove ${option.name} from ${ownerLabel}`}
              onClick={() => onChange(option.id, 'remove')}
              disabled={!option.canRemove}
            >
              -
            </StepperButton>
            <span className="min-w-[2ch] text-center text-base font-bold tabular-nums text-of-ink dark:text-of-ink-dark">
              {option.count}
            </span>
            <StepperButton
              variant="primary"
              aria-label={`Add ${option.name} to ${ownerLabel}`}
              title={!option.canAdd ? disabledReason : undefined}
              aria-describedby={!option.canAdd ? describe(addReasonId) : undefined}
              onClick={() => onChange(option.id, 'add')}
              disabled={!option.canAdd}
            >
              +
            </StepperButton>
            {!option.canAdd && !unavailable && (
              <span id={addReasonId} className="sr-only">
                {disabledReason}
              </span>
            )}
          </div>
        </div>
      )}
      {childGroups !== undefined && childGroups.length > 0 && (
        <WargearChildGroups
          parentOptionId={option.id}
          childGroups={childGroups}
          ownerLabel={ownerLabel}
          onChange={onChange}
        />
      )}
    </li>
  );
}
