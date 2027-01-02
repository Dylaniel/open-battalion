/**
 * What the sweep of task 21.93 judges a click by, written from the owner's rule and not from the
 * app's code (`typeRemoval.ts` is what it checks, so nothing of it is used here). Test-only.
 *
 * - **Which model should leave** (`betterRemoval`): every single model that could leave is listed
 *   and compared by the weapons whose copies actually go: the one most models of the type hold
 *   first, chosen or standard; on a tie a standard weapon before a chosen one, then data order,
 *   last first. A limited weapon's model goes only when the squad crosses its line, so only
 *   removals that break no limit count. A base member short only of a minimum a larger size
 *   raised breaks none.
 * - **What may and must be named** (`wrongNames`): a named weapon has fewer copies in the unit
 *   or in a model type the click was not on, and a chosen weapon with fewer copies in either is
 *   named, unless the click asked for it.
 */

import type { ModelGroup, Unit } from '@/types/army';
import { itemKeyOf } from './itemPrice';
import { findModelType, getBaseMember, getModelTypes } from './modelTypes';
import type { ModelType } from './modelTypes';
import { collectFindings } from './typeFindings';
import type { Finding } from './typeFindings';
import { buildItems, countItem, countUnitItems } from './typeItems';
import type { ItemModel } from './typeItems';
import { removeTypeModel } from './typeWargear';
import { effectiveUnitWargear } from './unitGear';
import { getUnitMinModels, hasSizeRaisedMin } from './unitUtils';
import { effectiveWargear } from './wargearSelection';
import type { WargearCounts } from './wargearSelection';

/** Removals of one model listed at most, per member. A list cut here is reported, never silent. */
const LIST_CAP = 5000;

interface Lost {
  name: string;
  count: number;
  chosen: 0 | 1;
  index: number;
}

/** A new model of the base member has it. */
const isStandard = (item: ItemModel, base: ModelGroup): boolean =>
  item.equippedBy.includes(base) ||
  item.labelOf === base ||
  item.options.some(({ member, option }) => {
    const group = member.wargearGroups?.find((g) => g.id === option.groupId);
    return (
      member === base &&
      group !== undefined &&
      (group.defaultOptionIds.includes(option.id) ||
        group.startOptionIds?.includes(option.id) === true)
    );
  });

const byRule = (a: Lost, b: Lost): number =>
  b.count - a.count || a.chosen - b.chosen || b.index - a.index;

/**
 * Whether the model losing `a` should have gone before the one losing `b`. A model that takes
 * only what every model carries is judged against the other's most common weapon alone: it goes
 * second to a weapon more than half the models hold, and first against a chosen weapon fewer
 * than half of them hold.
 */
const goesBefore = (a: Lost[], b: Lost[], models: number): boolean => {
  if (a.length === 0) return b.length > 0 && b[0].chosen === 1 && b[0].count * 2 < models;
  if (b.length === 0) return a[0].count * 2 > models;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const order = byRule(a[i], b[i]);
    if (order !== 0) return order < 0;
  }
  const chosen = (list: Lost[]): number => list.reduce((sum, x) => sum + x.chosen, 0);
  return chosen(a) < chosen(b);
};

/** Each selection of the member's stored picks that one model could hold; `cut` when not all. */
const loadoutsOf = (
  member: ModelGroup,
  picks: Record<string, number>
): { list: Record<string, number>[]; cut: boolean } => {
  let found: Record<string, number>[] = [{}];
  let cut = false;
  member.availableOptions.forEach((option) => {
    const stored = picks[option.id] ?? 0;
    if (stored <= 0) return;
    const group = member.wargearGroups?.find((g) => g.id === option.groupId);
    const slots = !group || group.perModels ? 1 : Math.max(group.max ?? 1, 1);
    const longer = found.flatMap((loadout) => {
      const held = member.availableOptions
        .filter((o) => group !== undefined && o.groupId === group.id)
        .reduce((sum, o) => sum + (loadout[o.id] ?? 0), 0);
      const room = Math.max(0, Math.min(stored, slots - held));
      return Array.from({ length: room + 1 }, (_, n) =>
        n === 0 ? loadout : { ...loadout, [option.id]: n }
      );
    });
    cut = cut || longer.length > LIST_CAP;
    found = longer.slice(0, LIST_CAP);
  });
  return { list: found, cut };
};

/** The unit's picks with one model of `member` gone, holding `loadout`; `left` models stay. */
const without = (
  wargear: WargearCounts | undefined,
  member: ModelGroup,
  loadout: Record<string, number>,
  left: number
): WargearCounts | undefined => {
  const own: Record<string, number> = {};
  const starts = (member.wargearGroups ?? []).flatMap((g) => g.startOptionIds ?? []);
  Object.entries(wargear?.[member.id] ?? {}).forEach(([id, stored]) => {
    let n = stored - (loadout[id] ?? 0);
    if (starts.includes(id) && n > left) n -= 1;
    if (left > 0 && n > 0) own[id] = n;
  });
  const result: WargearCounts = { ...(wargear ?? {}), [member.id]: own };
  if (Object.keys(own).length === 0) delete result[member.id];
  return result;
};

/** Whether every finding is a base member short only of a size-raised minimum. */
export const isRaisedOnly = (unit: Unit, findings: Finding[]): boolean =>
  findings.every((f) => {
    if (f.kind !== 'modelsUnder') return false;
    const group = unit.modelGroups![f.groupId];
    const type = getModelTypes(unit).find((t) => t.members.some((m) => m.id === group.id))!;
    return (
      hasSizeRaisedMin(group) &&
      f.count >= group.minQuantity &&
      getBaseMember(unit, type).id === group.id
    );
  });

/**
 * How many of a squad's findings the type screen says nothing of, because no datasheet prints
 * them: such a shortfall of a base member that shares its type, between two priced sizes.
 */
export const unprintedMinimums = (
  unit: Unit,
  composition: Record<string, number>,
  findings: Finding[]
): number => {
  const total = Object.values(composition).reduce((sum, n) => sum + n, 0);
  const sizes = (unit.pointTiers ?? []).map((tier) =>
    Object.values(tier.composition ?? {}).reduce((sum, n) => sum + n, 0)
  );
  if (sizes.includes(total) || !sizes.some((n) => n < total) || !sizes.some((n) => n > total)) {
    return 0;
  }
  return findings.filter(
    (f) =>
      f.kind === 'modelsUnder' &&
      isRaisedOnly(unit, [f]) &&
      getModelTypes(unit).some(
        (t) => t.members.length > 1 && t.members.some((m) => m.id === f.groupId)
      )
  ).length;
};

/**
 * After a header "-" on `typeId` of a `unit` that breaks no limit (`isRaisedOnly`): what is
 * wrong with the model that left, or `null`. Removals that only leave some other size-raised
 * minimum count when none is legal outright.
 * A member whose removals could not all be listed is named in `cut`: a `null` then proves
 * nothing about it.
 */
export const betterRemoval = (unit: Unit, typeId: string, cut: Set<string>): string | null => {
  const type: ModelType = findModelType(unit, typeId)!;
  const composition = unit.composition!;
  const total = Object.values(composition).reduce((sum, n) => sum + n, 0);
  if (total <= getUnitMinModels(unit)) return null;
  const items = buildItems(unit, type);
  const base = getBaseMember(unit, type);
  const carried = (c: Record<string, number>, w: WargearCounts | undefined): number[] => {
    const effective = effectiveWargear(unit, c, w);
    return items.map((item) => countItem(item, c, effective));
  };
  const before = carried(composition, unit.wargear);
  const lost = (c: Record<string, number>, w: WargearCounts | undefined): Lost[] => {
    const after = carried(c, w);
    return items
      .flatMap((item, index): Lost[] =>
        item.itemClass === 'fixed' || after[index] >= before[index]
          ? []
          : [
              {
                name: item.name,
                count: before[index],
                chosen: isStandard(item, base) ? 0 : 1,
                index,
              },
            ]
      )
      .sort(byRule);
  };
  const removal = removeTypeModel(
    unit,
    { composition, wargear: unit.wargear, unitWargear: undefined },
    typeId
  );
  if (removal === undefined) return null;
  const { left, state } = removal;
  const trimmed =
    JSON.stringify([left.composition, left.wargear]) !==
      JSON.stringify([state.composition, state.wargear]) || state.unitWargear !== undefined;
  const findings = (c: Record<string, number>, w: WargearCounts | undefined) =>
    collectFindings(unit, c, w);
  const sizeRaisedOnly = (c: Record<string, number>, w: WargearCounts | undefined): boolean =>
    findings(c, w).every(
      (f) => f.kind === 'modelsUnder' && hasSizeRaisedMin(unit.modelGroups![f.groupId])
    );
  const strict = !trimmed && isRaisedOnly(unit, findings(left.composition, left.wargear));
  const models = type.members.reduce((sum, m) => sum + (composition[m.id] ?? 0), 0);
  const mine = lost(left.composition, left.wargear);
  for (const member of type.members) {
    const held = composition[member.id] ?? 0;
    if (held === 0) continue;
    const next = { ...composition, [member.id]: held - 1 };
    const loadouts =
      held === 1 ? { list: [{}], cut: false } : loadoutsOf(member, unit.wargear?.[member.id] ?? {});
    if (loadouts.cut) cut.add(`${unit.name} ${member.id}`);
    for (const loadout of loadouts.list) {
      const wargear = without(unit.wargear, member, loadout, held - 1);
      const theirs = lost(next, wargear);
      if (!trimmed && !goesBefore(theirs, mine, models)) continue;
      const found = findings(next, wargear);
      if (strict ? !isRaisedOnly(unit, found) : !sizeRaisedOnly(next, wargear)) continue;
      const names = (list: Lost[]): string => list.map((x) => `${x.name} x${x.count}`).join(', ');
      return trimmed
        ? `more than one model came off, though removing one is legal (${member.id}: ${names(theirs)})`
        : `[${names(mine)}] left, but [${names(theirs)}] should have (${member.id})`;
    }
  }
  return null;
};

/** Copies of each item the unit carries, unit gear included, by item key. */
export const unitCopies = (unit: Unit): Map<string, number> => {
  const composition = unit.composition!;
  const counts = countUnitItems(
    unit,
    composition,
    effectiveWargear(unit, composition, unit.wargear)
  );
  const gear = effectiveUnitWargear(unit, unit.unitWargear);
  (unit.unitWargearOptions ?? []).forEach((o) => {
    const key = itemKeyOf(o.name ?? o.description);
    counts.set(key, (counts.get(key) ?? 0) + (gear[o.id] ?? 0));
  });
  return counts;
};

/** Stored picks of the models and the unit, by item key. */
const storedCopies = (unit: Unit): Map<string, number> => {
  const counts = new Map<string, number>();
  const add = (name: string, n: number): void => {
    counts.set(itemKeyOf(name), (counts.get(itemKeyOf(name)) ?? 0) + n);
  };
  Object.values(unit.modelGroups ?? {}).forEach((member) => {
    member.availableOptions.forEach((o) =>
      add(o.name ?? o.description, unit.wargear?.[member.id]?.[o.id] ?? 0)
    );
  });
  (unit.unitWargearOptions ?? []).forEach((o) =>
    add(o.name ?? o.description, unit.unitWargear?.[o.id] ?? 0)
  );
  return counts;
};

/** The item keys that are a standard weapon, or one no player adds, in some type of the unit. */
const standardAnywhere = (unit: Unit): Set<string> => {
  const found = new Set<string>();
  getModelTypes(unit).forEach((type) => {
    const base = getBaseMember(unit, type);
    buildItems(unit, type).forEach((item) => {
      const fixed = item.itemClass === 'fixed' || item.itemClass === 'default';
      if (fixed || isStandard(item, base)) found.add(item.key);
    });
  });
  return found;
};

/**
 * The item keys each model type but `typeId` has chosen copies fewer of after the click: an
 * option or label item that is not standard there, or whose stored picks went with the copies.
 */
const lostElsewhere = (before: Unit, after: Unit, typeId: string): Set<string> => {
  const found = new Set<string>();
  getModelTypes(before).forEach((type) => {
    if (type.id === typeId) return;
    const base = getBaseMember(before, type);
    const carried = (unit: Unit, item: ItemModel): number =>
      countItem(item, unit.composition!, effectiveWargear(unit, unit.composition!, unit.wargear));
    const stored = (unit: Unit, item: ItemModel): number =>
      item.options.reduce(
        (sum, { member, option }) =>
          sum +
          ((unit.composition![member.id] ?? 0) > 0
            ? (unit.wargear?.[member.id]?.[option.id] ?? 0)
            : 0),
        0
      );
    buildItems(before, type).forEach((item) => {
      if (item.itemClass !== 'option' && item.itemClass !== 'label') return;
      if (carried(after, item) >= carried(before, item)) return;
      if (!isStandard(item, base) || stored(after, item) < stored(before, item)) {
        found.add(item.key);
      }
    });
  });
  return found;
};

/**
 * What is wrong with the names a click on type `typeId` told: a named weapon neither the unit nor
 * another type has fewer of, or a chosen weapon (a stored pick that went, or a weapon standard in
 * no type) the unit has fewer of, or another type lost, and does not name. `asked` is what the
 * click itself takes; `own` the copies a leaving model's starting gear accounts for.
 */
export const wrongNames = (
  before: Unit,
  after: Unit,
  names: string[],
  typeId: string,
  asked: ReadonlySet<string>,
  own: ReadonlySet<string>
): string[] => {
  const was = unitCopies(before);
  const now = unitCopies(after);
  const fell = (key: string): number => (was.get(key) ?? 0) - (now.get(key) ?? 0);
  const told = new Set(names.map(itemKeyOf));
  const elsewhere = lostElsewhere(before, after, typeId);
  const wrong = names
    .filter((name) => fell(itemKeyOf(name)) <= 0 && !elsewhere.has(itemKeyOf(name)))
    .map((name) => `"${name}" is named but no copy of it went`);
  elsewhere.forEach((key) => {
    if (!told.has(key)) wrong.push(`"${key}" left another type and is not named`);
  });
  const storedWas = storedCopies(before);
  const storedNow = storedCopies(after);
  const standard = standardAnywhere(before);
  was.forEach((_, key) => {
    if (told.has(key) || asked.has(key) || fell(key) <= (own.has(key) ? 1 : 0)) return;
    const picked = (storedWas.get(key) ?? 0) - (storedNow.get(key) ?? 0) > (own.has(key) ? 1 : 0);
    if (picked || !standard.has(key)) wrong.push(`"${key}" went and is not named`);
  });
  return wrong;
};
