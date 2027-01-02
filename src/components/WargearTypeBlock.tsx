import React, { useEffect, useId, useRef } from 'react';
import type { FocusEvent } from 'react';
import { isUnavailableType } from '../utils/typeReasons';
import type { HeaderReasons } from '../utils/typeReasons';
import type { TypeView } from '../utils/typeWargear';
import type { WargearAction } from '../utils/wargearSelection';
import WargearEffectNote from './WargearEffectNote';
import WargearGroupBlock from './WargearGroupBlock';
import WargearItemRow, { isItemShown } from './WargearItemRow';
import WargearTypeHeader from './WargearTypeHeader';

interface WargearTypeBlockProps {
  view: TypeView;
  /** The name shown (the type's name; "(2)" is added to a second type of the same name). */
  label: string;
  /** Why the header buttons are disabled, when they are (`getHeaderReasons`). */
  reasons?: HeaderReasons;
  onItemChange: (typeId: string, itemKey: string, action: 'add' | 'remove') => void;
  onCountChange: (typeId: string, delta: number) => void;
  onGroupChange: (typeId: string, optionId: string, action: WargearAction) => void;
}

/**
 * One model type of a unit (task 8.04): a header with the type's name and model counter, then
 * "Default Wargear" and every item once with the number of models that carry it. A one-model type
 * has no counter and keeps its choice groups as checkboxes (`WargearGroupBlock`). A `fixed` type
 * shows a bare number, and the counter only while it holds more than that number
 * (`view.showsCounter`). Everything it shows or allows comes from the type view
 * (`getUnitTypeView`).
 *
 * When `showsCounter` flips from `true` to `false` while keyboard focus was inside the counter,
 * focus moves to the block section (`tabIndex={-1}`) so it is not lost to `document.body`.
 */
export default function WargearTypeBlock({
  view,
  label,
  reasons,
  onItemChange,
  onCountChange,
  onGroupChange,
}: WargearTypeBlockProps) {
  const baseId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const focusInCounter = useRef(false);
  const prevShowsCounter = useRef(view.showsCounter);

  useEffect(() => {
    const focusLost =
      focusInCounter.current ||
      (typeof document !== 'undefined' &&
        (document.activeElement === null || document.activeElement === document.body));
    if (prevShowsCounter.current && !view.showsCounter && focusLost) {
      focusInCounter.current = false;
      sectionRef.current?.focus();
    }
    prevShowsCounter.current = view.showsCounter;
  }, [view.showsCounter]);

  const handleCounterFocus = () => {
    focusInCounter.current = true;
  };
  const handleCounterBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget !== null && !e.currentTarget.contains(e.relatedTarget as Node)) {
      focusInCounter.current = false;
    }
  };

  const increaseId = `${baseId}-inc`;
  const decreaseId = `${baseId}-dec`;
  const items = view.items.filter((item) => isItemShown(item.itemClass));
  const groups = view.groups ?? [];
  const topGroups = groups.filter((group) => group.parentOptionId === undefined);
  const childGroups = groups.filter((group) => group.parentOptionId !== undefined);
  // An optional single that is off, or a variant with no models, has nothing to show beneath it.
  const hasBody = view.models > 0 || view.items.some((item) => item.count > 0);
  const increaseNote = view.canIncrease && view.increaseEffects.length > 0;
  const decreaseNote = view.canDecrease && view.decreaseEffects.length > 0;
  // A counter header has both buttons; an optional single's checkbox has one action at a time (on when
  // it is off, off when it is on), so only that direction's reason exists.
  const wantsIncrease = view.showsCounter || (view.kind === 'optionalOne' && view.models === 0);
  const wantsDecrease = view.showsCounter || (view.kind === 'optionalOne' && view.models > 0);
  const increaseReason = wantsIncrease && !view.canIncrease ? reasons?.increase : undefined;
  const decreaseReason = wantsDecrease && !view.canDecrease ? reasons?.decrease : undefined;
  const increaseReasonId = `${baseId}-inc-reason`;
  const decreaseReasonId = `${baseId}-dec-reason`;
  const withSign = view.kind !== 'optionalOne';

  // A type no click can bring a model of: name only, dimmed, no dead counter.
  // A missing required type at the unit ceiling stays shown so the user sees why "+" is disabled.
  if (isUnavailableType(view) && reasons?.increase !== 'Remove another model first') {
    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        aria-label={label}
        className="space-y-1 opacity-60 focus:outline-none"
      >
        <h3 className="text-sm font-bold text-of-ink dark:text-of-ink-dark">{label}</h3>
        <p className="text-xs text-of-subtle dark:text-of-subtle-dark">
          Not available with the current choices.
        </p>
      </section>
    );
  }

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={label}
      className="space-y-2 focus:outline-none"
    >
      <WargearTypeHeader
        view={view}
        label={label}
        increaseId={increaseId}
        decreaseId={decreaseId}
        increaseNote={increaseNote}
        decreaseNote={decreaseNote}
        increaseReason={increaseReason}
        decreaseReason={decreaseReason}
        increaseReasonId={increaseReasonId}
        decreaseReasonId={decreaseReasonId}
        onCountChange={onCountChange}
        onCounterFocus={handleCounterFocus}
        onCounterBlur={handleCounterBlur}
      />
      {increaseNote && (
        <WargearEffectNote
          id={increaseId}
          sign="+"
          withSign={withSign}
          effects={view.increaseEffects}
        />
      )}
      {decreaseNote && (
        <WargearEffectNote
          id={decreaseId}
          sign="-"
          withSign={withSign}
          effects={view.decreaseEffects}
        />
      )}
      {hasBody && (items.length > 0 || groups.length > 0) && (
        <div className="space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-of-subtle dark:text-of-subtle-dark">
            Default Wargear
          </div>
          {items.length > 0 && (
            <ul className="space-y-1">
              {items.map((item) => (
                <WargearItemRow
                  key={item.key}
                  item={item}
                  typeLabel={label}
                  onChange={(action) => onItemChange(view.id, item.key, action)}
                />
              ))}
            </ul>
          )}
          {topGroups.map((group) => (
            <WargearGroupBlock
              key={group.id}
              group={group}
              childGroups={childGroups}
              ownerLabel={label}
              onChange={(optionId, action) => onGroupChange(view.id, optionId, action)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
