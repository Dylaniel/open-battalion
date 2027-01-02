/**
 * The parser's per-unit checks, run on a normal parse and by `--validate`: the unit schema, then
 * what a JSON Schema can't express (ids matching keys, min not above max, points). No side effects.
 */
import type { LimitCount, LimitWhen, SharedLimit, Unit, UnitStats } from '../../src/types/army';
import { countOf, effectiveLimit, limitEnvOf } from '../../src/utils/wargearLimits';
import { isNode, slug } from './common';
import { modelBoundsAt } from './limits';
import type { SchemaCheck } from './schema';

const isValidRoll = (value: unknown): boolean =>
  (typeof value === 'number' && Number.isFinite(value) && value >= 1) ||
  (typeof value === 'string' && /^[1-9][0-9]*\+?$/.test(value));

export const isValidStats = (value: unknown): boolean => {
  if (!isNode(value)) return false;
  const s = value as unknown as UnitStats;
  const validMovement =
    (typeof s.movement === 'number' && Number.isFinite(s.movement) && s.movement >= 0) ||
    (typeof s.movement === 'string' && /^[1-9][0-9]*\+$/.test(s.movement));
  return (
    validMovement &&
    typeof s.toughness === 'number' &&
    Number.isFinite(s.toughness) &&
    s.toughness > 0 &&
    typeof s.wounds === 'number' &&
    Number.isFinite(s.wounds) &&
    s.wounds > 0 &&
    typeof s.objectiveControl === 'number' &&
    Number.isFinite(s.objectiveControl) &&
    s.objectiveControl >= 0 &&
    isValidRoll(s.save) &&
    isValidRoll(s.leadership)
  );
};

export const parseUnitsJson = (raw: string, file = '<json>'): Unit[] => {
  const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (!Array.isArray(parsed)) {
    const kind = parsed === null ? 'null' : typeof parsed;
    throw new Error(`Expected JSON array in ${file}, got ${kind}`);
  }
  return parsed as Unit[];
};

export const validateUnit = (
  unit: Unit,
  errors: string[],
  schemaCheck: SchemaCheck,
  wrapperNames?: Set<string>
): number => {
  if (!isNode(unit)) {
    const where = 'unknown / unknown: ';
    const schemaErrors = schemaCheck(unit);
    schemaErrors.forEach((e) => errors.push(where + 'schema ' + e));
    errors.push(where + 'unit is not an object');
    return schemaErrors.length;
  }
  const where = unit.faction + ' / ' + unit.name + ': ';
  const schemaErrors = schemaCheck(unit);
  schemaErrors.forEach((e) => errors.push(where + 'schema ' + e));
  try {
    checkUnit(unit, where, errors, wrapperNames);
  } catch (err) {
    // A unit malformed enough to break a check must not hide the schema errors above.
    errors.push(where + 'checks stopped: ' + (err instanceof Error ? err.message : String(err)));
  }
  return schemaErrors.length;
};

/**
 * The app's `itemKeyOf` (src/utils/itemPrice.ts), repeated because the parser's scratch copy
 * (`data-audit`'s repro check) has no `src/utils`. A test holds the two together.
 */
export const itemKey = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A [Crucible] pick, price or weapon step that names something the datasheet lacks would do nothing. */
const checkPickReferences = (unit: Unit, where: string, errors: string[]): void => {
  const groups = Object.values(unit.modelGroups ?? {});
  const options = groups.flatMap((g) => g.availableOptions ?? []);
  const weaponIds = new Set((unit.weapons ?? []).map((w) => w.id));
  // The app takes away only the datasheet's own abilities, never one another pick added.
  const abilityNames = new Set((unit.abilities ?? []).map((a) => (typeof a === 'string' ? a : a.name)));
  for (const option of options) {
    for (const id of option.effect?.weaponIds ?? []) {
      if (!weaponIds.has(id)) errors.push(where + 'option ' + option.id + ' names unknown weapon ' + id);
    }
    for (const name of option.effect?.removeAbilities ?? []) {
      if (!abilityNames.has(name)) errors.push(where + 'option ' + option.id + ' removes unknown ability ' + name);
    }
  }
  // The app looks a price up by item key (`itemKeyOf`), so any other spelling is never charged.
  const unitOptions = unit.unitWargearOptions ?? [];
  const itemKeys = new Set(
    [
      ...options.map((o) => o.name ?? ''),
      ...unitOptions.map((o) => o.name ?? ''),
      ...groups.flatMap((g) => Object.values(g.wargearNames ?? {})),
    ].map(itemKey)
  );
  for (const key of Object.keys(unit.wargearPoints ?? {})) {
    if (!itemKeys.has(key)) errors.push(where + 'wargearPoints key ' + key + ' is no item key of the unit');
  }
  for (const group of groups) {
    for (const id of group.weaponStep?.groupIds ?? []) {
      if (!(group.wargearGroups ?? []).some((w) => w.id === id)) {
        errors.push(where + 'modelGroup ' + group.id + ' weaponStep names unknown group ' + id);
      }
    }
  }
};

const checkChoiceLayer = (
  availableOptions: NonNullable<Unit['unitWargearOptions']>,
  choiceGroups: NonNullable<Unit['unitWargearGroups']>,
  equippedWargear: readonly string[],
  ownerLabel: string,
  where: string,
  errors: string[],
  wrapperNames?: Set<string>
): void => {
  choiceGroups.forEach((w) => {
    if (typeof w.max === 'number' && !Number.isFinite(w.max)) {
      errors.push(where + 'group ' + w.id + ' max is ' + String(w.max) + ', not null or a finite number');
    }
  });
  const groupIds = new Set<string>(choiceGroups.map((w) => w.id));
  if (groupIds.size !== choiceGroups.length) errors.push(where + ownerLabel + ' has duplicate wargear group ids');
  const optionIds = new Set<string>(availableOptions.map((o) => o.id));
  if (optionIds.size !== availableOptions.length) errors.push(where + ownerLabel + ' has duplicate option ids');
  const groupById = new Map(choiceGroups.map((w) => [w.id, w]));
  const optionById = new Map(availableOptions.map((o) => [o.id, o]));
  for (let o = 0; o < availableOptions.length; o += 1) {
    const option = availableOptions[o];
    if (option.name === undefined || option.name === '') errors.push(where + 'option ' + option.id + ' has no name');
    if (wrapperNames !== undefined && option.name !== undefined && wrapperNames.has(option.name)) {
      errors.push(where + 'option ' + option.id + ' is named like a wrapper group (' + option.name + ')');
    }
    const excl = option.exclusiveWith || [];
    for (let x = 0; x < excl.length; x += 1) {
      if (!optionIds.has(excl[x])) errors.push(where + 'option ' + option.id + ' exclusiveWith dangling ' + excl[x]);
    }
    if (option.groupId === undefined || !groupIds.has(option.groupId)) {
      errors.push(where + 'option ' + option.id + ' has unresolved groupId');
    }
  }
  for (let w = 0; w < choiceGroups.length; w += 1) {
    // A group's min must be reachable: its options' caps (own max, else the group's) must sum to it.
    // An option whose max a modifier can raise (limitModifiers) counts at the group's cap: its own max is only the base.
    const cg = choiceGroups[w];
    if (cg.parentOptionId !== undefined) {
      const parentOpt = optionById.get(cg.parentOptionId);
      if (parentOpt === undefined) {
        errors.push(where + 'group ' + cg.id + ' parentOptionId ' + cg.parentOptionId + ' is not an option');
      } else if (parentOpt.groupId === cg.id) {
        errors.push(where + 'group ' + cg.id + ' parentOptionId ' + cg.parentOptionId + ' belongs to the same group');
      } else {
        const seen = new Set<string>([cg.id]);
        let cur: (typeof choiceGroups)[number] | undefined = cg;
        while (cur !== undefined && cur.parentOptionId !== undefined) {
          const opt = optionById.get(cur.parentOptionId);
          if (opt === undefined || opt.groupId === undefined || opt.groupId === cur.id) break;
          const next = groupById.get(opt.groupId);
          if (next === undefined) break;
          if (seen.has(next.id)) {
            errors.push(where + 'group ' + cg.id + ' parentOptionId forms a cycle');
            break;
          }
          seen.add(next.id);
          cur = next;
        }
      }
    }
    if (typeof cg.max === 'number' && Number.isFinite(cg.max) && cg.min > cg.max) {
      errors.push(where + 'group ' + cg.id + ' min > max');
    }
    if (cg.min > 0 && cg.max !== null) {
      let capSum = 0;
      for (let o = 0; o < availableOptions.length; o += 1) {
        if (availableOptions[o].groupId !== cg.id) continue;
        const own = availableOptions[o].max;
        const raised = (availableOptions[o].limitModifiers || []).some(
          (m) => m.field === 'max' && m.value > 0
        );
        capSum += own !== undefined && !raised ? own : cg.max;
      }
      if (cg.min > capSum) errors.push(where + 'group ' + cg.id + ' min ' + String(cg.min) + ' exceeds option caps ' + String(capSum));
    }
    for (let d = 0; d < cg.defaultOptionIds.length; d += 1) {
      const hit = availableOptions.filter((o) => o.id === cg.defaultOptionIds[d]);
      if (hit.length === 0) errors.push(where + 'group ' + cg.id + ' default is not an option');
      else if (hit[0].groupId !== cg.id) errors.push(where + 'group ' + cg.id + ' default belongs to another group');
    }
    const starts = cg.startOptionIds || [];
    for (let s = 0; s < starts.length; s += 1) {
      if (!availableOptions.some((o) => o.id === starts[s] && o.groupId === cg.id)) {
        errors.push(where + 'group ' + cg.id + ' start ' + starts[s] + ' is not an option of the group');
      }
    }
    if (starts.length > 0 && (cg.defaultOptionIds.length > 0 || cg.replaces !== undefined)) {
      errors.push(where + 'group ' + cg.id + ' has startOptionIds beside defaultOptionIds or replaces');
    }
    // A starting pick of a carried item would count it twice.
    for (const option of availableOptions) {
      if (!starts.includes(option.id) || option.name === undefined) continue;
      if (equippedWargear.indexOf(slug(option.name)) !== -1) {
        errors.push(where + 'group ' + cg.id + ' start ' + option.id + ' is also equipped');
      }
    }
    const replaced = cg.replaces || [];
    for (let r = 0; r < replaced.length; r += 1) {
      if (equippedWargear.indexOf(replaced[r]) === -1) errors.push(where + 'group ' + cg.id + ' replaces ' + replaced[r] + ' which is not equipped');
    }
  }
};

/** Every count a condition reads. */
const countsIn = (when: LimitWhen): LimitCount[] =>
  'count' in when ? [when.count] : ('all' in when ? when.all : when.any).flatMap(countsIn);

/** The ids a count names that the unit doesn't have, as words for the error. */
const unknownIn = (unit: Unit, count: LimitCount): string[] => {
  const groups = unit.modelGroups ?? {};
  const has = (id: string): boolean => Object.prototype.hasOwnProperty.call(groups, id);
  if (count.kind === 'models') {
    return (count.modelGroupIds ?? []).filter((id) => !has(id)).map((id) => 'model group ' + id);
  }
  if (count.kind === 'option') {
    return count.refs
      .filter((r) => !has(r.modelGroupId) || !groups[r.modelGroupId].availableOptions.some((o) => o.id === r.optionId))
      .map((r) => 'option ' + r.modelGroupId + '/' + r.optionId);
  }
  return count.refs
    .filter((r) => !has(r.modelGroupId) || !(groups[r.modelGroupId].wargearGroups ?? []).some((g) => g.id === r.groupId))
    .map((r) => 'choice group ' + r.modelGroupId + '/' + r.groupId);
};

/** A shared limit's count and limits for a mix of models; only for limits that count models alone. */
const modelLimitAt = (
  unit: Unit,
  shared: SharedLimit,
  composition: Record<string, number>
): { count: number; min: number | null; max: number | null } => {
  const env = limitEnvOf(unit, { composition, wargear: {} });
  return {
    count: shared.count.reduce((sum, c) => sum + countOf(c, env), 0),
    min: effectiveLimit(shared.min, shared.limitModifiers, 'min', env),
    max: effectiveLimit(shared.max, shared.limitModifiers, 'max', env),
  };
};

const countsModelsOnly = (shared: SharedLimit): boolean => shared.count.every((c) => c.kind === 'models');

/**
 * Whether a tier or a mix of models says all `modelLimitAt` reads: the limit counts models, and no
 * modifier depends on a picked option, which would be judged here as if nothing were picked.
 */
const readsModelsOnly = (shared: SharedLimit): boolean =>
  countsModelsOnly(shared) &&
  (shared.limitModifiers ?? []).every(
    (m) =>
      (m.when === undefined || countsIn(m.when).every((c) => c.kind === 'models')) &&
      (m.perCount === undefined || m.perCount.kind === 'models')
  );

const checkSharedLimits = (unit: Unit, where: string, errors: string[]): void => {
  const seen = new Set<string>();
  for (const shared of unit.sharedLimits ?? []) {
    const at = where + 'sharedLimit ' + shared.id;
    if (seen.has(shared.id)) errors.push(at + ': duplicate id');
    seen.add(shared.id);
    const counts = shared.count.concat(
      (shared.limitModifiers ?? []).flatMap((m) => [
        ...(m.when === undefined ? [] : countsIn(m.when)),
        ...(m.perCount === undefined ? [] : [m.perCount]),
      ])
    );
    for (const unknown of counts.flatMap((c) => unknownIn(unit, c))) {
      errors.push(at + ' names an unknown ' + unknown);
    }
    if (countsModelsOnly(shared) && !readsModelsOnly(shared)) {
      console.warn(where + 'sharedLimit ' + shared.id + ' not checked against sizes: it depends on picks');
    }
  }
};

/** The most mixes of models `checkPricedMixes` enumerates before it reports the unit instead. */
export const MAX_CHECKED_MIXES = 100_000;

/**
 * Where a unit has more than one price at a size, its price depends on which models it has, so
 * every mix its limits allow needs its own tier (`resolveModelGroupPoints` would otherwise charge another mix's price).
 */
const checkPricedMixes = (unit: Unit, where: string, errors: string[]): void => {
  const groups = Object.values(unit.modelGroups ?? {});
  const tiers = unit.pointTiers ?? [];
  const sizeOf = (composition: Record<string, number>): number =>
    Object.values(composition).reduce((sum, n) => sum + n, 0);
  const prices = new Map<number, Set<number>>();
  tiers.forEach((tier) => {
    if (tier.composition === null) return;
    const size = sizeOf(tier.composition);
    prices.set(size, (prices.get(size) ?? new Set<number>()).add(tier.points));
  });
  if (!Array.from(prices.values()).some((set) => set.size > 1)) return;
  const largest = Math.max(...Array.from(prices.keys()));
  // The sizes to try run from the groups' own minimums to their maximums, so a unit whose
  // smallest or largest tier is missing is still caught.
  const fewest = Math.max(1, groups.reduce((sum, g) => sum + g.minQuantity, 0));
  // The most models each group can ever have: its maximum, after every raise it lists.
  const most = groups.map((g) =>
    (g.limitModifiers ?? []).reduce((max, m) => {
      if (m.field !== 'max') return max;
      if (m.op === 'set') return Math.max(max, m.value);
      return m.value > 0 ? max + m.value * (m.perCount === undefined ? 1 : largest) : max;
    }, g.maxQuantity)
  );
  const sizes = most.reduce((sum, max) => sum + max, 0);
  if (most.reduce((product, max) => product * (max + 1), 1) > MAX_CHECKED_MIXES) {
    errors.push(where + 'priced mixes not checked: more than ' + String(MAX_CHECKED_MIXES) + ' to try');
    return;
  }
  const keyOf = (composition: Record<string, number>): string =>
    groups.map((g) => composition[g.id] ?? 0).join(',');
  const priced = new Set(tiers.map((tier) => keyOf(tier.composition ?? {})));
  const shared = (unit.sharedLimits ?? []).filter(readsModelsOnly);
  const legal = (composition: Record<string, number>): boolean =>
    groups.every((g) => {
      const { min, max } = modelBoundsAt(g, composition);
      return composition[g.id] >= min && composition[g.id] <= max;
    }) &&
    shared.every((limit) => {
      const { count, min, max } = modelLimitAt(unit, limit, composition);
      return (min === null || count >= min) && (max === null || count <= max);
    });
  const missing: string[] = [];
  const walk = (index: number, composition: Record<string, number>, total: number): void => {
    if (index === groups.length) {
      if (total >= fewest && !priced.has(keyOf(composition)) && legal(composition)) {
        missing.push(JSON.stringify(composition));
      }
      return;
    }
    for (let n = 0; n <= most[index] && total + n <= sizes; n += 1) {
      walk(index + 1, { ...composition, [groups[index].id]: n }, total + n);
    }
  };
  walk(0, {}, 0);
  if (missing.length > 0) {
    errors.push(where + String(missing.length) + ' legal mixes have no pointTier, first ' + missing[0]);
  }
};

/**
 * A unit priced by model type (`Unit.pointsByType`) is not tried mix by mix: a squad pays the
 * cheapest tier that holds it, so one tier must hold as many of every type as any other does.
 */
const checkPricedTypes = (unit: Unit, where: string, errors: string[]): void => {
  const groups = Object.values(unit.modelGroups ?? {});
  const perType = (composition: Record<string, number>): Map<string, number> => {
    const sums = new Map<string, number>();
    groups.forEach((g) => {
      const type = g.typeId ?? g.id;
      sums.set(type, (sums.get(type) ?? 0) + (composition[g.id] ?? 0));
    });
    return sums;
  };
  const tiers = (unit.pointTiers ?? []).map((tier) => perType(tier.composition ?? {}));
  const holdsEvery = tiers.some((top) =>
    tiers.every((other) => Array.from(other).every(([type, n]) => (top.get(type) ?? 0) >= n))
  );
  if (!holdsEvery) errors.push(where + 'pointsByType: no pointTier holds the most of every model type');
};

/** A `modelSwap` is the step between the unit's two make-ups: two tiers that differ by it alone. */
const checkModelSwap = (unit: Unit, where: string, errors: string[]): void => {
  const swap = unit.modelSwap;
  if (swap === undefined) return;
  const ids = Object.keys(unit.modelGroups ?? {});
  for (const id of [...Object.keys(swap.out), ...Object.keys(swap.in)]) {
    if (!ids.includes(id)) errors.push(where + 'modelSwap names an unknown model group ' + id);
  }
  const tiers = (unit.pointTiers ?? []).map((tier) => tier.composition ?? {});
  const leadsTo = (from: Record<string, number>, to: Record<string, number>): boolean =>
    ids.every((id) => (to[id] ?? 0) === (from[id] ?? 0) - (swap.out[id] ?? 0) + (swap.in[id] ?? 0));
  if (tiers.length !== 2 || !(leadsTo(tiers[0], tiers[1]) || leadsTo(tiers[1], tiers[0]))) {
    errors.push(where + 'modelSwap needs two pointTiers that differ exactly by it');
  }
};

const checkUnit = (unit: Unit, where: string, errors: string[], wrapperNames?: Set<string>): void => {
  checkPickReferences(unit, where, errors);
  checkSharedLimits(unit, where, errors);
  const groups = unit.modelGroups;
  if (groups === undefined || Object.keys(groups).length === 0) {
    errors.push(where + 'no modelGroups');
  } else {
    const ids = Object.keys(groups);
    for (let i = 0; i < ids.length; i += 1) {
      const g = groups[ids[i]];
      if (g.id !== ids[i]) errors.push(where + 'modelGroup key/id mismatch on ' + ids[i]);
      if (g.minQuantity > g.maxQuantity) {
        errors.push(where + 'modelGroup ' + g.id + ' min > max');
      }
      if (Array.isArray(g.availableOptions) && Array.isArray(g.equippedWargear)) {
        checkChoiceLayer(
          g.availableOptions,
          Array.isArray(g.wargearGroups) ? g.wargearGroups : [],
          g.equippedWargear,
          'modelGroup ' + g.id,
          where,
          errors,
          wrapperNames
        );
        for (const id of Object.keys(g.equippedCounts ?? {})) {
          if (g.equippedWargear.indexOf(id) === -1) {
            errors.push(where + 'equippedCounts ' + id + ' is not equipped');
          }
        }
        for (let e = 0; e < g.equippedWargear.length; e += 1) {
          if (g.wargearNames === undefined || g.wargearNames[g.equippedWargear[e]] === undefined) {
            errors.push(where + 'equipped ' + g.equippedWargear[e] + ' has no wargearNames entry');
          }
        }
      }
    }
  }
  if (unit.unitWargearGroups !== undefined || unit.unitWargearOptions !== undefined) {
    checkChoiceLayer(
      Array.isArray(unit.unitWargearOptions) ? unit.unitWargearOptions : [],
      Array.isArray(unit.unitWargearGroups) ? unit.unitWargearGroups : [],
      [],
      'unitWargear',
      where,
      errors,
      wrapperNames
    );
  }

  const tiers = unit.pointTiers;
  if (tiers === undefined || tiers.length === 0) {
    errors.push(where + 'no pointTiers');
  } else {
    for (let i = 0; i < tiers.length; i += 1) {
      if (typeof tiers[i].points !== 'number' || !Number.isFinite(tiers[i].points) || tiers[i].points <= 0) {
        errors.push(where + 'pointTier ' + String(i) + ' has non-positive/NaN points');
      }
      const composition = tiers[i].composition as Record<string, number>;
      const compKeys = Object.keys(composition);
      for (let k = 0; k < compKeys.length; k += 1) {
        if (groups === undefined || groups[compKeys[k]] === undefined) {
          errors.push(where + 'pointTier references unknown group ' + compKeys[k]);
        }
      }
      for (const shared of (unit.sharedLimits ?? []).filter(readsModelsOnly)) {
        const { count, min, max } = modelLimitAt(unit, shared, composition);
        if (max !== null && count > max) {
          errors.push(
            where + 'pointTier ' + String(i) + ' breaks sharedLimit ' + shared.id + ': ' +
              String(count) + ' models, at most ' + String(max)
          );
        }
        // Between a swap's two make-ups a minimum would refuse one of them.
        if (unit.modelSwap !== undefined && min !== null && count < min) {
          errors.push(
            where + 'pointTier ' + String(i) + ' breaks sharedLimit ' + shared.id + ': ' +
              String(count) + ' models, at least ' + String(min)
          );
        }
      }
      // A tier the unit's own limits don't allow would be a unit the app warns about.
      Object.values(groups ?? {}).forEach((group) => {
        const { min, max } = modelBoundsAt(group, composition);
        const count = composition[group.id] ?? 0;
        if (count < min || count > max) {
          errors.push(
            where + 'pointTier ' + String(i) + ' breaks the limits of ' + group.id + ': ' +
              String(count) + ' models, ' + String(min) + '-' + String(max) + ' allowed'
          );
        }
      });
    }
    if (unit.pointsByType === true) checkPricedTypes(unit, where, errors);
    else checkPricedMixes(unit, where, errors);
    checkModelSwap(unit, where, errors);
  }
};
