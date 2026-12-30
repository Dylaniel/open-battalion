/**
 * How the invulnerable save is shown: the value with print's star, the lines that say when it holds,
 * the picker's lines for models that differ or have no statline there, Battle Mode's cards, and the
 * datasheet ability line the number replaces. Pure: no I/O, no React.
 *
 * The data holds the number on each statline and no wording (`UnitStats`), so every line here is
 * built from the fields. 11th data's `invulnerableSaveCondition` is printed as it is, with no star.
 * A unit without a save gets nothing from any function here.
 */
import type { Unit, UnitStats } from '../types/army';
import { abilityParts } from './abilityDisplay';
import { formatCharacteristic } from './characteristics';
import { getModelTypes } from './modelTypes';
import { getTypeLabels } from './typeLabels';

/** A datasheet's save ability. BSData also spells it "Invunerable". */
const SAVE_ABILITY = /^invul?nerable save\b/i;

const NONE = '—';

/** A save limited to one kind of attack, in words. */
export const againstPhrase = (against: 'ranged' | 'melee'): string =>
  `against ${against} attacks only`;

/** A rule name for a save, with what is said about it in brackets (Battle Mode). */
export const saveRuleName = (roll: string, note: string): string =>
  `Invulnerable Save ${roll}${note.length > 0 ? ` (${note})` : ''}`;

/** When a save holds or is better, one phrase for each thing the fields say. */
const restrictions = (stats: UnitStats): string[] => {
  const out: string[] = [];
  if (stats.invulnerableSaveAgainst !== undefined) {
    out.push(againstPhrase(stats.invulnerableSaveAgainst));
  }
  if (stats.invulnerableSaveBetter !== undefined) {
    out.push(
      `${stats.invulnerableSaveBetter} against ${stats.invulnerableSaveBetterAgainst} attacks`
    );
  }
  if (stats.invulnerableSaveSee !== undefined) out.push(`see ${stats.invulnerableSaveSee}`);
  return out;
};

const rollOf = (stats: UnitStats): string => formatCharacteristic(stats.invulnerableSave, 'roll');

/** The INV cell: the roll, with `*` where a line under the statline says more. */
export const formatInvulnerableSave = (stats: UnitStats): string => {
  const roll = rollOf(stats);
  return roll !== NONE && restrictions(stats).length > 0 ? `${roll}*` : roll;
};

/** The lines under a statline, one for each condition. */
export const invulnerableSaveLines = (stats: UnitStats): string[] => {
  if (rollOf(stats) === NONE) return [];
  const condition = stats.invulnerableSaveCondition;
  return [...(condition ? [condition] : []), ...restrictions(stats)].map((line) => `INV: ${line}`);
};

interface Statline {
  label: string;
  stats: UnitStats;
}

const typeStatlines = (unit: Unit): Statline[] => {
  const labels = getTypeLabels(unit);
  return getModelTypes(unit).map((type) => ({
    label: labels[type.id] ?? type.name,
    // A type's members share their profile: the first stands for the type.
    stats: type.members[0].stats,
  }));
};

interface SharedSave {
  stats: UnitStats;
  labels: string[];
}

/** The statlines that have a save, those with the same save as one, and whether any line differs. */
const bySave = (lines: Statline[]): { saves: SharedSave[]; differ: boolean } => {
  const found = new Map<string, SharedSave>();
  const all = new Set<string>();
  lines.forEach(({ label, stats }) => {
    const key = [rollOf(stats), ...restrictions(stats)].join('|');
    all.add(key);
    if (rollOf(stats) === NONE) return;
    const save = found.get(key);
    if (save === undefined) found.set(key, { stats, labels: [label] });
    else save.labels.push(label);
  });
  return { saves: Array.from(found.values()), differ: all.size > 1 };
};

/** The model types' statlines; a unit without model groups shows its own. */
const modelStatlines = (unit: Unit): Statline[] => {
  const types = typeStatlines(unit);
  return types.length > 0 ? types : [{ label: unit.name, stats: unit.stats }];
};

const extraStatlines = (unit: Unit): Statline[] =>
  (unit.extraProfiles ?? []).map(({ name, stats }) => ({ label: name, stats }));

const pickerLine = ({ stats, labels }: SharedSave): string => {
  const said = restrictions(stats);
  const note = said.length > 0 ? ` (${said.join(', ')})` : '';
  return `INV ${formatInvulnerableSave(stats)}: ${labels.join(', ')}${note}`;
};

/**
 * The picker draws one statline and no extra one. Where the model types' saves differ, one line for
 * each save names the types that have it; where only an extra statline has a save, it is named.
 */
export const pickerSaveLines = (unit: Unit): string[] => {
  const { saves, differ } = bySave(modelStatlines(unit));
  if (saves.length === 0) return bySave(extraStatlines(unit)).saves.map(pickerLine);
  return differ ? saves.map(pickerLine) : [];
};

/**
 * One rule name for each save of a unit, its extra statlines included, for a view with no statline
 * (Battle Mode). In brackets: when it holds, and whose it is where not every statline has it.
 */
export const invulnerableSaveRuleNames = (unit: Unit): string[] => {
  const { saves, differ } = bySave([...modelStatlines(unit), ...extraStatlines(unit)]);
  return saves.map(({ stats, labels }) => {
    const notes = [restrictions(stats).join(', '), differ ? labels.join(', ') : ''].filter(Boolean);
    return saveRuleName(rollOf(stats), notes.join('; '));
  });
};

/**
 * The abilities without the datasheet's save lines, where a statline shows the number. A save an
 * item gives stays listed under the item's name.
 */
export const withoutSaveAbilities = (
  abilities: Unit['abilities'],
  unit: Partial<Pick<Unit, 'stats' | 'modelGroups' | 'extraProfiles'>>
): Unit['abilities'] => {
  // The statlines the unit screen draws.
  const groups = Object.values(unit.modelGroups ?? {}).map((group) => group.stats);
  const drawn = groups.length > 0 ? groups : unit.stats === undefined ? [] : [unit.stats];
  const lines = [...drawn, ...(unit.extraProfiles ?? []).map((profile) => profile.stats)];
  if (lines.every((stats) => rollOf(stats) === NONE)) return abilities;
  return abilities.filter((ability) => !SAVE_ABILITY.test(abilityParts(ability).name));
};
