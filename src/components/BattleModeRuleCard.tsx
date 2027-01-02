import type { BattleModeRule, RuleSource } from '../utils/battleModeRules';
import SurfaceCard from './SurfaceCard';

const SOURCE_ACCENT: Record<RuleSource, string> = {
  Ability: 'bg-blue-500',
  'Unit Detachment Bonus': 'bg-purple-500',
  'Weapon Detachment Bonus': 'bg-emerald-500',
  'Detachment Rule': 'bg-amber-500',
  Enhancement: 'bg-rose-500',
};

const SOURCE_BADGE: Record<RuleSource, string> = {
  Ability: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200',
  'Unit Detachment Bonus':
    'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200',
  'Weapon Detachment Bonus':
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
  'Detachment Rule': 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  Enhancement: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200',
};

const BADGE_CLASS =
  'rounded border border-of-border-strong bg-of-surface px-1.5 py-0.5 text-[10px] font-semibold text-of-muted dark:border-of-border-strong-dark dark:bg-of-surface-dark dark:text-of-muted-dark';

const HIGHLIGHT_BADGE_CLASS =
  'rounded border border-of-primary/40 bg-of-nav-active-bg px-1.5 py-0.5 text-[10px] font-semibold text-of-nav-active-ink dark:border-of-primary-dark/40 dark:bg-of-nav-active-bg-dark dark:text-of-nav-active-ink-dark';

const badgeClassName = (badge: string): string =>
  badge === 'Upgrade' || badge.startsWith('Enhancement:') ? HIGHLIGHT_BADGE_CLASS : BADGE_CLASS;

/** One unit's rule: its name, the unit, where it comes from and its text. */
export default function BattleModeRuleCard({ rule }: { rule: BattleModeRule }) {
  const showDetachment = rule.detachmentName !== undefined && rule.detachmentName !== rule.unitName;

  return (
    <SurfaceCard padding="sm" className="relative overflow-hidden">
      <div className={`absolute bottom-0 left-0 top-0 w-1 ${SOURCE_ACCENT[rule.source]}`} />
      <div className="ml-2">
        <div className="mb-1 flex items-start justify-between gap-2">
          <h3 className="min-w-0 break-words text-sm font-bold text-of-ink dark:text-of-ink-dark">
            {rule.ruleName}
          </h3>
          <span className="shrink-0 rounded border border-of-border bg-of-inset px-1.5 py-0.5 text-[10px] font-bold uppercase text-of-muted dark:border-of-border-dark dark:bg-of-inset-dark dark:text-of-muted-dark">
            {rule.unitName}
          </span>
        </div>

        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs font-medium">
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${SOURCE_BADGE[rule.source]}`}
          >
            {rule.source}
          </span>
          {showDetachment && (
            <span className="rounded border border-of-border bg-of-inset px-1.5 py-0.5 text-[10px] font-semibold text-of-muted dark:border-of-border-dark dark:bg-of-inset-dark dark:text-of-muted-dark">
              {rule.detachmentName}
            </span>
          )}
          {rule.weaponName && (
            <span className="rounded border border-of-danger-border bg-of-danger-bg px-1.5 py-0.5 text-[10px] font-semibold text-of-danger-ink dark:border-of-danger-border-dark dark:bg-of-danger-bg-dark dark:text-of-danger-ink-dark">
              Weapon: {rule.weaponName}
            </span>
          )}
          {rule.badges?.map((badge) => (
            <span key={badge} className={badgeClassName(badge)}>
              {badge}
            </span>
          ))}
        </div>

        {rule.description !== undefined && (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-of-muted dark:text-of-muted-dark">
            {rule.description}
          </p>
        )}
      </div>
    </SurfaceCard>
  );
}
