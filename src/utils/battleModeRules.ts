/**
 * What Battle Mode lists for an army in a phase. Pure: no I/O, no React.
 *
 * A rule's phases are its own `phase` field when the data has one, else what its text says
 * (`readPhases`, deliberately narrow; a rule without text has none to read). A rule with neither
 * belongs to no phase and is listed in every one. A rule without text lists its name alone. "All" lists everything in one group, in the army's order.
 */
import type { Army, DetachmentBonus, GamePhase, Unit } from '../types/army';
import type { StratagemEntry } from '../types/reference';
import { abilityGroup, abilityParts } from './abilityDisplay';
import { getArmyUnits } from './armyDefinitions';
import { shownAbilities } from './chapterRule';
import { invulnerableSaveRuleNames } from './invulnerableSave';
import { drawItemEffects, itemSaveRuleNames } from './itemEffects';
import { getReferenceGuide } from './referenceData';
import { resolveUnit } from './resolveUnit';
import { isGamePhase, readPhases } from './rulePhases';

export type RuleSource = 'Ability' | 'Unit Detachment Bonus' | 'Weapon Detachment Bonus';

export interface BattleModeRule {
  /** Army-unit instance id, keeping duplicate copies of a datasheet separate when grouping. */
  unitId?: string;
  unitName: string;
  ruleName: string;
  /** Absent for a rule the data gives no text (the public prose-free data). */
  description?: string;
  /** Optional heading for selectable abilities printed as a "choose one" section. */
  group?: string;
  source: RuleSource;
  weaponName?: string;
  /** Empty when the rule is tied to no phase. */
  phases: GamePhase[];
}

export type GroupedBattleModeEntry =
  | { kind: 'single'; rule: BattleModeRule }
  | { kind: 'group'; unitId?: string; unitName: string; group: string; rules: BattleModeRule[] };

/**
 * Groups Battle Mode rules sharing the same unit instance and non-empty `group` heading at the
 * position of their first member. Prefers `unitId` when present, falling back to `unitName` for
 * legacy callers without `unitId`.
 */
export const groupBattleModeRules = (
  rules: readonly BattleModeRule[]
): GroupedBattleModeEntry[] => {
  const out: GroupedBattleModeEntry[] = [];
  const byKey = new Map<string, Extract<GroupedBattleModeEntry, { kind: 'group' }>>();
  for (const rule of rules) {
    const group = rule.group?.trim();
    if (group === undefined || group === '') {
      out.push({ kind: 'single', rule });
      continue;
    }
    const unitKey = rule.unitId !== undefined ? `id:${rule.unitId}` : `name:${rule.unitName}`;
    const key = `${unitKey}\0${group}`;
    const existing = byKey.get(key);
    if (existing !== undefined) {
      existing.rules.push(rule);
    } else {
      const bucket: Extract<GroupedBattleModeEntry, { kind: 'group' }> = {
        kind: 'group',
        ...(rule.unitId === undefined ? {} : { unitId: rule.unitId }),
        unitName: rule.unitName,
        group,
        rules: [rule],
      };
      byKey.set(key, bucket);
      out.push(bucket);
    }
  }
  return out;
};

export interface BattleModeRules {
  /** The rules for the chosen phase; every rule when the choice is "All". */
  forPhase: BattleModeRule[];
  /** The rules tied to no phase, which apply to whichever one is chosen; empty for "All". */
  noPhase: BattleModeRule[];
  /** The Core Stratagems usable then; only an 11th edition army has any. */
  stratagems: StratagemEntry[];
}

/** An explicit phase wins over the text. "Any" in the data is no phase. */
const resolvePhases = (explicit: readonly string[] | undefined, text?: string): GamePhase[] => {
  if (explicit === undefined || explicit.length === 0) {
    return text === undefined ? [] : readPhases(text).phases;
  }
  return explicit.includes('Any') ? [] : explicit.filter(isGamePhase);
};

const bonusRules = (
  bonuses: DetachmentBonus[] | undefined,
  keys: readonly string[],
  unitId: string,
  unitName: string,
  source: RuleSource,
  weaponName?: string
): BattleModeRule[] =>
  (bonuses ?? [])
    .filter((bonus) => bonus.validationKeys.some((key) => keys.includes(key)))
    .map((bonus) => {
      const { name, description } = abilityParts(bonus);
      return {
        unitId,
        unitName,
        ruleName: name,
        ...(description === undefined ? {} : { description }),
        source,
        ...(weaponName === undefined ? {} : { weaponName }),
        phases: resolvePhases(bonus.phase, description),
      };
    });

const unitRules = (stored: Unit, keys: readonly string[], army: Army): BattleModeRule[] => {
  // A stand-in for a datasheet that wasn't found has no rules to show.
  if (stored.missingDatasheet) return [];
  // A [Crucible] character's abilities and weapons are the ones its picks give it.
  const unit = resolveUnit(stored);
  // Battle Mode draws no statline: a 10th unit's save is listed here, in place of its datasheet
  // line, and so is a save only some of its models' items give.
  const items = drawItemEffects(unit, { heldOnly: true });
  const saves: BattleModeRule[] = (
    army.edition === '10th'
      ? [...invulnerableSaveRuleNames(items.unit), ...itemSaveRuleNames(items)]
      : []
  ).map((ruleName) => ({
    unitId: unit.id,
    unitName: unit.name,
    ruleName,
    source: 'Ability',
    phases: [],
  }));
  const abilities: BattleModeRule[] = shownAbilities(unit, army).map((ability) => {
    const { name, description } = abilityParts(ability);
    const group = abilityGroup(ability);
    return {
      unitId: unit.id,
      unitName: unit.name,
      ruleName: name,
      ...(description === undefined ? {} : { description }),
      ...(group === undefined ? {} : { group }),
      source: 'Ability',
      phases: resolvePhases(typeof ability === 'string' ? undefined : ability.phase, description),
    };
  });
  return [
    ...saves,
    ...abilities,
    ...bonusRules(unit.detachmentBonuses, keys, unit.id, unit.name, 'Unit Detachment Bonus'),
    ...(unit.weapons ?? []).flatMap((weapon) =>
      bonusRules(
        weapon.detachmentBonuses,
        keys,
        unit.id,
        unit.name,
        'Weapon Detachment Bonus',
        weapon.name
      )
    ),
  ];
};

const coreStratagems = (army: Army, phase: GamePhase | 'All'): StratagemEntry[] => {
  if (army.edition !== '11th') return [];
  const all = getReferenceGuide('11th').sections.flatMap((section) =>
    section.kind === 'stratagems' ? section.entries : []
  );
  if (phase === 'All') return all;
  return all.filter(({ phases }) => phases === 'Any' || phases.includes(phase));
};

export const getBattleModeRules = (
  army: Army,
  phase: GamePhase | 'All',
  detachment: string | readonly string[] = army.detachment
): BattleModeRules => {
  const keys = typeof detachment === 'string' ? [detachment] : detachment;
  const rules = getArmyUnits(army).flatMap((unit) => unitRules(unit, keys, army));
  const stratagems = coreStratagems(army, phase);
  if (phase === 'All') return { forPhase: rules, noPhase: [], stratagems };
  return {
    forPhase: rules.filter((rule) => rule.phases.includes(phase)),
    noPhase: rules.filter((rule) => rule.phases.length === 0),
    stratagems,
  };
};
