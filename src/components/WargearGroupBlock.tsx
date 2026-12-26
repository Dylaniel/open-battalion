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
  const disabledReason = group.unavailable
    ? 'Not available with the current choices'
    : 'At its limit';
  return (
    <div className={group.unavailable ? 'opacity-60' : undefined}>
      {!hideHeader && (
        <div className="mb-1 flex items-baseline justify-between text-xs">
          <span className="font-medium text-of-ink dark:text-of-ink-dark">{group.name}</span>
          {group.kind === 'counter' && (
            <span
              className={
                over
                  ? 'font-semibold text-of-warning-ink dark:text-of-warning-ink-dark'
                  : 'text-of-muted dark:text-of-muted-dark'
              }
            >
              {group.total}
              {group.limit !== null ? ` of ${group.limit}` : ''}
            </span>
          )}
        </div>
      )}
      {group.unavailable && (
        <p id={unavailableId} className="mb-1 text-xs text-of-subtle dark:text-of-subtle-dark">
          Not available with the current choices.
        </p>
      )}
      <ul className="space-y-1">
        {group.options.map((option) => (
          <WargearGroupOptionRow
            key={option.id}
            kind={group.kind}
            option={option}
            optionCount={group.options.length}
            ownerLabel={ownerLabel}
            radioName={radioName}
            unavailable={group.unavailable}
            unavailableId={unavailableId}
            disabledReason={disabledReason}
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
