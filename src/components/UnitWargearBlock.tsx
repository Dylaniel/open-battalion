import React from 'react';
import type { UnitGearGroupView } from '../utils/unitGear';
import type { WargearAction } from '../utils/wargearSelection';
import WargearGroupBlock from './WargearGroupBlock';

interface UnitWargearBlockProps {
  groups: UnitGearGroupView[];
  onChange: (optionId: string, action: WargearAction) => void;
}

/**
 * Unit-level gear and keyword choices (`unitWargearGroups`, task 21.22): keyword groups render
 * under their own heading (e.g. "Allegiance"), while equipment groups render under "Unit Wargear".
 */
export default function UnitWargearBlock({ groups, onChange }: UnitWargearBlockProps) {
  if (groups.length === 0) return null;
  const keywordGroups = groups.filter((g) => g.choiceKind === 'keyword');
  const gearGroups = groups.filter((g) => g.choiceKind !== 'keyword');

  return (
    <div className="space-y-4 border-t border-of-border pt-3 dark:border-of-border-dark">
      {keywordGroups.map((group) => (
        <section key={group.id} aria-label={group.name} className="space-y-2">
          <h3 className="text-sm font-bold text-of-ink dark:text-of-ink-dark">{group.name}</h3>
          <WargearGroupBlock
            group={group}
            ownerLabel={group.name}
            hideHeader={true}
            onChange={onChange}
          />
        </section>
      ))}
      {gearGroups.length > 0 && (
        <section aria-label="Unit Wargear" className="space-y-2">
          <h3 className="text-sm font-bold text-of-ink dark:text-of-ink-dark">Unit Wargear</h3>
          {gearGroups.map((group) => (
            <WargearGroupBlock
              key={group.id}
              group={group}
              ownerLabel="Unit Wargear"
              onChange={onChange}
            />
          ))}
        </section>
      )}
    </div>
  );
}
