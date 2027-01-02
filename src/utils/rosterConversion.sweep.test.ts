/**
 * `rosterConversion.ts` over every datasheet that shares its name between 10th edition rosters,
 * once for each distinct pair of versions: a data update that adds a unit which can't be carried
 * over, or an item a round trip loses, fails here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { getEdition } from '../editions/registry';
import type { Unit } from '../types/army';
import { datasheetKey } from './factionChange';
import { carryUnit } from './rosterConversion';
import type { CarriedUnit } from './rosterConversion';
import { toStoredUnit } from './storedArmyHydration';
import { createRealDataLoader, findRealUnit, HAS_REAL_DATA } from './testRealData';
import { collectFindings, optionLabel, totalModelsOf } from './typeFindings';
import { effectiveUnitWargear } from './unitGear';
import {
  calculateUnitPoints,
  createArmyUnit,
  moveModel,
  normalizeModelGroupComposition,
} from './unitUtils';
import {
  changeWargear,
  derivedDefaults,
  effectiveWargear,
  equippedCopies,
  sameWargear,
} from './wargearSelection';

interface Refusal {
  route: string;
  /** Exactly which states of the unit the change refuses. */
  refuses: (composition: Record<string, number>) => boolean;
}

/**
 * What a change of roster refuses today: Chaos Terminators that are ten models, or hold more of a
 * loadout than the Emperor's Children squad may.
 */
const CAN_BE_REFUSED: Refusal[] = [
  {
    route: "Chaos Terminators | World Eaters -> Emperor's Children",
    refuses: (composition) => {
      const count = (id: string): number => composition[id] ?? 0;
      return (
        Object.values(composition).reduce((sum, n) => sum + n, 0) > 5 ||
        count('combi-bolter-chainfist') > 1 ||
        count('combi-bolter-power-fist') > 3 ||
        count('combi-weapon-chainfist') > 1 ||
        count('combi-weapon-power-fist') > 3 ||
        count('paired-accursed-weapons') > 1 ||
        count('heavy-weapon') > 1
      );
    },
  },
];

/** A Death Guard Helbrute's arms can change places on the way out and back. */
const HELBRUTE_ROUTES = ['Chaos Space Marines', 'Thousand Sons', 'World Eaters'].map(
  (to) => `Helbrute | Death Guard -> ${to}`
);

/**
 * The picks it comes back with. An item the other version holds on one arm only comes back on the
 * fist's, and a fist with a gun moves to the other arm for it. Where the fist was untouched, the
 * other version's standard launcher takes its place and is kept.
 */
const helbruteReturn = (unit: Unit): Unit['wargear'] => {
  const picks = Object.keys(unit.wargear?.helbrute ?? {});
  const fist = picks.find((id) => id.startsWith('replace-helbrute-fist-'));
  const oneArm = picks.find((id) =>
    /^replace-multi-melta-(power-scourge|helbrute-hammer|missile-launcher)$/.test(id)
  );
  if (oneArm !== undefined && (fist === undefined || fist.includes('-fist-with-'))) {
    const onFist = oneArm.replace('replace-multi-melta', 'replace-helbrute-fist');
    const other = fist?.replace('replace-helbrute-fist', 'replace-multi-melta');
    return {
      helbrute: other === undefined ? { [onFist]: 1 } : { [onFist]: 1, [other]: 1 },
    };
  }
  if (fist !== undefined) return unit.wargear;
  return { helbrute: { ...unit.wargear?.helbrute, 'replace-helbrute-fist-missile-launcher': 1 } };
};

/** The conversions that store a standard item as a pick (`name | from -> to: item`). */
const KEEPS_STANDARD: string[] = [
  ...['Daemonic Charioteer', 'Daemonic Herald', 'Immortal Champion'].flatMap((name) =>
    [
      ['Death Guard', 'plague'],
      ["Emperor's Children", 'excess'],
      ['Thousand Sons', 'change'],
      ['World Eaters', 'blood'],
    ].map(([from, god]) => `${name} [Crucible] | ${from} -> Chaos Daemons: daemon of ${god}`)
  ),
  ...['Chaos Space Marines', 'Thousand Sons', 'World Eaters'].map(
    (from) => `Helbrute | ${from} -> Death Guard: missile launcher`
  ),
];

interface Version {
  roster: string;
  sheet: Unit;
  /** The datasheet's content: equal for versions that don't differ. */
  content: string;
}

interface Config {
  kind: string;
  unit: Unit;
}

const canon = (value: unknown): string =>
  JSON.stringify(value, (_key, x: unknown) =>
    typeof x === 'object' && x !== null && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x
  );

const compositionOf = (unit: Unit): Record<string, number> =>
  normalizeModelGroupComposition(unit, unit.composition);

const priced = (unit: Unit): Unit => ({
  ...unit,
  totalPoints: calculateUnitPoints(unit, unit.selectedOptions),
});

/** The unit as added, at each priced size, and at each of those with every pair of groups filled. */
const sizesAndMixes = (sheet: Unit): { sizes: Unit[]; mixes: Unit[] } => {
  const base = createArmyUnit(sheet);
  const sizes = new Map<string, Unit>([[canon(compositionOf(base)), base]]);
  for (const tier of sheet.pointTiers ?? []) {
    if (tier.composition === null) continue;
    const composition = normalizeModelGroupComposition(sheet, tier.composition);
    sizes.set(canon(composition), priced({ ...base, composition }));
  }
  const groups = Object.values(sheet.modelGroups ?? {});
  const fill = (from: Record<string, number>, to: string): Record<string, number> => {
    let now = from;
    for (let i = 0; i < 30; i += 1) {
      const next = groups
        .map((g) => moveModel({ ...sheet, composition: now }, now, g.id, to))
        .find((moved) => moved !== now);
      if (next === undefined) break;
      now = next;
    }
    return now;
  };
  const mixes = new Map<string, Unit>();
  for (const at of Array.from(sizes.values())) {
    for (const first of groups) {
      for (const second of groups) {
        const composition = fill(fill(compositionOf(at), second.id), first.id);
        const key = canon(composition);
        if (!sizes.has(key) && !mixes.has(key)) mixes.set(key, priced({ ...at, composition }));
      }
    }
  }
  return { sizes: Array.from(sizes.values()), mixes: Array.from(mixes.values()) };
};

/** The base unit with each two of its options picked, one after the other. */
const pairsOf = (sheet: Unit): Config[] => {
  const at = createArmyUnit(sheet);
  const composition = compositionOf(at);
  const clicks = Object.values(sheet.modelGroups ?? {}).flatMap((group) =>
    group.availableOptions.map((option) => [group.id, option.id])
  );
  const click = (picks: Unit['wargear'], [groupId, optionId]: string[]): Unit['wargear'] => {
    const added = changeWargear(at, composition, picks, groupId, optionId, 'add');
    return added !== picks
      ? added
      : changeWargear(at, composition, picks, groupId, optionId, 'select');
  };
  const out = new Map<string, Config>();
  clicks.forEach((first, i) => {
    const one = click(at.wargear, first);
    for (const second of clicks.slice(i + 1)) {
      const two = click(one, second);
      if (two === one || two === at.wargear) continue;
      out.set(canon(two ?? {}), { kind: 'two picks', unit: priced({ ...at, wargear: two }) });
    }
  });
  return Array.from(out.values());
};

/** Whether a pick of `unit` has an id `sheet` lacks: two picks can then meet in one slot. */
const hasRenamedPick = (unit: Unit, sheet: Unit): boolean =>
  Object.entries(unit.wargear ?? {}).some(([groupId, picks]) =>
    Object.keys(picks).some(
      (id) => !sheet.modelGroups?.[groupId]?.availableOptions.some((option) => option.id === id)
    )
  );

/** The sizes and mixes, each single pick, filled picks, each unit item and each unit option. */
const configsOf = (sheet: Unit): Config[] => {
  const { sizes, mixes } = sizesAndMixes(sheet);
  const out: Config[] = [];
  const groups = Object.values(sheet.modelGroups ?? {});
  for (const at of sizes) {
    out.push({ kind: 'size', unit: at });
    const composition = compositionOf(at);
    let filled = at.wargear;
    for (const group of groups) {
      for (const option of group.availableOptions) {
        for (const action of ['select', 'add'] as const) {
          const picks = changeWargear(at, composition, at.wargear, group.id, option.id, action);
          if (picks !== at.wargear) {
            out.push({ kind: 'pick', unit: priced({ ...at, wargear: picks }) });
          }
        }
      }
    }
    for (let i = 0; i < 40; i += 1) {
      let moved = false;
      for (const group of groups) {
        for (const option of group.availableOptions) {
          const next = changeWargear(at, composition, filled, group.id, option.id, 'add');
          if (next !== filled && !sameWargear(next, filled)) {
            filled = next;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
    out.push({ kind: 'filled', unit: priced({ ...at, wargear: filled }) });
  }
  const base = sizes[0];
  for (const option of sheet.unitWargearOptions ?? []) {
    out.push({ kind: 'unit item', unit: priced({ ...base, unitWargear: { [option.id]: 1 } }) });
  }
  for (const option of sheet.options ?? []) {
    out.push({ kind: 'unit option', unit: priced({ ...base, selectedOptions: [option.id] }) });
  }
  mixes.forEach((unit) => out.push({ kind: 'mix', unit }));
  return out;
};

/** How many findings of each kind, a missing choice aside. */
const breaches = (unit: Unit): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const { kind } of collectFindings(unit, compositionOf(unit), unit.wargear)) {
    if (kind === 'choose' || kind === 'unitGearChoose') continue;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return counts;
};

/** The ids on `unit` that `sheet` doesn't have. */
const strayIds = (unit: Unit, sheet: Unit): string[] => {
  const groups = sheet.modelGroups ?? {};
  const has = (list: readonly { id: string }[] | undefined, id: string): boolean =>
    (list ?? []).some((entry) => entry.id === id);
  const stray = Object.keys(unit.composition ?? {}).filter((id) => !(id in groups));
  for (const [groupId, picks] of Object.entries(unit.wargear ?? {})) {
    stray.push(...Object.keys(picks).filter((id) => !has(groups[groupId]?.availableOptions, id)));
  }
  stray.push(
    ...Object.keys(unit.unitWargear ?? {}).filter((id) => !has(sheet.unitWargearOptions, id)),
    ...(unit.selectedOptions ?? []).filter((id) => !has(sheet.options, id))
  );
  return stray;
};

const choices = (unit: Unit): string => {
  const stored = toStoredUnit(unit);
  delete stored.roster;
  return canon({ ...stored, totalPoints: unit.totalPoints });
};

/** A name's parts in one order, as the rosters word one item differently. */
const itemKey = (name: string): string =>
  name
    .replace(/[‘’]/g, "'")
    .toLowerCase()
    .replace(/\btwo\b/g, '2')
    .replace(/-/g, ' ')
    .split(/\s*(?:,|\+|\band\b)\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .sort()
    .join('+');

type Bag = Map<string, number>;

const put = (bag: Bag, name: string, count: number): void => {
  if (count > 0) bag.set(itemKey(name), (bag.get(itemKey(name)) ?? 0) + count);
};

/** By item: the stored picks, all the models carry, and what they carry without a pick. */
const gearOf = (unit: Unit): { picked: Bag; held: Bag; standard: Bag; dead: string[] } => {
  const picked: Bag = new Map();
  const held: Bag = new Map();
  const standard: Bag = new Map();
  const dead: string[] = [];
  const composition = compositionOf(unit);
  const effective = effectiveWargear(unit, composition, unit.wargear);
  const derived = derivedDefaults(unit, composition, unit.wargear);
  for (const group of Object.values(unit.modelGroups ?? {})) {
    const models = composition[group.id] ?? 0;
    if (models <= 0) continue;
    const replaced = new Set((group.wargearGroups ?? []).flatMap((slot) => slot.replaces ?? []));
    for (const id of group.equippedWargear.filter((item) => !replaced.has(item))) {
      const name = group.wargearNames?.[id] ?? id.replace(/-/g, ' ');
      put(held, name, models * equippedCopies(group, id));
      put(standard, name, models * equippedCopies(group, id));
    }
    for (const option of group.availableOptions) {
      const stored = unit.wargear?.[group.id]?.[option.id] ?? 0;
      const carriedCount = effective[group.id]?.[option.id] ?? 0;
      put(picked, optionLabel(option), stored);
      put(held, optionLabel(option), carriedCount);
      put(standard, optionLabel(option), derived[group.id]?.[option.id] ?? 0);
      if (stored > carriedCount) dead.push(optionLabel(option));
    }
  }
  const unitHeld = effectiveUnitWargear(unit, unit.unitWargear);
  for (const option of unit.unitWargearOptions ?? []) {
    put(picked, optionLabel(option), unit.unitWargear?.[option.id] ?? 0);
    put(held, optionLabel(option), unitHeld[option.id] ?? 0);
  }
  return { picked, held, standard, dead };
};

/** Whether a slot of `next` could still take the item: not its default, and holding no pick. */
const hasOpenSlot = (next: Unit, key: string): boolean =>
  Object.values(next.modelGroups ?? {}).some((group) =>
    (group.wargearGroups ?? []).some((slot) => {
      const options = group.availableOptions.filter((option) => option.groupId === slot.id);
      return (
        !options.some((option) => next.wargear?.[group.id]?.[option.id]) &&
        options.some(
          (option) =>
            itemKey(optionLabel(option)) === key && !slot.defaultOptionIds.includes(option.id)
        )
      );
    })
  );

/** What a conversion lost without naming it, stored without effect, or mispriced. */
const gearFaults = (unit: Unit, next: Unit, sheet: Unit, removed: string[]): string[] => {
  const [before, after] = [gearOf(unit), gearOf(next)];
  const named = new Set(removed.map(itemKey));
  const faults = after.dead.map((name) => `stores ${name} without effect`);
  before.picked.forEach((count, key) => {
    if ((after.held.get(key) ?? 0) < count && !named.has(key)) faults.push(`lost pick ${key}`);
  });
  before.standard.forEach((_count, key) => {
    const lost = (after.held.get(key) ?? 0) < (before.held.get(key) ?? 0);
    if (lost && !named.has(key) && hasOpenSlot(next, key)) faults.push(`lost standard ${key}`);
  });
  for (const id of unit.selectedOptions ?? []) {
    const name = unit.options?.find((option) => option.id === id)?.name ?? id;
    if (!next.selectedOptions?.includes(id) && !removed.includes(name)) {
      faults.push(`lost option ${name}`);
    }
  }
  const fresh: Unit = {
    ...createArmyUnit(sheet),
    composition: next.composition,
    wargear: next.wargear,
    unitWargear: next.unitWargear,
    selectedOptions: next.selectedOptions,
  };
  if (calculateUnitPoints(fresh, fresh.selectedOptions) !== next.totalPoints) faults.push('price');
  return faults;
};

/** The items `next` stores a pick of though `unit` had picked none. */
const addedPicks = (unit: Unit, next: Unit): string[] => {
  const before = gearOf(unit).picked;
  return Array.from(gearOf(next).picked.keys()).filter((key) => !before.has(key));
};

/**
 * A [Crucible] character of Chaos Daemons with no allegiance picked comes back from a roster of
 * one god with that god's: the one difference a round trip may make for it.
 */
const gainsAllegiance = (unit: Unit, back: Unit, from: string): boolean => {
  if (from !== 'Chaos Daemons' || unit.crucible !== true) return false;
  const gods = (u: Unit): string[] =>
    Object.values(u.wargear ?? {}).flatMap((picks) =>
      Object.keys(picks).filter((id) => id.startsWith('god-'))
    );
  if (gods(unit).length > 0 || gods(back).length !== 1) return false;
  const wargear = Object.fromEntries(
    Object.entries(back.wargear ?? {})
      .map(([groupId, picks]) => [
        groupId,
        Object.fromEntries(Object.entries(picks).filter(([id]) => !id.startsWith('god-'))),
      ])
      .filter(([, picks]) => Object.keys(picks).length > 0)
  );
  return picksOf({ ...back, wargear }) === picksOf(unit);
};

const picksOf = (unit: Unit): string =>
  canon([unit.wargear ?? {}, unit.unitWargear ?? {}, unit.selectedOptions ?? []]);

describe.skipIf(!HAS_REAL_DATA)('the named cases of a change of roster', () => {
  const sheetIn = async (roster: string, id: string): Promise<Unit> =>
    findRealUnit(await createRealDataLoader().loadRoster(roster, '10th'), id);
  const carried = async (unit: Unit, roster: string): Promise<CarriedUnit> =>
    carryUnit(
      unit,
      await sheetIn(roster, unit.datasheetId ?? ''),
      { edition: '10th', roster },
      'otherDatasheets'
    );

  it('keeps or names both of a Death Guard Helbrute’s picks that meet in one slot', async () => {
    const wargear = {
      helbrute: {
        'replace-multi-melta-missile-launcher': 1,
        'replace-helbrute-fist-power-scourge': 1,
      },
    };
    const unit = priced({ ...createArmyUnit(await sheetIn('Death Guard', 'helbrute')), wargear });
    for (const roster of ['Chaos Space Marines', 'Thousand Sons', 'World Eaters']) {
      const result = await carried(unit, roster);
      expect(result.problem).toBeNull();
      expect(gearOf(result.unit).picked).toEqual(new Map([['power scourge', 1]]));
      expect(result.removed).toEqual(['Missile launcher']);
    }
  });

  it('does not refuse an over-limit Gladiator Reaper for a renamed slot', async () => {
    const sheet = await sheetIn('Space Marines', 'gladiator-reaper');
    for (const id of ['icarus-rocket-pod', 'ironhail-heavy-stubber']) {
      const unit = priced({
        ...createArmyUnit(sheet),
        wargear: { 'gladiator-reaper': { [id]: 2 } },
      });
      expect((await carried(unit, 'Black Templars')).problem).toBeNull();
    }
  });
});

describe.skipIf(!HAS_REAL_DATA)('carrying every shared datasheet between rosters', () => {
  const found = {
    splitIds: [] as string[],
    broken: [] as string[],
    changedIdentical: [] as string[],
    lostOnReturn: [] as string[],
    refused: [] as string[],
    faults: [] as string[],
    keptStandard: new Set<string>(),
  };
  let pairs = 0;
  let conversions = 0;

  beforeAll(async () => {
    const edition = getEdition('10th');
    const rosters = new Set([...edition.factions, ...Object.values(edition.subFactions).flat()]);
    const load = createRealDataLoader().loadRoster;
    const byName = new Map<string, Version[]>();
    const names = new Map<string, Set<string>>();
    for (const roster of Array.from(rosters)) {
      for (const sheet of await load(roster, '10th')) {
        const key = datasheetKey(sheet.name);
        names.set(sheet.id, (names.get(sheet.id) ?? new Set()).add(key));
        const content = canon({ ...sheet, faction: undefined });
        byName.set(key, [...(byName.get(key) ?? []), { roster, sheet, content }]);
      }
    }
    names.forEach((keys, id) => {
      if (keys.size > 1) found.splitIds.push(id);
    });

    const target = (roster: string) => ({ edition: '10th' as const, roster });
    const carry = (unit: Unit, to: Version): CarriedUnit => {
      conversions += 1;
      return carryUnit(unit, to.sheet, target(to.roster), 'otherDatasheets');
    };

    for (const versions of Array.from(byName.values())) {
      if (versions.length < 2) continue;
      const distinct = new Map<string, Version>();
      for (const version of versions) {
        if (!distinct.has(version.content)) distinct.set(version.content, version);
      }
      for (const from of Array.from(distinct.values())) {
        const held = versions.filter((v) => v.content === from.content).length;
        if (distinct.size === 1 && held < 2) continue;
        const configs = configsOf(from.sheet);
        const doubles = distinct.size > 1 ? pairsOf(from.sheet) : [];
        // The same version under another roster: only the roster may change.
        if (held > 1) {
          for (const { kind, unit } of configs) {
            const same = carry(unit, from);
            if (choices(same.unit) !== choices(unit) || same.removed.length > 0 || same.problem) {
              found.changedIdentical.push(`${from.sheet.name} (${from.roster}, ${kind})`);
            }
          }
        }
        for (const to of Array.from(distinct.values())) {
          if (to === from) continue;
          pairs += 1;
          const route = `${from.sheet.name} | ${from.roster} -> ${to.roster}`;
          const extra = doubles.filter(({ unit }) => hasRenamedPick(unit, to.sheet));
          for (const { kind, unit } of [...configs, ...extra]) {
            const where = `${route} (${kind}) ${picksOf(unit)}`;
            const result = carry(unit, to);
            const expected = CAN_BE_REFUSED.some(
              (r) => r.route === route && r.refuses(compositionOf(unit))
            );
            if (expected !== (result.problem !== null)) {
              found.refused.push(`${where}: ${result.problem ?? 'not refused'}`);
            }
            if (result.problem !== null) continue;
            const next = result.unit;
            gearFaults(unit, next, to.sheet, result.removed).forEach((fault) =>
              found.faults.push(`${where}: ${fault}`)
            );
            addedPicks(unit, next).forEach((key) => found.keptStandard.add(`${route}: ${key}`));
            if (
              totalModelsOf(next, compositionOf(next)) !== totalModelsOf(unit, compositionOf(unit))
            ) {
              found.broken.push(`${where}: model count`);
            }
            const had = breaches(unit);
            breaches(next).forEach((count, finding) => {
              if (count > (had.get(finding) ?? 0)) found.broken.push(`${where}: new ${finding}`);
            });
            const stray = strayIds(next, to.sheet);
            if (stray.length > 0) found.broken.push(`${where}: ids ${stray.join(', ')}`);
            if (next.roster !== to.roster) found.broken.push(`${where}: roster`);
            if (result.removed.length > 0) continue;
            const back = carry(next, from);
            const same =
              picksOf(back.unit) === picksOf(unit) ||
              gainsAllegiance(unit, back.unit, from.roster) ||
              (HELBRUTE_ROUTES.includes(route) &&
                picksOf(back.unit) === picksOf({ ...unit, wargear: helbruteReturn(unit) }));
            if (back.problem !== null || back.removed.length > 0 || !same) {
              found.lostOnReturn.push(`${where}: ${picksOf(back.unit)} ${back.removed.join()}`);
            }
          }
        }
      }
    }
    console.log(`${pairs} version pairs, ${conversions} conversions`);
  }, 120_000);

  it('has one datasheet name for every id', () => {
    expect(pairs).toBeGreaterThan(500);
    expect(found.splitIds).toEqual([]);
  });

  it('keeps the models, breaks no new limit and leaves only the new datasheet’s ids', () => {
    expect(found.broken.slice(0, 20)).toEqual([]);
  });

  it('changes nothing between identical versions', () => {
    expect(found.changedIdentical.slice(0, 20)).toEqual([]);
  });

  it('loses no pick or standard item without naming it, and prices as a fresh unit', () => {
    expect(found.faults.slice(0, 20)).toEqual([]);
  });

  it('stores a standard item as a pick only where that is known', () => {
    expect(Array.from(found.keptStandard).sort()).toEqual([...KEEPS_STANDARD].sort());
  });

  it('brings every pick back from a round trip that removed nothing', () => {
    expect(found.lostOnReturn.slice(0, 20)).toEqual([]);
  });

  it('refuses exactly the states known not to fit', () => {
    expect(found.refused.slice(0, 20)).toEqual([]);
  });
});
