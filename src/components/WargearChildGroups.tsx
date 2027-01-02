import type { WargearAction, WargearGroupView } from '../utils/wargearSelection';
import WargearGroupBlock from './WargearGroupBlock';

interface WargearChildGroupsProps {
  parentOptionId: string;
  childGroups: WargearGroupView[];
  ownerLabel: string;
  onChange: (optionId: string, action: WargearAction) => void;
}

/** Nested choice groups unlocked by selecting a parent bundle option (task 21.23). */
export default function WargearChildGroups({
  parentOptionId,
  childGroups,
  ownerLabel,
  onChange,
}: WargearChildGroupsProps) {
  const mine = childGroups.filter((group) => group.parentOptionId === parentOptionId);
  if (mine.length === 0) return null;
  return (
    <div className="ml-4 mt-1.5 space-y-2 border-l-2 border-of-border pl-2.5 dark:border-of-border-dark">
      {mine.map((group) => (
        <WargearGroupBlock
          key={group.id}
          group={group}
          childGroups={childGroups}
          ownerLabel={ownerLabel}
          onChange={onChange}
        />
      ))}
    </div>
  );
}
