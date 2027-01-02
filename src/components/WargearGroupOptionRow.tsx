import type { ReactNode } from 'react';
import { getGroupOptionReason } from '../utils/typeReasons';
import type { WargearAction, WargearGroupView, WargearOptionView } from '../utils/wargearSelection';
import StepperButton from './StepperButton';
import WargearChildGroups from './WargearChildGroups';
import WargearPriceChip from './WargearPriceChip';

interface WargearGroupOptionRowProps {
  group: WargearGroupView;
  option: WargearOptionView;
  ownerLabel: string;
  radioName: string;
  unavailableId: string;
  baseId: string;
  childGroups?: WargearGroupView[];
  onChange: (optionId: string, action: WargearAction) => void;
  renderOptionDetail?: (option: WargearOptionView) => ReactNode;
}

const reasonCls = 'text-[11px] leading-snug text-of-subtle dark:text-of-subtle-dark';

/** One option row (radio/checkbox or counter) of a `WargearGroupBlock`, plus any nested child groups. */
export default function WargearGroupOptionRow({
  group,
  option,
  ownerLabel,
  radioName,
  unavailableId,
  baseId,
  childGroups,
  onChange,
  renderOptionDetail,
}: WargearGroupOptionRowProps) {
  const { kind, unavailable } = group;
  const optionCount = group.options.length;
  const selectDisabled = option.count === 0 && !option.canAdd;
  const selectReason = selectDisabled ? getGroupOptionReason(group, option, 'select') : undefined;
  const addReason = !option.canAdd ? getGroupOptionReason(group, option, 'add') : undefined;
  const removeReason =
    option.count > 0 && !option.canRemove
      ? getGroupOptionReason(group, option, 'remove')
      : undefined;
  const selectReasonId = `${baseId}-${option.id}-sel-reason`;
  const addReasonId = `${baseId}-${option.id}-add-reason`;
  const removeReasonId = `${baseId}-${option.id}-rem-reason`;
  const bothDifferent =
    addReason !== undefined && removeReason !== undefined && addReason !== removeReason;
  const describe = (fallbackId: string): string => (unavailable ? unavailableId : fallbackId);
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
            title={selectReason}
            aria-describedby={selectDisabled ? describe(selectReasonId) : undefined}
            onClick={() => {
              if (option.count > 0 && option.canRemove) onChange(option.id, 'remove');
            }}
            onChange={() => {
              if (option.count === 0) onChange(option.id, 'select');
            }}
            className={`${renderOptionDetail ? 'mt-0.5 ' : ''}h-4 w-4 shrink-0 accent-of-primary dark:accent-of-primary-dark`}
          />
          <div className="min-w-0 flex-1">
            <span className="break-words text-sm">
              {option.name}
              {option.points !== undefined && <WargearPriceChip points={option.points} />}
            </span>
            {selectReason !== undefined && !unavailable && (
              <p id={selectReasonId} className={reasonCls}>
                {selectReason}
              </p>
            )}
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
            {removeReason !== undefined && !unavailable && (
              <p id={removeReasonId} className={reasonCls}>
                {bothDifferent ? `−: ${removeReason}` : removeReason}
              </p>
            )}
            {addReason !== undefined && !unavailable && addReason !== removeReason && (
              <p id={addReasonId} className={reasonCls}>
                {bothDifferent ? `+: ${addReason}` : addReason}
              </p>
            )}
            {renderOptionDetail?.(option)}
          </div>
          <div className="flex shrink-0 items-center space-x-3">
            <StepperButton
              variant="secondary"
              aria-label={`Remove ${option.name} from ${ownerLabel}`}
              title={removeReason}
              aria-describedby={removeReason !== undefined ? describe(removeReasonId) : undefined}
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
              title={addReason}
              aria-describedby={
                addReason !== undefined
                  ? describe(addReason === removeReason ? removeReasonId : addReasonId)
                  : undefined
              }
              onClick={() => onChange(option.id, 'add')}
              disabled={!option.canAdd}
            >
              +
            </StepperButton>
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
