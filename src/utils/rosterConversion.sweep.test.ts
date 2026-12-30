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
import { createRealDataLoader, HAS_REAL_DATA } from './testRealData';
import { collectFindings, totalModelsOf } from './typeFindings';
import {
  calculateUnitPoints,
  createArmyUnit,
  moveModel,
  normalizeModelGroupComposition,
} from './unitUtils';
import { changeWargear, sameWargear } from './wargearSelection';

/** Datasheets a change of roster can refuse today. */
const CAN_BE_REFUSED = ['Chaos Terminators', 'Plague Marines'];
/** Out and back can bring a gun back on the other arm: both arms offer it under one name. */
const ROUND_TRIP_EXCEPTIONS = ['Helbrute'];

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

const picksOf = (unit: Unit): string =>
  canon([unit.wargear ?? {}, unit.unitWargear ?? {}, unit.selectedOptions ?? []]);

describe.skipIf(!HAS_REAL_DATA)('carrying every shared datasheet between rosters', () => {
  const found = {
    splitIds: [] as string[],
    broken: [] as string[],
    changedIdentical: [] as string[],
    lostOnReturn: new Map<string, string>(),
    refused: new Map<string, string>(),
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
          for (const { kind, unit } of configs) {
            const where = `${from.sheet.name} (${from.roster} to ${to.roster}, ${kind})`;
            const result = carry(unit, to);
            if (result.problem !== null) {
              found.refused.set(from.sheet.name, `${where}: ${result.problem}`);
              continue;
            }
            const next = result.unit;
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
            if (
              back.problem !== null ||
              back.removed.length > 0 ||
              picksOf(back.unit) !== picksOf(unit)
            ) {
              found.lostOnReturn.set(from.sheet.name, where);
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

  it('brings every pick back from a round trip that removed nothing', () => {
    const lost = Array.from(found.lostOnReturn).filter(
      ([name]) => !ROUND_TRIP_EXCEPTIONS.includes(name)
    );
    expect(lost).toEqual([]);
  });

  it('refuses only the datasheets known to differ that much', () => {
    const unknown = Array.from(found.refused).filter(([name]) => !CAN_BE_REFUSED.includes(name));
    expect(unknown).toEqual([]);
  });
});
