import type { BattleModeRule } from '../utils/battleModeRules';
import { groupBattleModeRules } from '../utils/battleModeRules';
import BattleModeRuleCard from './BattleModeRuleCard';

/** Renders Battle Mode rules, clustering selectable abilities under `<group> (choose one)`. */
export default function BattleModeRuleList({ rules }: { rules: BattleModeRule[] }) {
  const grouped = groupBattleModeRules(rules);

  return (
    <div className="space-y-3">
      {grouped.map((entry, idx) =>
        entry.kind === 'group' ? (
          <div
            key={`group-${entry.unitId ?? entry.unitName}-${entry.group}-${idx}`}
            className="space-y-2 rounded-control border border-of-border bg-of-inset/60 p-2.5 dark:border-of-border-dark dark:bg-of-inset-dark/60"
          >
            <p className="text-xs font-bold uppercase tracking-wide text-of-ink dark:text-of-ink-dark">
              {entry.group} (choose one)
            </p>
            <div className="space-y-2">
              {entry.rules.map((rule, rIdx) => (
                <BattleModeRuleCard key={rIdx} rule={rule} />
              ))}
            </div>
          </div>
        ) : (
          <BattleModeRuleCard key={`single-${idx}`} rule={entry.rule} />
        )
      )}
    </div>
  );
}
