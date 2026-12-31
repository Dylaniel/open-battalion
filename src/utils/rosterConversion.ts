/**
 * A unit follows its army to the new faction or chapter (task 21.43). Datasheets of one name can
 * differ between rosters, so after an allowed change (`factionChange.ts`) every unit is rebuilt
 * from the new roster's datasheet. Model counts never change. A pick is kept by id, else by the
 * same item name in the same model group (many ids are renamed between rosters), as far as the
 * new version's limits have room for a renamed one; what it lacks, has no room for, or forbids a
 * [Crucible] character is removed and named in the notice. A standard item the new version only
 * offers as a choice is stored as a pick, and a pick that is the new default is dropped. A unit
 * that can't keep its models or weapons, or a converted army that breaks an army limit, refuses
 * the whole edit. Nothing here is stored: the unit just takes the new roster, so it is saved
 * without one. An army whose roster stays the same is left as it is, mixed saves included.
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
import {
  collectFindings,
  excessAdded,
  modelsOf,
  optionLabel,
  optionsOfGroup,
  totalModelsOf,
} from './typeFindings';
import type { Finding } from './typeFindings';
import { getTypeWarnings } from './typeWarnings';
import { joinNames } from './unitCopyLimits';
import { effectiveUnitWargear } from './unitGear';
import {
  calculateUnitPoints,
  getModelGroupBounds,
  getSafeUnitPoints,
  getUnitModelCeiling,
  normalizeModelGroupComposition,
} from './unitUtils';
import {
  derivedDefaults,
  dropImpossiblePicks,
  effectiveWargear,
  equippedCopies,
  stripRedundantDefaults,
} from './wargearSelection';
import type { WargearCounts } from './wargearSelection';

type Counts = Record<string, number>;

// ---------------------------------------------------------------------------
// Matching the old datasheet's model groups and items to the new one's
// ---------------------------------------------------------------------------

/** What two names of the same item have in common, however each roster words the list. */
const itemKey = (name: string): string =>
  datasheetKey(name)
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
  (a, b) => datasheetKey(a.name) === datasheetKey(b.name),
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

// ---------------------------------------------------------------------------
// Carrying the picks
// ---------------------------------------------------------------------------

/** The stored picks as they are being built on the new datasheet. */
interface Picks {
  wargear: WargearCounts;
  unitWargear: Counts;
}

/** The picks of one model group (or of the unit, `toId` null) and the choices on both sides. */
interface Scope {
  picks: Counts;
  from: Choices;
  to: Choices;
  /** The new model group's id; undefined when the old one has no counterpart. */
  toId: string | null | undefined;
}

/** A pick whose id the new version doesn't have. */
interface Renamed {
  scope: Scope;
  old: WargearOption;
  count: number;
  /** The new options for the same item. */
  found: WargearOption[];
}

const pickedCount = (picks: Picks, groupId: string | null, optionId: string): number =>
  (groupId === null ? picks.unitWargear[optionId] : picks.wargear[groupId]?.[optionId]) ?? 0;

const withPick = (picks: Picks, groupId: string | null, optionId: string, count: number): Picks => {
  const total = pickedCount(picks, groupId, optionId) + count;
  return groupId === null
    ? { ...picks, unitWargear: { ...picks.unitWargear, [optionId]: total } }
    : {
        ...picks,
        wargear: { ...picks.wargear, [groupId]: { ...picks.wargear[groupId], [optionId]: total } },
      };
};

/** Whether the choice group already holds a stored pick. */
const isFilled = (
  picks: Picks,
  groupId: string | null,
  choices: Choices,
  choiceGroupId: string | undefined
): boolean =>
  choices.options.some(
    (option) => option.groupId === choiceGroupId && pickedCount(picks, groupId, option.id) > 0
  );

/** Whether going from `before` to `after` breaks no limit further and leaves no pick unheld. */
type Allows = (before: Picks, after: Picks) => boolean;

interface Unheld {
  groupId: string | null;
  optionId: string;
  count: number;
}

/**
 * The stored copies the models don't end up carrying: the app's rules hold a pick of a default
 * only as far as the other picks of its slot leave room.
 */
const unheldPicks = (sheet: Unit, composition: Counts, picks: Picks): Unheld[] => {
  const models = effectiveWargear(sheet, composition, picks.wargear);
  const unitHeld = effectiveUnitWargear(sheet, picks.unitWargear);
  const stored: Unheld[] = [
    ...Object.entries(picks.wargear)
      .filter(([groupId]) => modelsOf(composition, groupId) > 0)
      .flatMap(([groupId, counts]) =>
        Object.entries(counts).map(([optionId, count]) => ({
          groupId,
          optionId,
          count: count - (models[groupId]?.[optionId] ?? 0),
        }))
      ),
    ...Object.entries(picks.unitWargear).map(([optionId, count]) => ({
      groupId: null,
      optionId,
      count: count - (unitHeld[optionId] ?? 0),
    })),
  ];
  return stored.filter((pick) => pick.count > 0);
};

const slotOf = (choices: Choices, option: WargearOption): WargearChoiceGroup | undefined =>
  choices.groups.find((group) => group.id === option.groupId);

const replacedBy = (choices: Choices, option: WargearOption): string =>
  (slotOf(choices, option)?.replaces ?? []).join('|');

const isDefault = (choices: Choices, option: WargearOption): boolean =>
  slotOf(choices, option)?.defaultOptionIds.includes(option.id) === true;

/**
 * Parents before the picks inside them, then picks that only repeat a default last (they are
 * standard gear), then the ones with the fewest places to go first.
 */
const renamedOrder = (a: Renamed, b: Renamed): number => {
  const rank = ({ scope, old, found }: Renamed): number[] => [
    slotOf(scope.from, old)?.parentOptionId === undefined ? 0 : 1,
    found.every((option) => isDefault(scope.to, option)) ? 1 : 0,
    found.length,
  ];
  const [x, y] = [rank(a), rank(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

/**
 * The old picks as picks of the new choices. An option keeps its id when the new version has it;
 * else it goes to one for the same item with room for it, preferring the slot that replaces the
 * same weapon, then an empty slot, then data order. What has no counterpart, or no room, is added
 * to `removed`.
 */
const carryPicks = (scopes: readonly Scope[], fits: Allows, removed: Set<string>): Picks => {
  let picks: Picks = { wargear: {}, unitWargear: {} };
  const renamed: Renamed[] = [];
  for (const scope of scopes) {
    for (const [id, count] of Object.entries(scope.picks)) {
      if (scope.toId !== undefined && scope.to.options.some((option) => option.id === id)) {
        picks = withPick(picks, scope.toId, id, count);
        continue;
      }
      const old = scope.from.options.find((option) => option.id === id);
      if (old === undefined) {
        if (count > 0) removed.add(id);
        continue;
      }
      const key = itemKey(optionLabel(old));
      const found = scope.to.options.filter((option) => itemKey(optionLabel(option)) === key);
      renamed.push({ scope, old, count, found });
    }
  }
  for (const { scope, old, count, found } of renamed.sort(renamedOrder)) {
    const { toId, from, to } = scope;
    let left = count;
    if (toId !== undefined) {
      const rank = (option: WargearOption): number =>
        (replacedBy(to, option) === replacedBy(from, old) ? 0 : 2) +
        (isFilled(picks, toId, to, option.groupId) ? 1 : 0);
      for (const option of [...found].sort((a, b) => rank(a) - rank(b))) {
        // As many copies as have room here; the rest try the next place.
        for (let n = left; n > 0; n -= 1) {
          const next = withPick(picks, toId, option.id, n);
          if (!fits(picks, next)) continue;
          picks = next;
          left -= n;
          break;
        }
      }
    }
    if (left > 0) removed.add(optionLabel(old));
  }
  return picks;
};

// ---------------------------------------------------------------------------
// Standard gear
// ---------------------------------------------------------------------------

interface Gear {
  /** What the models carry without a pick, by item. */
  standard: Map<string, { name: string; count: number }>;
  /** Everything they carry, by item. */
  total: Counts;
}

/** What the models of one model group carry: fixed gear, derived defaults and picks. */
const gearOf = (
  unit: Unit,
  composition: Counts,
  wargear: WargearCounts | undefined,
  groupId: string
): Gear => {
  const gear: Gear = { standard: new Map(), total: {} };
  const group = unit.modelGroups?.[groupId];
  const models = modelsOf(composition, groupId);
  if (group === undefined || models <= 0) return gear;
  const derived = derivedDefaults(unit, composition, wargear)[groupId] ?? {};
  const effective = effectiveWargear(unit, composition, wargear)[groupId] ?? {};
  const add = (name: string, standard: number, all: number): void => {
    const key = itemKey(name);
    if (all > 0) gear.total[key] = (gear.total[key] ?? 0) + all;
    if (standard <= 0) return;
    const count = (gear.standard.get(key)?.count ?? 0) + standard;
    gear.standard.set(key, { name, count });
  };
  for (const id of group.equippedWargear ?? []) {
    // A replaceable item is its slot's default; with no default it stays until something is picked.
    const fixed = (group.wargearGroups ?? [])
      .filter((slot) => slot.replaces?.includes(id))
      .every(
        (slot) =>
          slot.defaultOptionIds.length === 0 &&
          optionsOfGroup(group, slot).every((option) => !effective[option.id])
      );
    if (!fixed) continue;
    const count = models * equippedCopies(group, id);
    add(group.wargearNames?.[id] ?? id.replace(/-/g, ' '), count, count);
  }
  for (const option of group.availableOptions ?? []) {
    add(optionLabel(option), derived[option.id] ?? 0, effective[option.id] ?? 0);
  }
  return gear;
};

/**
 * `carried` with each standard item of the old models that the new version only offers as a
 * choice: stored in a slot that holds no pick, preferably one whose default the old models didn't
 * carry. What `allows` refuses, or what every such slot already holds a pick against, is added to
 * `removed`. An item the new version doesn't offer follows the new datasheet.
 */
const keepStandardGear = (
  unit: Unit,
  sheet: Unit,
  composition: Counts,
  map: ReadonlyMap<string, string>,
  carried: Picks,
  allows: Allows,
  removed: Set<string>
): Picks => {
  let picks = carried;
  for (const [fromId, toId] of Array.from(map)) {
    const old = gearOf(unit, compositionOf(unit), unit.wargear, fromId);
    const choices = modelChoices(sheet.modelGroups?.[toId]);
    const displaces = (option: WargearOption): boolean =>
      (slotOf(choices, option)?.defaultOptionIds ?? []).some((id) => {
        const held = choices.options.find((o) => o.id === id);
        return held !== undefined && old.standard.has(itemKey(optionLabel(held)));
      });
    for (const [key, item] of Array.from(old.standard)) {
      const now = gearOf(sheet, composition, picks.wargear, toId);
      // Lost only if both fewer of them are standard and fewer are carried.
      const lost = Math.min(
        item.count - (now.standard.get(key)?.count ?? 0),
        (old.total[key] ?? 0) - (now.total[key] ?? 0)
      );
      if (lost <= 0) continue;
      const offered = choices.options.filter(
        (option) =>
          itemKey(optionLabel(option)) === key &&
          slotOf(choices, option) !== undefined &&
          !isDefault(choices, option)
      );
      const open = offered.filter((option) => !isFilled(picks, toId, choices, option.groupId));
      const option = open.find((o) => !displaces(o)) ?? open[0];
      if (option === undefined) {
        if (offered.length > 0) removed.add(item.name);
        continue;
      }
      const next = withPick(picks, toId, option.id, lost);
      if (allows(picks, next)) picks = next;
      else removed.add(item.name);
    }
  }
  return picks;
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
  let missing = totalModelsOf(unit, before) - totalModelsOf(sheet, counts);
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
const breachLines = (unit: Unit, composition: Counts = compositionOf(unit)): string[] =>
  getTypeWarnings(unit, composition, unit.wargear).filter(
    (line) => !/^(Vector\s+\d+:\s*)?Choose\b/i.test(line)
  );

/** How far past, or short of, its limit a breach is. */
const amountOf = (finding: Finding): number =>
  finding.kind === 'modelsUnder' || finding.kind === 'typeUnder' || finding.kind === 'sharedUnder'
    ? finding.limit - finding.count
    : excessAdded([], [finding]);

/** The amounts of each kind of breach, largest first: ids and names differ between rosters. */
const breachAmounts = (unit: Unit): Map<Finding['kind'], number[]> => {
  const amounts = new Map<Finding['kind'], number[]>();
  for (const finding of collectFindings(unit, compositionOf(unit), unit.wargear)) {
    if (finding.kind === 'choose' || finding.kind === 'unitGearChoose') continue;
    const list = [...(amounts.get(finding.kind) ?? []), amountOf(finding)];
    amounts.set(
      finding.kind,
      list.sort((a, b) => b - a)
    );
  }
  return amounts;
};

/** Whether `next` has a breach `unit` didn't have, or one further past its limit. */
const isWorse = (unit: Unit, next: Unit): boolean => {
  const had = breachAmounts(unit);
  return Array.from(breachAmounts(next)).some(([kind, amounts]) =>
    amounts.some((amount, i) => amount > (had.get(kind)?.[i] ?? 0))
  );
};

/** The warning to show: one whose numbers no old warning had, so not an old one reworded. */
const worseLine = (unit: Unit, next: Unit): string | undefined => {
  const numbers = (line: string): string => (line.match(/\d+/g) ?? []).join();
  const had = breachLines(unit).map(numbers);
  const lines = breachLines(next);
  const fresh = lines.find((line) => {
    const at = had.indexOf(numbers(line));
    if (at >= 0) had.splice(at, 1);
    return at < 0;
  });
  return fresh ?? lines[0];
};

const notAllowed = (next: Unit, target: RosterRef, line: string | undefined): string =>
  `The ${formatRosterName(target)} version of ${next.name} doesn't allow this: ${
    line?.replace(/\.$/, '') ?? 'its weapons break a limit'
  }. Change the unit or delete it first.`;

/**
 * Why `next` doesn't keep the weapon mix, or null: loading it cut a model group that `carried`,
 * the old counts on the new groups, fills past what the new version allows.
 */
const findCut = (
  unit: Unit,
  next: Unit,
  carried: Counts | undefined,
  target: RosterRef
): string | null => {
  const kept = compositionOf(next);
  if (!Object.entries(carried ?? {}).some(([id, count]) => count > (kept[id] ?? 0))) return null;
  const had = breachLines(unit);
  const line = breachLines(next, carried).find((found) => !had.includes(found));
  return notAllowed(next, target, line);
};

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
  return isWorse(unit, next) ? notAllowed(next, target, worseLine(unit, next)) : null;
};

export interface CarriedUnit {
  unit: Unit;
  /** The names of the gear and unit options the new version doesn't have, hold or allow. */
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

  const composition = normalizeModelGroupComposition(sheet, stored.composition);
  const findingsOf = ({ wargear, unitWargear }: Picks): Finding[] =>
    collectFindings(sheet, composition, wargear, undefined, unitWargear);
  const unheldCount = (picks: Picks): number =>
    unheldPicks(sheet, composition, picks).reduce((sum, pick) => sum + pick.count, 0);
  const fits: Allows = (before, after) =>
    excessAdded(findingsOf(before), findingsOf(after)) === 0 &&
    unheldCount(after) <= unheldCount(before);

  const scopes: Scope[] = Object.entries(stored.wargear ?? {}).map(([groupId, picks]) => {
    const toId = map.get(groupId);
    return {
      picks,
      from: modelChoices(oldGroups.find((group) => group.id === groupId)),
      to: modelChoices(newGroups.find((group) => group.id === toId)),
      toId,
    };
  });
  scopes.push({
    picks: stored.unitWargear ?? {},
    from: unitChoices(unit),
    to: unitChoices(sheet),
    toId: null,
  });

  /** The unit on the new datasheet with `picks`, and the [Crucible] picks that forbids. */
  const build = (picks: Picks): { unit: Unit; dropped: string[] } => {
    const state = { ...stored, datasheetId: sheet.id, roster: target.roster };
    const wargear = stripRedundantDefaults(sheet, composition, picks.wargear) ?? {};
    delete state.wargear;
    delete state.unitWargear;
    if (Object.keys(wargear).length > 0) state.wargear = wargear;
    if (Object.keys(picks.unitWargear).length > 0) state.unitWargear = picks.unitWargear;
    const built = hydrateUnit(state, buildRosterIndex([sheet]), category).unit;
    if (built.crucible !== true) return { unit: built, dropped: [] };
    const result = dropImpossiblePicks(built, compositionOf(built), built.wargear, built.wargear);
    if (result.removed.length === 0) return { unit: built, dropped: [] };
    const lean: Unit = { ...built, wargear: result.picks };
    lean.totalPoints = calculateUnitPoints(lean, lean.selectedOptions);
    return { unit: lean, dropped: result.removed };
  };

  const problemWith = (picks: Picks): string | null => findProblem(unit, build(picks).unit, target);
  const allows: Allows = (before, after) =>
    fits(before, after) && (problemWith(after) === null || problemWith(before) !== null);
  const carried = carryPicks(scopes, fits, removed);
  const picks = keepStandardGear(unit, sheet, composition, map, carried, allows, removed);
  const { unit: next, dropped } = build(picks);

  for (const id of stored.selectedOptions ?? []) {
    if (next.selectedOptions?.includes(id)) continue;
    removed.add(unit.options?.find((option) => option.id === id)?.name ?? id);
  }
  dropped.forEach((name) => removed.add(name));
  for (const { groupId, optionId } of unheldPicks(sheet, composition, picks)) {
    const choices =
      groupId === null ? unitChoices(sheet) : modelChoices(sheet.modelGroups?.[groupId]);
    const option = choices.options.find((o) => o.id === optionId);
    if (option !== undefined) removed.add(optionLabel(option));
  }

  const problem =
    findProblem(unit, next, target) ?? findCut(unit, next, stored.composition, target);
  return { unit: next, removed: Array.from(removed), problem };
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
  const all = countLines([...lines, ...choices]);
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

/** The army list's notice: what it says, and the army it speaks of. */
export interface ListNotice {
  armyId: string;
  text: string;
}

export const describeListNotice = (
  armyId: string,
  armyName: string,
  notice: string | null
): ListNotice | null => (notice === null ? null : { armyId, text: `In "${armyName}":\n${notice}` });

/** What the list shows of `notice`: nothing once the army it names is gone. */
export const shownListNotice = (
  notice: ListNotice | null,
  armies: readonly Army[]
): string | null =>
  notice !== null && armies.some((army) => army.id === notice.armyId) ? notice.text : null;
