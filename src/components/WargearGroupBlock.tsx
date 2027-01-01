import React, { useId } from 'react';
import type { WargearAction, WargearGroupView, WargearOptionView } from '../utils/wargearSelection';
import WargearGroupOptionRow from './WargearGroupOptionRow';

interface WargearGroupBlockProps {
  group: WargearGroupView;
  /** The model type the group belongs to, named in the buttons' accessible labels. */
  ownerLabel: string;
  onChange: (optionId: string, action: WargearAction) => void;
  /** Child choice groups nested inside bundle options (`parentOptionId` matches an option id). */
  childGroups?: WargearGroupView[];
  /** Omits the group's own name-and-count header when a parent card header already shows both. */
  hideHeader?: boolean;
  /** Optional extra detail rendered beneath each option's name (used on [Crucible] picks). */
  renderOptionDetail?: (option: WargearOptionView) => React.ReactNode;
}

/**
 * One choice group of a one-model type (tasks 6.9b, 8.04). A pick-one group on a single model is a list of
 * radio rows (a checkbox when it has one option): choosing one replaces the other. Any other group
 * is a counter per option. Everything it allows comes from the view (`getWargearView`).
 */
export default function WargearGroupBlock({
  group,
  ownerLabel,
  onChange,
  childGroups,
  hideHeader = false,
  renderOptionDetail,
}: WargearGroupBlockProps) {
  const over = group.limit !== null && group.total > group.limit;
  // One radio name per rendered choice group: group ids repeat across model groups (`weapon-option`
  // on two veteran rows), and a shared name makes the browser uncheck the other group's pick.
  const baseId = useId();
  const radioName = `${baseId}-${group.id}`;
  const unavailableId = `${baseId}-unavailable`;
  const shared = group.sharedLimit;
  const selectedOption =
    group.kind === 'select' ? group.options.find((o) => o.count > 0) : undefined;
  const showNoneOption =
    group.kind === 'select' &&
    group.options.length > 1 &&
    group.required === 0 &&
    (selectedOption === undefined || selectedOption.canRemove);
  const noneDisabled = group.unavailable;
  const sharedSuffix = shared !== undefined ? ` (${shared.count} of ${shared.max} shared)` : '';
  return (
    <div className={group.unavailable ? 'opacity-60' : undefined}>
      {!hideHeader && (
        <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
          <span className="font-medium text-of-ink dark:text-of-ink-dark">{group.name}</span>
          {group.kind === 'counter' && (
            <span
              className={`shrink-0 ${
                over
                  ? 'font-semibold text-of-warning-ink dark:text-of-warning-ink-dark'
                  : 'text-of-muted dark:text-of-muted-dark'
              }`}
            >
              {group.total}
              {group.limit !== null ? ` of ${group.limit}` : ''}
              {sharedSuffix}
            </span>
          )}
          {group.kind === 'select' && shared !== undefined && (
            <span className="shrink-0 text-of-muted dark:text-of-muted-dark">
              {shared.count} of {shared.max} shared
            </span>
          )}
        </div>
      )}
      {!hideHeader &&
        shared !== undefined &&
        shared.otherCount > 0 &&
        shared.otherGroups.length > 0 && (
          <p className="mb-1 text-[11px] leading-snug text-of-subtle dark:text-of-subtle-dark">
            {shared.otherCount} {shared.otherCount === 1 ? 'slot' : 'slots'} used by{' '}
            {shared.otherGroups.join(', ')}
          </p>
        )}
      {group.unavailable && (
        <p id={unavailableId} className="mb-1 text-xs text-of-subtle dark:text-of-subtle-dark">
          Not available with the current choices.
        </p>
      )}
      <ul className="space-y-1">
        {showNoneOption && (
          <li>
            <label
              className={`flex items-center gap-2 rounded-control border border-of-border bg-of-inset px-2.5 py-1.5 dark:border-of-border-dark dark:bg-of-inset-dark ${noneDisabled ? 'cursor-not-allowed text-of-disabled-ink dark:text-of-disabled-ink-dark' : 'cursor-pointer text-of-ink dark:text-of-ink-dark'}`}
            >
              <input
                type="radio"
                name={radioName}
                checked={selectedOption === undefined}
                disabled={noneDisabled}
                title={group.unavailable ? 'Not available with the current choices' : undefined}
                aria-describedby={group.unavailable ? unavailableId : undefined}
                onChange={() => {
                  if (selectedOption !== undefined && selectedOption.canRemove) {
                    onChange(selectedOption.id, 'remove');
                  }
                }}
                className="h-4 w-4 shrink-0 accent-of-primary dark:accent-of-primary-dark"
              />
              <span className="text-sm">None</span>
            </label>
          </li>
        )}
        {group.options.map((option) => (
          <WargearGroupOptionRow
            key={option.id}
            group={group}
            option={option}
            ownerLabel={ownerLabel}
            radioName={radioName}
            unavailableId={unavailableId}
            baseId={baseId}
            childGroups={childGroups}
            onChange={onChange}
            renderOptionDetail={renderOptionDetail}
          />
        ))}
      </ul>
    </div>
  );
}
