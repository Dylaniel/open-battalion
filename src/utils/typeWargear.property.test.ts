import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

import type { SharedLimit, Unit } from '@/types/army';
import { findSharedBreaches } from './sharedLimits';
import {
  CHAMP,
  duel,
  onModels,
  onOptions,
  SPECIALS,
  squad,
  SUIT,
  suits,
  TROOPER,
  TUBE,
} from './testSharedUnit';
import { isSwapClick } from './testMakeupUnits';
import { findModelType, getModelTypes, isPlainMember } from './modelTypes';
import { sanitizeWargear } from './storedArmyShape';
import { unprintedMinimums } from './testRemovalOracle';
import {
  collectFindings,
  introducesUnpicked,
  introducesViolation,
  isDerivedShortfall,
} from './typeFindings';
import type { Finding } from './typeFindings';
import { collectUnitGearFindings, formatUnitGearWarning } from './unitGear';
import { buildItems, countItem, itemKeyOf } from './typeItems';
import type { ItemModel } from './typeItems';
import type { ItemEffect, TypeView } from './typeWargear';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
  getUnitTypeWarnings,
} from './unitTypeWargear';
import {
  applyModelGroupDelta,
  calculateUnitPoints,
  createArmyUnit,
  getUnitMinModels,
  getUnitModelCeiling,
  hasSizeRaisedMin,
  moveModel,
  normalizeModelGroupComposition,
} from './unitUtils';
import {
  changeWargear,
  dropImpossiblePicks,
  effectiveWargear,
  getWargearView,
  sameWargear,
} from './wargearSelection';
import type { WargearAction, WargearCounts } from './wargearSelection';
import { HAS_REAL_DATA, REAL_DATA_DIR } from './testRealData';

/**
 * The property test of design 8.00 section 3.5: over every real unit (all of `factions-v3`), a
 * seeded random walk of type actions with the invariants checked after every step. About half
 * the units start from a state reached by a few per-group clicks (an "old save",
 * which may already carry warnings); the others from the default state. Three in four steps
 * pick among the clicks the view says are enabled, the rest among all clicks, so refusals stay
 * tested. Every refused or bundled item click in a type of up to four members is also searched by brute
 * force for a legal state the greedy provider search missed (design section 11).
 * Deterministic: the seed is the unit's file, id and position.
 */

const DATA = REAL_DATA_DIR;
/** Steps of a walk; units with a type of several loadouts get more, and visit those types more. */
const STEPS_PER_UNIT = 18;
const STEPS_MULTI = 28;
const STEPS_MANY = 40;
/** Share of live steps that leave out the header clicks, to reach states with several variants. */
const SKIP_HEADER = 0.85;
const MULTI_SHARE = 0.8;
/** Share of steps that pick among the enabled clicks. */
const LIVE_SHARE = 0.75;
/** Share of the refused item "+" that get the brute-force search (1 = all of them). */
const SEARCH_SHARE = 1;
/** Candidate states tried per search at most. */
const SEARCH_CAP = 4000;

/** mulberry32: a small seeded generator. */
const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Every finding in the unit's state. */
const findingsOf = (unit: Unit): Finding[] =>
  collectFindings(unit, normalizeModelGroupComposition(unit, unit.composition), unit.wargear);

/**
 * How far each limit finding is past its limit (or below its minimum), by its kind and ids. A
 * model group's counts, a choice group's, an option's, a unit-wide cap's and a shared limit's:
 * not the whole unit's size, a missing required model or unit-level gear. This is the walk's own
 * judge, apart from the click's (`introducesViolation`).
 */
const excessOf = (findings: Finding[]): Record<string, number> => {
  const excess: Record<string, number> = {};
  findings.forEach((f) => {
    switch (f.kind) {
      case 'modelsOver':
        excess[`${f.kind}|${f.groupId}`] = f.count - f.limit;
        break;
      case 'modelsUnder':
        excess[`${f.kind}|${f.groupId}`] = f.limit - f.count;
        break;
      case 'groupOver':
        excess[`${f.kind}|${f.groupId}|${f.choiceGroupId}`] = f.total - f.limit;
        break;
      case 'optionOver':
        excess[`${f.kind}|${f.groupId}|${f.optionId}`] = f.count - f.limit;
        break;
      case 'unitOptionOver':
        excess[`${f.kind}|${f.optionId}`] = f.count - f.limit;
        break;
      case 'sharedOver':
        excess[`${f.kind}|${f.limitId}`] = f.count - f.limit;
        break;
      case 'sharedUnder':
        excess[`${f.kind}|${f.limitId}`] = f.limit - f.count;
        break;
    }
  });
  return excess;
};

/** The first limit that is newly violated or further violated than before, or undefined. */
const worsened = (before: Finding[], after: Finding[]): string | undefined => {
  const was = excessOf(before);
  const now = excessOf(after);
  return Object.keys(now).find((key) => now[key] > 0 && now[key] > (was[key] ?? 0));
};

/**
 * The one limit a click may make worse (task 21.24, design decision 5). The Yaegir Theyn has to
 * carry what its squad carries and can only be re-armed after the squad is, so a squad model that
 * changes weapons puts the Theyn's weapon over its limit until then. Named here, not asked of the
 * engine: any other unit, group or click that makes a limit worse still fails.
 */
const isTheynWeapon = (f: Finding): boolean =>
  f.kind === 'optionOver' &&
  f.groupId === 'yaegir-theyn' &&
  (f.optionId === 'weapon-bolt-shotgun' || f.optionId === 'weapon-bolt-revolver-and-plasma-knife');

/**
 * The other click that may take an item away on a "+" (task 21.24, design 4.3): a default that is
 * traded for the other default of its group names it on the button. Named here, by unit and item:
 * any other unit or item whose "+" takes something away still fails.
 */
const TRADED_WEAPONS: Record<string, readonly string[]> = {
  'Crisis Fireknife Battlesuits': ['plasma rifle', 'missile pod'],
  'Crisis Starscythe Battlesuits': ['burst cannon', 't au flamer'],
  'XV9 Hazard Battlesuits [Legends]': ['fusion cascade', 'twin hazard burst cannon'],
};

/** Unpicked required choices, by model group and choice group. */
const missingOf = (findings: Finding[]): Record<string, number> => {
  const missing: Record<string, number> = {};
  findings.forEach((f) => {
    if (f.kind === 'choose') missing[`${f.groupId}|${f.choiceGroupId}`] = f.missing;
  });
  return missing;
};

/** The first choice that is newly unpicked or more unpicked than before, or undefined. */
const moreMissing = (before: Finding[], after: Finding[]): string | undefined => {
  const was = missingOf(before);
  const now = missingOf(after);
  return Object.keys(now).find((key) => now[key] > (was[key] ?? 0));
};

/** The count of each option and label item of a type in a unit's state (cheap: no click is run). */
const itemCountsOf = (unit: Unit, typeId: string): Record<string, number> => {
  const type = findModelType(unit, typeId);
  if (type === undefined) return {};
  const composition = normalizeModelGroupComposition(unit, unit.composition);
  const effective = effectiveWargear(unit, composition, unit.wargear);
  const result: Record<string, number> = {};
  buildItems(unit, type).forEach((item) => {
    result[`${item.itemClass}|${item.key}`] = countItem(item, composition, effective);
  });
  return result;
};

const totalOf = (unit: Unit): number =>
  Object.values(normalizeModelGroupComposition(unit, unit.composition)).reduce((a, b) => a + b, 0);

const typeTotals = (unit: Unit): Record<string, number> => {
  const composition = normalizeModelGroupComposition(unit, unit.composition);
  const totals: Record<string, number> = {};
  getModelTypes(unit).forEach((type) => {
    totals[type.id] = type.members.reduce((sum, m) => sum + composition[m.id], 0);
  });
  return totals;
};

type SearchKind = 'refusedAdd' | 'bundledAdd' | 'refusedRemove' | 'bundledRemove';

interface Coverage {
  units: number;
  oldSaveStarts: number;
  steps: number;
  live: number;
  refused: number;
  accepted: number;
  header: number;
  item: number;
  oneModel: number;
  /** Steps on a type with two or more loadout groups. */
  multiSteps: number;
  /** Steps from a state where two or more members besides the first carry models. */
  variantSteps: number;
  itemAdds: number;
  itemRemoves: number;
  /** Accepted item "+" that changed the picks of two or more groups (a re-homed pick). */
  rehomed: number;
  /** Accepted item or header clicks that brought other items along (the bundle fallback). */
  bundledClicks: number;
  /** Accepted item or header clicks that were clean (nothing else changed). */
  cleanClicks: number;
  /** Distinct (unit, type) pairs that needed the bundle in the walks. */
  bundledTypes: number;
  /** The brute-force search by click kind: clicks searched, loose finds, strict misses (failures). */
  search: Record<SearchKind, { searched: number; loose: number; misses: number }>;
  searchCandidates: number;
  searchTruncated: number;
  skipped: string[];
}

// ---------------------------------------------------------------------------
// The brute-force search for what the greedy provider search could miss
// ---------------------------------------------------------------------------

const keyOfState = (composition: Record<string, number>): string =>
  JSON.stringify(
    Object.keys(composition)
      .sort()
      .map((k) => [k, composition[k]])
  );

interface SearchResult {
  candidates: number;
  truncated: boolean;
  loose: string | undefined;
  strict: string | undefined;
}

/**
 * Every state reachable from the unit's by at most two model moves inside the type (each move
 * judged by `moveModel`), with the picks of the members involved set or cleared (current picks,
 * none, the item's own options added or alone, one held pick removed), where the item has one
 * more copy and the same judge passes. A loose miss is any such state; a strict miss is one
 * with exactly one more copy and no other option or label item losing a copy.
 */
const searchForMiss = (
  unit: Unit,
  typeId: string,
  itemKey: string,
  direction: 1 | -1,
  mode: 'refused' | 'bundled'
): SearchResult => {
  const result: SearchResult = {
    candidates: 0,
    truncated: false,
    loose: undefined,
    strict: undefined,
  };
  const type = findModelType(unit, typeId);
  if (type === undefined) return result;
  const items: ItemModel[] = buildItems(unit, type);
  const item = items.find((i) => i.key === itemKey);
  if (item === undefined) return result;

  const comp0 = normalizeModelGroupComposition(unit, unit.composition);
  // The click prunes the picks on the type's empty members first; so does the baseline.
  let picks0: WargearCounts | undefined = unit.wargear;
  if (picks0 !== undefined) {
    const kept: WargearCounts = {};
    const all = picks0;
    Object.keys(all).forEach((id) => {
      const stale = type.members.some((m) => m.id === id && comp0[m.id] === 0);
      if (!stale) kept[id] = all[id];
    });
    picks0 = Object.keys(kept).length > 0 ? kept : undefined;
  }
  const effective0 = effectiveWargear(unit, comp0, picks0);
  const before = collectFindings(unit, comp0, picks0, effective0);
  const count0 = countItem(item, comp0, effective0);
  const others0 = items.map((i) => countItem(i, comp0, effective0));

  // Compositions by at most two moves.
  const comps = new Map<string, Record<string, number>>();
  comps.set(keyOfState(comp0), comp0);
  let frontier: Record<string, number>[] = [comp0];
  for (let round = 0; round < 2; round += 1) {
    const next: Record<string, number>[] = [];
    frontier.forEach((comp) => {
      type.members.forEach((from) => {
        type.members.forEach((to) => {
          if (from === to) return;
          const moved = moveModel(
            { ...unit, composition: comp, wargear: picks0 },
            comp,
            from.id,
            to.id
          );
          if (moved === comp) return;
          const key = keyOfState(moved);
          if (comps.has(key)) return;
          comps.set(key, moved);
          next.push(moved);
        });
      });
    });
    frontier = next;
  }

  const providers = item.options.map((o) => o.member);
  const compList: Record<string, number>[] = [];
  comps.forEach((c) => compList.push(c));

  for (let ci = 0; ci < compList.length; ci += 1) {
    const comp = compList[ci];
    const involved = type.members.filter(
      (m) => comp[m.id] !== comp0[m.id] || providers.indexOf(m) >= 0
    );
    // Candidate pick maps per involved member.
    const options: Record<string, number>[][] = involved.map((m) => {
      const cur: Record<string, number> = { ...(picks0?.[m.id] ?? {}) };
      const seen = new Set<string>();
      const out: Record<string, number>[] = [];
      const add = (map: Record<string, number>): void => {
        const clean: Record<string, number> = {};
        Object.keys(map).forEach((k) => {
          if (map[k] > 0) clean[k] = map[k];
        });
        const key = JSON.stringify(
          Object.keys(clean)
            .sort()
            .map((k) => [k, clean[k]])
        );
        if (!seen.has(key)) {
          seen.add(key);
          out.push(clean);
        }
      };
      add(cur);
      add({});
      item.options
        .filter((o) => o.member === m)
        .forEach(({ option }) => {
          add({ ...cur, [option.id]: (cur[option.id] ?? 0) + 1 });
          add({ [option.id]: 1 });
        });
      Object.keys(cur).forEach((id) => add({ ...cur, [id]: cur[id] - 1 }));
      return out;
    });
    const index: number[] = involved.map(() => 0);
    for (;;) {
      result.candidates += 1;
      if (result.candidates > SEARCH_CAP) {
        result.truncated = true;
        return result;
      }
      const picks: WargearCounts = { ...(picks0 ?? {}) };
      involved.forEach((m, i) => {
        const map = options[i][index[i]];
        if (Object.keys(map).length > 0) picks[m.id] = map;
        else delete picks[m.id];
      });
      const pickState = Object.keys(picks).length > 0 ? picks : undefined;
      const effective = effectiveWargear(unit, comp, pickState);
      const now = countItem(item, comp, effective);
      if (direction > 0 ? now > count0 : now < count0) {
        const after = collectFindings(unit, comp, pickState, effective);
        if (!introducesViolation(before, after) && !introducesUnpicked(before, after)) {
          const description = `${JSON.stringify(comp)} ${JSON.stringify(pickState)}`;
          if (result.loose === undefined) result.loose = description;
          // A clean state: the item moved by exactly one and, for a bundled click or a refused
          // "-", no other option or label item changed; for a refused "+" none lost a copy.
          const cleanOthers = items.every((other, k) => {
            if (other === item || (other.itemClass !== 'option' && other.itemClass !== 'label')) {
              return true;
            }
            const n = countItem(other, comp, effective);
            return mode === 'bundled' || direction < 0 ? n === others0[k] : n >= others0[k];
          });
          if (result.strict === undefined && now === count0 + direction && cleanOthers) {
            result.strict = description;
          }
        }
      }
      // Next combination.
      let pos = involved.length - 1;
      while (pos >= 0) {
        index[pos] += 1;
        if (index[pos] < options[pos].length) break;
        index[pos] = 0;
        pos -= 1;
      }
      if (pos < 0) break;
    }
  }
  return result;
};

// ---------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------

interface Click {
  kind: 'header' | 'item' | 'oneModel';
  flag: boolean;
  what: string;
  delta: number;
  itemKey?: string;
  action?: string;
  optionId?: string;
  /** What the view said this click does to the type's other option and label items. */
  effects: ItemEffect[];
  run: () => Unit;
}

const clicksOf = (unit: Unit, view: TypeView): Click[] => {
  const clicks: Click[] = [];
  [1, -1].forEach((delta) =>
    clicks.push({
      kind: 'header',
      flag: delta > 0 ? view.canIncrease : view.canDecrease,
      what: `header ${delta}`,
      delta,
      effects: delta > 0 ? view.increaseEffects : view.decreaseEffects,
      run: () => applyTypeCountChange(unit, view.id, delta),
    })
  );
  if (view.groups !== undefined) {
    view.groups.forEach((group) =>
      group.options.forEach((option) => {
        const actions = group.kind === 'select' ? ['select', 'remove'] : ['add', 'remove'];
        actions.forEach((action) =>
          clicks.push({
            kind: 'oneModel',
            flag: action === 'remove' ? option.canRemove : option.canAdd,
            what: `${action} ${option.id}`,
            delta: 0,
            effects: [],
            action,
            optionId: option.id,
            run: () =>
              applyTypeWargearChange(
                unit,
                view.id,
                option.id,
                action as 'add' | 'remove' | 'select'
              ),
          })
        );
      })
    );
  } else {
    view.items.forEach((item) =>
      (['add', 'remove'] as const).forEach((action) =>
        clicks.push({
          kind: 'item',
          flag: action === 'add' ? item.canAdd : item.canRemove,
          what: `${action} ${item.key}`,
          delta: 0,
          effects: action === 'add' ? item.addEffects : item.removeEffects,
          itemKey: item.key,
          action,
          run: () => applyTypeItemChange(unit, view.id, item.key, action),
        })
      )
    );
  }
  return clicks;
};

/** The per-group view of the unit's own (normalised) composition and picks. */
const groupViews = (unit: Unit) =>
  getWargearView(unit, normalizeModelGroupComposition(unit, unit.composition), unit.wargear);

/** The unit after one click on a model group's choice (`changeWargear`), repriced. */
const changeGroup = (
  unit: Unit,
  modelGroupId: string,
  optionId: string,
  action: WargearAction
): Unit => {
  const composition = normalizeModelGroupComposition(unit, unit.composition);
  const next = changeWargear(unit, composition, unit.wargear, modelGroupId, optionId, action);
  if (sameWargear(next, unit.wargear)) return unit;
  const updated: Unit = { ...unit };
  if (next === undefined) delete updated.wargear;
  else updated.wargear = next;
  updated.totalPoints = calculateUnitPoints(updated, updated.selectedOptions);
  return updated;
};

/** A state reached by a few per-group clicks, as a saved army may hold it. */
const oldSaveState = (sheet: Unit, random: () => number): Unit => {
  let unit = createArmyUnit(sheet);
  const groups = Object.values(sheet.modelGroups ?? {});
  const actions = 2 + Math.floor(random() * 6);
  for (let i = 0; i < actions; i += 1) {
    if (random() < 0.5) {
      const group = groups[Math.floor(random() * groups.length)];
      const composition = applyModelGroupDelta(unit, group, random() < 0.5 ? 1 : -1);
      const updated: Unit = { ...unit, composition };
      updated.totalPoints = calculateUnitPoints(updated, updated.selectedOptions);
      unit = updated;
    } else {
      const views = groupViews(unit).filter((v) => v.models > 0 && v.groups.length > 0);
      if (views.length === 0) continue;
      const view = views[Math.floor(random() * views.length)];
      const group = view.groups[Math.floor(random() * view.groups.length)];
      if (group.options.length === 0) continue;
      const option = group.options[Math.floor(random() * group.options.length)];
      const action =
        group.kind === 'select'
          ? random() < 0.8
            ? 'select'
            : 'remove'
          : random() < 0.7
            ? 'add'
            : 'remove';
      unit = changeGroup(unit, view.id, option.id, action);
    }
  }
  return unit;
};

/**
 * No data carries shared limits yet (task 21.11), so made-up units are walked for them: no click
 * may take a shared maximum further over, from a fresh unit or from one saved outside a limit.
 */
describe('type actions over made-up units with shared limits (random walks)', () => {
  it('never creates or worsens a shared over, and offers only clicks that change the unit', () => {
    const atTen = { count: { kind: 'models' }, op: 'atLeast', value: 10 } as const;
    const stepped = (limit: SharedLimit, field: 'min' | 'max', value: number): SharedLimit => ({
      ...limit,
      limitModifiers: [{ field, op: 'set', value, when: atTen }],
    });
    const sheets: Unit[] = [
      squad([
        stepped(onOptions('specials', 'Flamer / Melta', SPECIALS, { max: 1 }), 'max', 3),
        onModels('tubes', 'Tube', [TUBE], { max: 2 }),
        stepped(onModels('need', 'Tube', [TUBE], { min: 0 }), 'min', 1),
        onOptions('rifles', 'Rifle', [`${TROOPER}:rifle`, `${TUBE}:rifle`], { max: 12 }),
      ]),
      duel([
        onOptions(
          'fists',
          'Fist / Bomb / Flamer',
          [`${CHAMP}:fist`, `${CHAMP}:bomb`, `${TROOPER}:flamer`],
          {
            max: 2,
          }
        ),
      ]),
      suits([onOptions('cannons', 'Cannon', [`${SUIT}:cannon`], { max: 5 })]),
    ];
    const excess = (unit: Unit): Record<string, number> => {
      const composition = normalizeModelGroupComposition(unit, unit.composition);
      const effective = effectiveWargear(unit, composition, unit.wargear);
      return Object.fromEntries(
        findSharedBreaches(unit, { composition, wargear: effective })
          .filter((b) => b.kind === 'sharedOver')
          .map((b) => [b.limitId, b.count - b.limit])
      );
    };
    let accepted = 0;
    let refusedByShared = 0;
    let savedOver = 0;
    sheets.forEach((sheet) => {
      for (let walk = 0; walk < 60; walk += 1) {
        const random = rng(hash(`shared|${sheet.id}|${walk}`));
        const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)];
        const free: Unit = { ...sheet, sharedLimits: undefined };
        // Half the walks start as an army saved before the limit existed might.
        let unit: Unit = { ...createArmyUnit(sheet) };
        if (walk % 2 === 1) {
          const loose = oldSaveState(free, random);
          unit = { ...loose, sharedLimits: sheet.sharedLimits };
          if (Object.keys(excess(unit)).length > 0) savedOver += 1;
        }
        const typeIds = getModelTypes(sheet).map((t) => t.id);
        for (let step = 0; step < 40; step += 1) {
          const view = getUnitTypeView(unit, pick(typeIds))[0];
          if (view.increaseBlockedBy !== undefined || view.decreaseBlockedBy !== undefined) {
            refusedByShared += 1;
          }
          const click = pick(clicksOf(unit, view));
          const after = click.run();
          expect(after !== unit, `${sheet.id} ${click.what} on ${view.id}`).toBe(click.flag);
          if (after === unit) continue;
          accepted += 1;
          const was = excess(unit);
          Object.entries(excess(after)).forEach(([id, over]) => {
            expect(over, `${sheet.id} ${click.what} on ${view.id}: ${id}`).toBeLessThanOrEqual(
              was[id] ?? 0
            );
          });
          unit = after;
        }
      }
    });
    expect(accepted).toBeGreaterThan(1500);
    expect(refusedByShared).toBeGreaterThan(50);
    expect(savedOver).toBeGreaterThan(10);
  }, 120_000);
});

describe.runIf(HAS_REAL_DATA)('type actions over every real unit (random walks)', () => {
  it('keeps every invariant of the type layer for all units of factions-v3', () => {
    const coverage: Coverage = {
      units: 0,
      oldSaveStarts: 0,
      steps: 0,
      live: 0,
      refused: 0,
      accepted: 0,
      header: 0,
      item: 0,
      oneModel: 0,
      multiSteps: 0,
      variantSteps: 0,
      itemAdds: 0,
      itemRemoves: 0,
      rehomed: 0,
      bundledClicks: 0,
      cleanClicks: 0,
      bundledTypes: 0,
      search: {
        refusedAdd: { searched: 0, loose: 0, misses: 0 },
        bundledAdd: { searched: 0, loose: 0, misses: 0 },
        refusedRemove: { searched: 0, loose: 0, misses: 0 },
        bundledRemove: { searched: 0, loose: 0, misses: 0 },
      },
      searchCandidates: 0,
      searchTruncated: 0,
      skipped: [],
    };
    const failures: string[] = [];
    const bundled = new Set<string>();
    let theynExempted = 0;
    const tradeExempted = new Set<string>();
    const fail = (unit: Unit, step: number, what: string): void => {
      if (failures.length < 20) failures.push(`${unit.faction}/${unit.id} step ${step}: ${what}`);
    };

    readdirSync(DATA)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .forEach((file) => {
        const list = JSON.parse(readFileSync(join(DATA, file), 'utf8')) as Unit[];
        list.forEach((sheet, index) => {
          if (sheet.modelGroups === undefined) {
            coverage.skipped.push(`${file}/${sheet.id}: no modelGroups`);
            return;
          }
          coverage.units += 1;
          const random = rng(hash(`${file}|${sheet.id}|${index}`));
          const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)];
          let unit = createArmyUnit(sheet);
          if (random() < 0.5) {
            unit = oldSaveState(sheet, random);
            coverage.oldSaveStarts += 1;
          }
          const min = getUnitMinModels(unit);
          const ceiling = getUnitModelCeiling(unit);
          const types = getModelTypes(unit);
          const typeIds = types.map((t) => t.id);
          const multiIds = types.filter((t) => t.members.length >= 2).map((t) => t.id);
          const manyMembers = types.some((t) => t.members.length >= 3);
          const steps = manyMembers
            ? STEPS_MANY
            : multiIds.length > 0
              ? STEPS_MULTI
              : STEPS_PER_UNIT;

          for (let step = 1; step <= steps; step += 1) {
            const typeId =
              multiIds.length > 0 && random() < MULTI_SHARE ? pick(multiIds) : pick(typeIds);
            const view = getUnitTypeView(unit, typeId)[0];
            const clicks = clicksOf(unit, view);
            const live0 = clicks.filter((c) => c.flag);
            const noHeader = live0.filter((c) => c.kind !== 'header');
            const enabled = noHeader.length > 0 && random() < SKIP_HEADER ? noHeader : live0;
            const live = enabled.length > 0 && random() < LIVE_SHARE;
            const click = pick(live ? enabled : clicks);
            const before = unit;
            const beforeTotals = typeTotals(unit);
            const beforeFindings = findingsOf(before);
            const beforeItems = click.kind === 'oneModel' ? {} : itemCountsOf(before, view.id);
            const clickedItem = view.items.find((i) => i.key === click.itemKey);
            if (
              click.kind === 'item' &&
              view.memberIds.length <= 4 &&
              (clickedItem?.itemClass === 'option' || clickedItem?.itemClass === 'label') &&
              (!click.flag || click.effects.length > 0) &&
              random() < SEARCH_SHARE
            ) {
              const mode = click.flag ? 'bundled' : 'refused';
              const direction = click.action === 'add' ? 1 : -1;
              const found = searchForMiss(unit, view.id, click.itemKey as string, direction, mode);
              const bucket = coverage.search[`${mode}${direction > 0 ? 'Add' : 'Remove'}`];
              bucket.searched += 1;
              coverage.searchCandidates += found.candidates;
              if (found.truncated) coverage.searchTruncated += 1;
              if (found.loose !== undefined) bucket.loose += 1;
              if (found.strict !== undefined) {
                bucket.misses += 1;
                fail(
                  unit,
                  step,
                  `greedy miss (${mode}): ${click.what} from ${JSON.stringify(unit.composition)} ${JSON.stringify(unit.wargear)} is reachable at ${found.strict}`
                );
              }
            }
            const after = click.run();
            coverage.steps += 1;
            if (view.memberIds.length >= 2) coverage.multiSteps += 1;
            if (
              view.memberIds.slice(1).filter((id) => (before.composition?.[id] ?? 0) > 0).length >=
              2
            ) {
              coverage.variantSteps += 1;
            }
            if (live) coverage.live += 1;
            coverage[click.kind] += 1;
            const changed = after !== before;
            if (changed !== click.flag) {
              fail(unit, step, `${click.kind}: flag ${click.flag} but changed ${changed}`);
            }
            if (!changed) {
              coverage.refused += 1;
              continue;
            }
            coverage.accepted += 1;
            unit = after;
            if (click.kind !== 'oneModel') {
              // The clicked item moved by exactly one; every other option and label item moved exactly
              // as the view said beforehand (the side effects are all listed, and only those). A
              // header "-" says its losses as the line after it does, from any type (task 21.93), so
              // a leaving model's standard gear is in neither.
              const down = click.kind === 'header' && click.delta < 0;
              if (down) {
                let told: string[] = [];
                applyTypeCountChange(before, view.id, -1, (a, b) => (told = [...a, ...b]));
                const names = told.map(itemKeyOf).sort();
                const hinted = click.effects
                  // A swap's model lines are no weapons; they are checked below.
                  .filter((e) => e.delta < 0 && !e.key.startsWith('model:'))
                  .map((e) => e.key)
                  .sort();
                if (JSON.stringify(names) !== JSON.stringify(hinted)) {
                  fail(
                    unit,
                    step,
                    `${click.what}: the line says ${names}, the view said ${hinted}`
                  );
                }
              }
              const afterItems = itemCountsOf(unit, view.id);
              const said: Record<string, number> = {};
              click.effects.forEach((e) => {
                said[e.key] = e.delta;
              });
              Object.keys(afterItems).forEach((k) => {
                const [itemClass, key] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
                const d = afterItems[k] - (beforeItems[k] ?? 0);
                if (click.kind === 'item' && key === click.itemKey) {
                  if (d !== (click.action === 'add' ? 1 : -1))
                    fail(unit, step, `${click.what} changed it by ${d}`);
                } else if (itemClass === 'option' || itemClass === 'label') {
                  if (down && (d < 0 || (said[key] ?? 0) < 0)) return;
                  if (d !== (said[key] ?? 0))
                    fail(
                      unit,
                      step,
                      `${click.what}: ${key} changed by ${d}, the view said ${said[key] ?? 0}`
                    );
                }
              });
              if (click.kind === 'item' && click.action === 'add') {
                // A "+" only ever brings items along (a "-" may also give a model back its
                // base equipment, so its effects have no fixed sign).
                const traded = TRADED_WEAPONS[sheet.name] ?? [];
                click.effects.forEach((e) => {
                  if (
                    e.delta < 0 &&
                    traded.includes(e.key) &&
                    traded.includes(click.itemKey ?? '')
                  ) {
                    tradeExempted.add(sheet.name);
                    return;
                  }
                  if (e.delta <= 0)
                    fail(unit, step, `${click.what}: effect ${e.key} ${e.delta} is not positive`);
                });
              }
              if (click.effects.length > 0) {
                coverage.bundledClicks += 1;
                bundled.add(`${file}/${sheet.id}/${view.id}`);
              } else coverage.cleanClicks += 1;
            }
            if (click.kind === 'item')
              coverage[click.action === 'add' ? 'itemAdds' : 'itemRemoves'] += 1;
            if (click.kind === 'item' && click.action === 'add') {
              const ids = Object.keys(unit.modelGroups ?? {}).filter(
                (id) => JSON.stringify(unit.wargear?.[id]) !== JSON.stringify(before.wargear?.[id])
              );
              if (ids.length >= 2) coverage.rehomed += 1;
            }

            // The stored state is still what the engine accepts.
            const normal = normalizeModelGroupComposition(unit, unit.composition);
            if (JSON.stringify(normal) !== JSON.stringify(unit.composition)) {
              fail(unit, step, `composition not normal: ${JSON.stringify(unit.composition)}`);
            }
            if (unit.wargear !== undefined) {
              const cleaned = sanitizeWargear(unit.wargear);
              if (JSON.stringify(cleaned.wargear) !== JSON.stringify(unit.wargear)) {
                fail(unit, step, 'stored picks not clean');
              }
              if (Object.keys(unit.wargear).length === 0) fail(unit, step, 'empty wargear kept');
            }
            const total = totalOf(unit);
            if (total < min || (ceiling !== undefined && total > ceiling)) {
              fail(unit, step, `total ${total} outside ${min}..${ceiling}`);
            }
            if (unit.totalPoints !== calculateUnitPoints(unit, unit.selectedOptions)) {
              fail(unit, step, 'totalPoints is not the calculated price');
            }

            const afterTotals = typeTotals(unit);
            if (click.kind !== 'header') {
              if (JSON.stringify(afterTotals) !== JSON.stringify(beforeTotals)) {
                fail(unit, step, `${click.kind} changed a type total`);
              }
              // A [Crucible] character's picks have prices of their own (task 20.20), as has a paid
              // item (`wargearPoints`; the price itself is checked above).
              if (
                !sheet.crucible &&
                !sheet.wargearPoints &&
                unit.totalPoints !== before.totalPoints
              )
                fail(unit, step, 'price changed');
            } else if (sheet.modelSwap !== undefined) {
              // A header click on a unit with two make-ups swaps between them (task 21.97), and
              // the hint names each type's change beyond the click's own step.
              const delta = click.delta as number;
              if (!isSwapClick(before, unit, view.id, delta)) {
                fail(unit, step, `header on ${view.id} is not the swap`);
              }
              const moved = Object.keys(beforeTotals)
                .map((id) => [
                  `model:${id}`,
                  afterTotals[id] - beforeTotals[id] - (id === view.id ? delta : 0),
                ])
                .filter(([, d]) => d !== 0);
              const hinted = click.effects
                .filter((e) => e.key.startsWith('model:'))
                .map((e) => [e.key, e.delta]);
              if (JSON.stringify(hinted.sort()) !== JSON.stringify(moved.sort())) {
                fail(
                  unit,
                  step,
                  `swap hint ${JSON.stringify(hinted)}, moved ${JSON.stringify(moved)}`
                );
              }
            } else {
              Object.keys(beforeTotals).forEach((id) => {
                const d = afterTotals[id] - beforeTotals[id];
                if (id === view.id ? d !== click.delta : d !== 0) {
                  fail(unit, step, `header on ${view.id}: type ${id} changed by ${d}`);
                }
              });
            }

            const afterFindings = findingsOf(unit);
            if (click.kind === 'oneModel') {
              // A one-model click is exactly the per-group click on that group; cascades are warned.
              const old = changeGroup(
                before,
                view.memberIds[0],
                click.optionId as string,
                click.action as 'add' | 'remove' | 'select'
              );
              // A click on the unit screen also takes off the picks it made impossible (task 20.20).
              const kept = dropImpossiblePicks(
                old,
                unit.composition!,
                before.wargear,
                old.wargear
              ).picks;
              if (JSON.stringify(kept) !== JSON.stringify(unit.wargear)) {
                fail(unit, step, `one-model ${click.what} differs from changeWargear`);
              }
            } else {
              // No limit newly violated or further violated, by the walk's own judge of the findings.
              const squad =
                sheet.name === 'Hernkyn Yaegirs' &&
                view.id === 'hernkyn-yaegir' &&
                click.kind === 'item';
              // Owner decision 2026-12-24 (.claude/rules/points-and-unit-size.md, "Shared limits"):
              // on a header '+' a new 'below its minimum' warning is allowed, never a refusal.
              // On a header '-' for a unit with a size-raised model-group minimum (task 21.13),
              // shrinking passes through intermediate sizes where the large-branch minimum warns
              // until returning to the small branch. OVER and sharedUnder warnings stay strict.
              const unitHasSizeRaisedMin = Object.values(unit.modelGroups ?? {}).some(
                hasSizeRaisedMin
              );
              const allowUnder =
                click.kind === 'header' && (click.delta > 0 || unitHasSizeRaisedMin);
              const beforeNorm = normalizeModelGroupComposition(before, before.composition);
              const judged = (findings: Finding[], comp: Record<string, number>): Finding[] =>
                findings.filter(
                  (f) =>
                    (!squad || !isTheynWeapon(f)) &&
                    (!allowUnder || f.kind !== 'modelsUnder') &&
                    (click.kind !== 'item' ||
                      f.kind !== 'modelsUnder' ||
                      !isDerivedShortfall(
                        unit,
                        comp,
                        f,
                        getModelTypes(unit).find((t) => t.members.some((m) => m.id === f.groupId))
                      ))
                );
              const worse = worsened(
                judged(beforeFindings, beforeNorm),
                judged(afterFindings, normal)
              );
              if (
                worse === undefined &&
                squad &&
                worsened(beforeFindings, afterFindings) !== undefined
              ) {
                theynExempted += 1;
              }
              if (worse !== undefined) {
                fail(
                  unit,
                  step,
                  `limit worse: ${worse} [${click.what} on ${view.id}] BEFORE ${JSON.stringify(before.composition)} ${JSON.stringify(before.wargear)} AFTER ${JSON.stringify(unit.composition)} ${JSON.stringify(unit.wargear)}`
                );
              }
              const addedChoose = moreMissing(beforeFindings, afterFindings);
              if (addedChoose !== undefined) {
                const grew = Object.keys(unit.composition ?? {}).filter(
                  (id) => (unit.composition?.[id] ?? 0) > (before.composition?.[id] ?? 0)
                );
                const needsChoice =
                  click.kind === 'header' &&
                  click.delta > 0 &&
                  grew.some((id) => !isPlainMember((unit.modelGroups ?? {})[id]));
                if (!needsChoice) {
                  fail(
                    unit,
                    step,
                    `more unpicked: ${addedChoose} [${click.what} on ${view.id} ${view.kind}] BEFORE ${JSON.stringify(before.composition)} ${JSON.stringify(before.wargear)} AFTER ${JSON.stringify(unit.composition)} ${JSON.stringify(unit.wargear)}`
                  );
                }
              }
            }

            // The type warnings say every finding, one sentence per limit.
            const unitGearW = new Set(
              collectUnitGearFindings(
                unit,
                normal,
                effectiveWargear(unit, normal, unit.wargear),
                unit.unitWargear
              ).map((f) => formatUnitGearWarning(unit, f))
            );
            const afterNew = getUnitTypeWarnings(unit).filter((w) => !unitGearW.has(w));
            const typeChoose = /^(?:Vector \d+: )?Choose/;
            // The type screen leaves out minimums no datasheet prints (task 21.93).
            const limitsFound =
              Object.keys(excessOf(afterFindings)).length -
              unprintedMinimums(unit, normal, afterFindings);
            const limitsSaid = afterNew.filter((w) => !typeChoose.test(w)).length;
            if (limitsFound !== limitsSaid) {
              fail(unit, step, 'type warnings differ from findings');
            }
            if (
              afterFindings.some((f) => f.kind === 'choose') !==
              afterNew.some((w) => typeChoose.test(w))
            ) {
              fail(unit, step, 'choose warnings differ');
            }
          }
        });
      });

    coverage.bundledTypes = bundled.size;
    // eslint-disable-next-line no-console
    console.log(`type walk coverage: ${JSON.stringify(coverage)}`);
    expect(failures).toEqual([]);
    // Unused, the Yaegir exemption is stale and goes.
    expect(theynExempted).toBeGreaterThan(0);
    // Likewise the traded weapons: each named unit's walk must take the exemption.
    expect(Array.from(tradeExempted).sort()).toEqual(Object.keys(TRADED_WEAPONS).sort());
    expect(coverage.units).toBe(2262);
    expect(coverage.skipped).toEqual([]);
    expect(coverage.accepted).toBeGreaterThan(15000);
    // The walks must reach the deep states, not only the easy ones.
    expect(coverage.oldSaveStarts).toBeGreaterThan(700);
    expect(coverage.multiSteps).toBeGreaterThan(6000);
    expect(coverage.variantSteps).toBeGreaterThan(2500);
    expect(coverage.itemAdds).toBeGreaterThan(2000);
    expect(coverage.itemRemoves).toBeGreaterThan(2000);
    (Object.keys(coverage.search) as SearchKind[]).forEach((kind) => {
      expect(coverage.search[kind].searched, kind).toBeGreaterThan(40);
      expect(coverage.search[kind].misses, kind).toBe(0);
    });
    expect(coverage.cleanClicks).toBeGreaterThan(coverage.bundledClicks);
  }, 300_000);
  // The 5 s default would be far too tight on a loaded machine: 2,262 units x 18 to 40 steps, each with
  // a type view built before the click, plus the brute-force search on refused item "+".
});
