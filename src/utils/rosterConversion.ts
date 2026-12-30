/**
 * A unit follows its army to the new faction or chapter (task 21.43). Datasheets of one name can
 * differ between rosters, so after an allowed change (`factionChange.ts`) every unit is rebuilt
 * from the new roster's datasheet. Model counts never change. A pick is kept by id, else by the
 * same item name in the same model group (many ids are renamed between rosters); one the new
 * version lacks, or a [Crucible] one it forbids, is removed and named in the notice. A unit that
 * can't keep its models or weapons, or a converted army that breaks an army limit, refuses the
 * whole edit. Nothing here is stored: the unit just takes the new roster, so it is saved without
 * one. An army whose roster stays the same is left as it is, mixed saves included.
 */
import type { Army, ModelGroup, Unit, WargearChoiceGroup, WargearOption } from '../types/army';
import { getEdition } from '../editions/registry';
import { moveUnitsToRoleSections } from './armyCategories';
import type { SectionMove } from './armyCategories';
import { CATEGORIES, getArmyUnits } from './armyDefinitions';
import type { UnitCategory } from './armyDefinitions';
import { applyArmyEdit } from './armyForm';
import { getArmyChangeError, getArmyTotalPoints, getCeilingGrowthError } from './armyLimits';
import { isBarredFromWarlord, reassignForcedWarlord } from './armyRules';
import { datasheetKey, getChangedRoster } from './factionChange';
import type { FactionChangeGate } from './factionChange';
import { formatRosterName } from './rosterLoader';
import type { RosterRef } from './rosterLoader';
import { buildRosterIndex, hydrateUnit, toStoredUnit } from './storedArmyHydration';
import type { FactionSelection } from './subFactions';
import { collectFindings, optionLabel, totalModelsOf } from './typeFindings';
import { getTypeWarnings } from './typeWarnings';
import { joinNames } from './unitCopyLimits';
import {
  calculateUnitPoints,
  getModelGroupBounds,
  getSafeUnitPoints,
  getUnitModelCeiling,
  normalizeModelGroupComposition,
} from './unitUtils';
import { dropImpossiblePicks } from './wargearSelection';
import type { WargearCounts } from './wargearSelection';

type Counts = Record<string, number>;

// ---------------------------------------------------------------------------
// Matching the old datasheet's model groups and items to the new one's
// ---------------------------------------------------------------------------

const plain = (text: string): string => text.replace(/[‘’]/g, "'").trim().toLowerCase();

/** What two options for the same item have in common, however each roster words the list. */
const itemKey = (option: WargearOption): string =>
  plain(optionLabel(option))
    .replace(/\btwo\b/g, '2')
    .replace(/-/g, ' ')
    .split(/\s*(?:,|\+|\band\b)\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .sort()
    .join('+');

const equipmentKey = (group: ModelGroup): string =>
  [...(group.equippedWargear ?? [])].sort().join('|');

const GROUP_TESTS: ReadonlyArray<(a: ModelGroup, b: ModelGroup) => boolean> = [
  (a, b) => a.id === b.id,
  (a, b) => plain(a.name) === plain(b.name),
  (a, b) => equipmentKey(a) === equipmentKey(b),
];

/** Old model group id to new: by id, else name, else equipment, each only with one candidate. */
const mapModelGroups = (from: ModelGroup[], to: ModelGroup[]): Map<string, string> => {
  const map = new Map<string, string>();
  const used = new Set<string>();
  for (const test of GROUP_TESTS) {
    for (const old of from) {
      if (map.has(old.id)) continue;
      const found = to.filter((group) => !used.has(group.id) && test(old, group));
      if (found.length !== 1) continue;
      map.set(old.id, found[0].id);
      used.add(found[0].id);
    }
  }
  return map;
};

/** The options and choice groups of one model group, or of the unit itself. */
interface Choices {
  options: readonly WargearOption[];
  groups: readonly WargearChoiceGroup[];
}

const NO_CHOICES: Choices = { options: [], groups: [] };

const modelChoices = (group: ModelGroup | undefined): Choices =>
  group === undefined
    ? NO_CHOICES
    : { options: group.availableOptions ?? [], groups: group.wargearGroups ?? [] };

const unitChoices = (unit: Unit): Choices => ({
  options: unit.unitWargearOptions ?? [],
  groups: unit.unitWargearGroups ?? [],
});

const replacedBy = (choices: Choices, option: WargearOption): string =>
  (choices.groups.find((group) => group.id === option.groupId)?.replaces ?? []).join('|');

/**
 * `picks` of the old choices as picks of the new ones. An option keeps its id when the new
 * version has it; else the one for the same item, preferring the slot that replaces the same
 * weapon, then an empty slot, then data order. What has no counterpart is added to `removed`.
 */
const carryPicks = (picks: Counts, from: Choices, to: Choices, removed: Set<string>): Counts => {
  const carried: Counts = {};
  const place = (id: string, count: number): void => {
    carried[id] = (carried[id] ?? 0) + count;
  };
  const renamed: [string, number][] = [];
  for (const [id, count] of Object.entries(picks)) {
    if (to.options.some((option) => option.id === id)) place(id, count);
    else renamed.push([id, count]);
  }
  for (const [id, count] of renamed) {
    const old = from.options.find((option) => option.id === id);
    let found =
      old === undefined ? [] : to.options.filter((option) => itemKey(option) === itemKey(old));
    if (old !== undefined && found.length > 1) {
      const same = found.filter((option) => replacedBy(to, option) === replacedBy(from, old));
      if (same.length > 0) found = same;
      const filled = new Set(
        to.options.filter((option) => (carried[option.id] ?? 0) > 0).map((option) => option.groupId)
      );
      const empty = found.filter((option) => !filled.has(option.groupId));
      if (empty.length > 0) found = empty;
    }
    if (found.length > 0) place(found[0].id, count);
    else if (count > 0) removed.add(old === undefined ? id : optionLabel(old));
  }
  return carried;
};

// ---------------------------------------------------------------------------
// One unit
// ---------------------------------------------------------------------------

const compositionOf = (unit: Unit): Counts =>
  normalizeModelGroupComposition(unit, unit.composition);

/**
 * The old model counts on the new datasheet's groups: mapped groups keep theirs, and any
 * difference from the old total is added or taken in data order within each group's limits.
 */
const carryComposition = (unit: Unit, sheet: Unit, map: Map<string, string>): Counts => {
  const before = compositionOf(unit);
  const groups = Object.values(sheet.modelGroups ?? {});
  const counts: Counts = {};
  for (const group of groups) counts[group.id] = group.minQuantity;
  for (const old of Object.values(unit.modelGroups ?? {})) {
    const group = groups.find((g) => g.id === map.get(old.id));
    if (group === undefined) continue;
    const count = before[old.id] ?? 0;
    // A count already under the old minimum stays; only a minimum the new version adds raises it.
    counts[group.id] =
      count >= group.minQuantity || count < old.minQuantity ? count : group.minQuantity;
  }
  let missing =
    totalModelsOf(unit, before) - groups.reduce((sum, group) => sum + counts[group.id], 0);
  for (const group of groups) {
    if (missing === 0) break;
    const bounds = getModelGroupBounds(sheet, group, counts);
    const change =
      missing > 0
        ? Math.max(0, Math.min(missing, bounds.max - counts[group.id]))
        : -Math.max(0, Math.min(-missing, counts[group.id] - bounds.min));
    counts[group.id] += change;
    missing -= change;
  }
  return counts;
};

const modelsOver = (unit: Unit, total: number): number => {
  const ceiling = getUnitModelCeiling(unit);
  return ceiling === undefined ? 0 : Math.max(0, total - ceiling);
};

/** The warnings about something over or under a limit: every finding but a missing choice. */
const breachLines = (unit: Unit): string[] =>
  getTypeWarnings(unit, compositionOf(unit), unit.wargear).filter(
    (line) => !/^(Vector\s+\d+:\s*)?Choose\b/i.test(line)
  );

/** Why `next` can't stand in for `unit`, or null. A breach the old unit had is not a reason. */
const findProblem = (unit: Unit, next: Unit, target: RosterRef): string | null => {
  const version = `The ${formatRosterName(target)} version of ${next.name}`;
  const before = totalModelsOf(unit, compositionOf(unit));
  const after = totalModelsOf(next, compositionOf(next));
  if (after > before) {
    return `${version} needs more models. Make the unit bigger or delete it first.`;
  }
  if (after < before || modelsOver(next, after) > modelsOver(unit, before)) {
    return `${version} can't take as many models. Make the unit smaller or delete it first.`;
  }
  const had = breachLines(unit);
  const added = breachLines(next).find((line) => !had.includes(line));
  return added === undefined
    ? null
    : `${version} doesn't allow this: ${added.replace(/\.$/, '')}. Change the unit or delete it first.`;
};

export interface CarriedUnit {
  unit: Unit;
  /** The names of the picks and unit options the new version doesn't have or allow. */
  removed: string[];
  /** Why the whole edit must be refused, or null. */
  problem: string | null;
}

/** `unit` (with its old datasheet on it) rebuilt on `sheet`, the new roster's datasheet. */
export const carryUnit = (
  unit: Unit,
  sheet: Unit,
  target: RosterRef,
  category: UnitCategory
): CarriedUnit => {
  const stored = toStoredUnit(unit);
  const removed = new Set<string>();
  const oldGroups = Object.values(unit.modelGroups ?? {});
  const newGroups = Object.values(sheet.modelGroups ?? {});
  const map = mapModelGroups(oldGroups, newGroups);
  if (oldGroups.length > 0 && newGroups.length > 0) {
    stored.composition = carryComposition(unit, sheet, map);
  }

  const wargear: WargearCounts = {};
  for (const [groupId, picks] of Object.entries(stored.wargear ?? {})) {
    const to = map.get(groupId);
    const carried = carryPicks(
      picks,
      modelChoices(oldGroups.find((group) => group.id === groupId)),
      modelChoices(newGroups.find((group) => group.id === to)),
      removed
    );
    if (to !== undefined && Object.keys(carried).length > 0) wargear[to] = carried;
  }
  const unitWargear = carryPicks(
    stored.unitWargear ?? {},
    unitChoices(unit),
    unitChoices(sheet),
    removed
  );
  delete stored.wargear;
  delete stored.unitWargear;
  if (Object.keys(wargear).length > 0) stored.wargear = wargear;
  if (Object.keys(unitWargear).length > 0) stored.unitWargear = unitWargear;

  let next = hydrateUnit(
    { ...stored, datasheetId: sheet.id, roster: target.roster },
    buildRosterIndex([sheet]),
    category
  ).unit;

  for (const id of stored.selectedOptions ?? []) {
    if (next.selectedOptions?.includes(id)) continue;
    removed.add(unit.options?.find((option) => option.id === id)?.name ?? id);
  }

  if (next.crucible === true) {
    const result = dropImpossiblePicks(next, compositionOf(next), next.wargear, next.wargear);
    if (result.removed.length > 0) {
      next = { ...next, wargear: result.picks };
      next.totalPoints = calculateUnitPoints(next, next.selectedOptions);
      result.removed.forEach((name) => removed.add(name));
    }
  }

  return { unit: next, removed: Array.from(removed), problem: findProblem(unit, next, target) };
};

// ---------------------------------------------------------------------------
// The army
// ---------------------------------------------------------------------------

export interface RosterChange {
  /** The army to save; the one passed in when the change is refused. */
  army: Army;
  /** Why the whole edit is refused, or null. */
  error: string | null;
  /** What changed on the units besides what was asked, one line each, or null. */
  notice: string | null;
}

const missingChoices = (unit: Unit): number =>
  collectFindings(unit, compositionOf(unit), unit.wargear).reduce(
    (sum, f) => (f.kind === 'choose' || f.kind === 'unitGearChoose' ? sum + f.missing : sum),
    0
  );

interface NoticeLine {
  unit: string;
  text: string;
  /** It ends in a price, so several units of it say "each". */
  priced?: boolean;
}

/** Identical lines counted once, as `describeSectionMoves` does. */
const countLines = (lines: readonly NoticeLine[]): string[] => {
  const counted = new Map<string, { line: NoticeLine; count: number }>();
  for (const line of lines) {
    const key = JSON.stringify([line.unit, line.text]);
    const entry = counted.get(key) ?? { line, count: 0 };
    entry.count += 1;
    counted.set(key, entry);
  }
  return Array.from(counted.values(), ({ line, count }) =>
    count === 1
      ? `${line.unit}: ${line.text}.`
      : `${line.unit} ×${count}: ${line.text}${line.priced ? ' each' : ''}.`
  );
};

const describeChange = (
  target: RosterRef,
  changed: ReadonlyMap<Unit, CarriedUnit>,
  moves: readonly SectionMove[],
  unmarked: readonly Unit[],
  warlordNotice: string | null
): string | null => {
  const lines: NoticeLine[] = [];
  const choices: NoticeLine[] = [];
  let anyRemoved = false;
  changed.forEach(({ unit, removed }, old) => {
    const before = getSafeUnitPoints(old);
    const after = getSafeUnitPoints(unit);
    const parts: string[] = [];
    if (removed.length > 0) parts.push(`removed ${joinNames(removed)}`);
    if (before !== after) parts.push(`${before} → ${after} points`);
    anyRemoved ||= removed.length > 0;
    if (parts.length > 0) {
      lines.push({ unit: unit.name, text: parts.join(', '), priced: before !== after });
    }
    if (missingChoices(unit) > missingChoices(old)) {
      choices.push({ unit: unit.name, text: 'needs a new choice on its page' });
    }
  });
  for (const move of moves) {
    const warlord = move.lostWarlord ? ', no longer the Warlord' : '';
    lines.push({ unit: move.unitName, text: `moved to ${move.section}${warlord}` });
  }
  for (const unit of unmarked) {
    lines.push({ unit: unit.name, text: "can't be your Warlord here, so the mark is off" });
  }
  const all = [...countLines([...lines, ...choices])];
  if (warlordNotice !== null) all.push(warlordNotice);
  if (all.length === 0) return null;
  return [
    `Now using the ${formatRosterName(target)} versions.`,
    ...all,
    ...(anyRemoved ? ["Changing back won't restore removed picks."] : []),
  ].join('\n');
};

/**
 * `edited` (`applyArmyEdit` of `prev`) with every unit on its new roster's version, or why the
 * edit is refused. `rosterUnits` is the whole new roster (`loadRoster`). Stubs, and a unit the
 * roster has no datasheet for (the faction change is refused before that), stay as they are.
 */
export const changeArmyRoster = (
  prev: Army,
  edited: Army,
  rosterUnits: readonly Unit[]
): RosterChange => {
  const target = getChangedRoster(prev, edited);
  if (target === null) return { army: edited, error: null, notice: null };
  const refuse = (error: string): RosterChange => ({ army: prev, error, notice: null });

  const byId = new Map(rosterUnits.map((sheet) => [sheet.id, sheet]));
  const sheetOf = (unit: Unit): Unit | undefined => {
    const found = byId.get(unit.datasheetId ?? '');
    if (found !== undefined) return found;
    const named = rosterUnits.filter((s) => datasheetKey(s.name) === datasheetKey(unit.name));
    return named.length === 1 ? named[0] : undefined;
  };

  // Keyed by the old unit, in army order.
  const changed = new Map<Unit, CarriedUnit>();
  let army: Army = { ...edited };
  for (const category of CATEGORIES) {
    army[category] = (edited[category] ?? []).map((unit) => {
      const sheet = unit.missingDatasheet === true ? undefined : sheetOf(unit);
      if (sheet === undefined) return unit;
      const carried = carryUnit(unit, sheet, target, category);
      changed.set(unit, carried);
      return carried.unit;
    });
  }
  const problem = Array.from(changed.values()).find((carried) => carried.problem !== null);
  if (problem?.problem) return refuse(problem.problem);

  // A role decides the section, and with it the copy limit and who can be Warlord.
  const moved = moveUnitsToRoleSections(army);
  army = moved.army;

  const rules = getEdition(army.edition).armyRules;
  let unmarked: Unit[] = [];
  let warlordNotice: string | null = null;
  if (rules !== null) {
    const before = new Map(getArmyUnits(prev).map((unit) => [unit.id, unit]));
    unmarked = army.characters.filter(
      (unit) =>
        unit.isWarlord === true &&
        isBarredFromWarlord(army, unit, rules) &&
        !isBarredFromWarlord(prev, before.get(unit.id) ?? unit, rules)
    );
    if (unmarked.length > 0) {
      const characters = army.characters.map((unit) => {
        if (!unmarked.includes(unit)) return unit;
        const next: Unit = { ...unit };
        delete next.isWarlord;
        return next;
      });
      const assigned = reassignForcedWarlord({ ...army, characters }, rules);
      army = assigned.army;
      warlordNotice = assigned.notice;
    }
  }

  // Judged against the new points limit: lowering it only warns, here as on any edit.
  const baseline: Army = { ...prev, points: army.points };
  const limit = getArmyChangeError(baseline, army);
  if (limit !== null) {
    const ceiling = getCeilingGrowthError(getArmyTotalPoints(prev), getArmyTotalPoints(army));
    const tail = limit === ceiling ? '' : ' Nothing was saved.';
    return refuse(`With the ${formatRosterName(target)} versions: ${limit}${tail}`);
  }

  return {
    army,
    error: null,
    notice: describeChange(target, changed, moved.moves, unmarked, warlordNotice),
  };
};

/**
 * The Edit Army form's `data` on `prev`. `rosterUnits` is the loaded new roster when the faction
 * or chapter changed, else null and no unit is touched.
 */
export const applyRosterEdit = (
  prev: Army,
  data: Partial<Army>,
  rosterUnits: readonly Unit[] | null
): RosterChange => {
  const edited = applyArmyEdit(prev, data);
  return rosterUnits === null
    ? { army: edited, error: null, notice: null }
    : changeArmyRoster(prev, edited, rosterUnits);
};

/** What the Edit Army pop-up hands its parent with the form's data. */
export interface ArmyEditOutcome {
  rosterUnits: readonly Unit[] | null;
  notice: string | null;
}

/**
 * The pop-up's save, through its gate (`factionChange.ts`): the reason a change is refused, else
 * `data` and what it did to the units. The army is read again when the new roster has loaded.
 */
export const submitArmyEdit = (
  gate: FactionChangeGate,
  getArmy: () => Army,
  data: Partial<Army> & FactionSelection,
  submit: (data: Partial<Army>, outcome: ArmyEditOutcome) => void,
  refuse: (error: string) => void
): Promise<void> =>
  gate.submit({
    getArmy,
    selection: data,
    refuse,
    save: (rosterUnits) => {
      const { error, notice } = applyRosterEdit(getArmy(), data, rosterUnits);
      if (error === null) submit(data, { rosterUnits, notice });
      else refuse(error);
    },
  });

/** The notice as the army list shows it, naming the army it speaks of. */
export const describeListNotice = (armyName: string, notice: string | null): string | null =>
  notice === null ? null : `In "${armyName}":\n${notice}`;
