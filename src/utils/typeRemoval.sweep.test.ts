import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

import type { Unit } from '@/types/army';
import { itemKeyOf } from './itemPrice';
import { findModelType, getModelTypes, getModelTypeTotals } from './modelTypes';
import { HAS_REAL_DATA, REAL_DATA_DIR } from './testRealData';
import { collectFindings, excessAdded } from './typeFindings';
import type { Finding } from './typeFindings';
import { buildItems, isTradedDefault } from './typeItems';
import type { TypeView } from './typeWargear';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  applyUnitGearChange,
  getUnitGearView,
  getUnitTypeView,
} from './unitTypeWargear';
import type { OnPicksRemoved } from './unitTypeWargear';
import {
  calculateUnitPoints,
  createArmyUnit,
  getUnitMinModels,
  hasSizeRaisedMin,
  moveModel,
} from './unitUtils';
import { effectiveWargear } from './wargearSelection';

/**
 * The sweep of task 21.93 over every real datasheet with model groups (identical ones once), from
 * several states each: a header "-" from a legal state gives a legal squad one model smaller; a
 * "-" is disabled only where no smaller legal squad exists; no enabled click makes a new or larger
 * "over" finding; every stored pick a click removes is named; every change is repriced.
 *
 * "Disabled only where no smaller legal squad exists" rests on a search that knows none of the
 * app's rules for a "-" (`smallerSquad`). It proves nothing unless it finds the squads that do
 * exist, so it is checked against enabled "-" clicks: a tenth of them, chosen by the squad alone
 * so that new data does not move the choice, or every one with `SWEEP=full`, which also adds
 * the in-between states. A search that runs out of room is "undecided", never "none".
 */

const FULL = process.env.SWEEP === 'full';

/** The squads the search may look at before it gives up. */
const SEARCH_CAP = 4000;

/** A matching model follows its squad and is only warned about (task 21.24, the Yaegir Theyn). */
const FOLLOWS = ['Hernkyn Yaegirs'];

type Order = <T>(items: readonly T[]) => T[];
const FIRST: Order = (items) => [...items];
const LAST: Order = (items) => [...items].reverse();
/** Every other one from the end, then the rest: neither all first nor all last options. */
const MIXED: Order = (items) => {
  const last = [...items].reverse();
  return [...last.filter((_, i) => i % 2 === 1), ...last.filter((_, i) => i % 2 === 0)];
};

const sheets = (): Unit[] => {
  const seen = new Set<string>();
  return readdirSync(REAL_DATA_DIR)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .flatMap((file) => JSON.parse(readFileSync(path.join(REAL_DATA_DIR, file), 'utf8')) as Unit[])
    .filter((unit) => {
      if (unit.modelGroups === undefined) return false;
      const { name, modelGroups, pointTiers, sharedLimits, unitWargearOptions } = unit;
      const key = JSON.stringify([name, modelGroups, pointTiers, sharedLimits, unitWargearOptions]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

const totalOf = (unit: Unit): number =>
  Object.values(unit.composition ?? {}).reduce((sum, n) => sum + n, 0);

const findingsOf = (unit: Unit): Finding[] =>
  collectFindings(unit, unit.composition!, unit.wargear);

/** A minimum a larger size raised, which a squad may be below while it shrinks (task 21.13). */
const sizeRaised = (unit: Unit, f: Finding): boolean =>
  f.kind === 'modelsUnder' && hasSizeRaisedMin(unit.modelGroups![f.groupId]);

const grow = (start: Unit): Unit => {
  let unit = start;
  for (let i = 0; i < 60; i += 1) {
    let next = unit;
    for (const type of getModelTypes(unit)) {
      next = applyTypeCountChange(next, type.id, 1);
      if (next !== unit) break;
    }
    if (next === unit) return unit;
    unit = next;
  }
  return unit;
};

/** The squad with its picks taken in `order`: unit gear, then every type's items or choices. */
const fill = (start: Unit, order: Order): Unit => {
  let unit = start;
  getUnitGearView(unit).forEach((group) => {
    order(group.options).forEach((option) => {
      unit = applyUnitGearChange(unit, option.id, group.kind === 'select' ? 'select' : 'add');
      unit = applyUnitGearChange(unit, option.id, 'add');
    });
  });
  getModelTypes(unit).forEach(({ id }) => {
    const view = getUnitTypeView(unit, id)[0];
    if (view.groups !== undefined) {
      view.groups.forEach((group) => {
        for (const option of order(group.options)) {
          const select = group.kind === 'select';
          unit = applyTypeWargearChange(unit, id, option.id, select ? 'select' : 'add');
          if (select) break;
        }
      });
      return;
    }
    order(view.items).forEach((item) => {
      for (let i = 0; i < 40; i += 1) {
        const next = applyTypeItemChange(unit, id, item.key, 'add');
        if (next === unit) break;
        unit = next;
      }
    });
  });
  return unit;
};

const statesOf = (sheet: Unit): Unit[] => {
  const added = createArmyUnit(sheet);
  const full = grow(added);
  const states = [added, fill(full, FIRST), fill(full, LAST), fill(full, MIXED)];
  if (FULL) {
    states.push(full, fill(added, FIRST), fill(added, LAST), grow(fill(added, FIRST)));
  }
  const seen = new Set<string>();
  return states.filter((u) => {
    const key = JSON.stringify([u.composition, u.wargear, u.unitWargear]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Stored picks, and the copies carried, by type and option name (unit-level ones under "unit"). */
const picksByName = (unit: Unit): { stored: Map<string, number>; carried: Map<string, number> } => {
  const stored = new Map<string, number>();
  const carried = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, n: number): void => {
    if (n > 0) map.set(key, (map.get(key) ?? 0) + n);
  };
  const effective = effectiveWargear(unit, unit.composition!, unit.wargear);
  getModelTypes(unit).forEach((type) =>
    type.members.forEach((member) =>
      member.availableOptions.forEach((o) => {
        const key = `${type.id}|${itemKeyOf(o.name ?? o.description)}`;
        if ((unit.composition![member.id] ?? 0) > 0) {
          add(stored, key, unit.wargear?.[member.id]?.[o.id] ?? 0);
        }
        add(carried, key, effective[member.id]?.[o.id] ?? 0);
      })
    )
  );
  (unit.unitWargearOptions ?? []).forEach((o) => {
    const key = `unit|${itemKeyOf(o.name ?? o.description)}`;
    add(stored, key, unit.unitWargear?.[o.id] ?? 0);
    add(carried, key, unit.unitWargear?.[o.id] ?? 0);
  });
  return { stored, carried };
};

interface Click {
  what: string;
  header?: -1 | 1;
  typeId: string;
  /** `type|name` of what the click itself takes or replaces. */
  asked: Set<string>;
  run: (onRemoved: OnPicksRemoved) => Unit;
}

const clicksOf = (unit: Unit, views: TypeView[]): Click[] => {
  const clicks: Click[] = [];
  views.forEach((view) => {
    const typeId = view.id;
    const own = (keys: string[]): Set<string> => new Set(keys.map((key) => `${typeId}|${key}`));
    ([1, -1] as const).forEach((delta) => {
      if (!(delta > 0 ? view.canIncrease : view.canDecrease)) return;
      clicks.push({
        what: `${typeId} header ${delta}`,
        header: delta,
        typeId,
        asked: new Set(),
        run: (on) => applyTypeCountChange(unit, typeId, delta, on),
      });
    });
    if (view.groups === undefined) {
      const items = buildItems(unit, findModelType(unit, typeId)!);
      const traded = items.filter(isTradedDefault).map((item) => item.key);
      view.items.forEach((item) => {
        (['add', 'remove'] as const).forEach((action) => {
          if (!(action === 'add' ? item.canAdd : item.canRemove)) return;
          clicks.push({
            what: `${typeId} ${action} ${item.key}`,
            typeId,
            asked: own(traded.includes(item.key) ? traded : [item.key]),
            run: (on) => applyTypeItemChange(unit, typeId, item.key, action, on),
          });
        });
      });
      return;
    }
    view.groups.forEach((group) => {
      group.options.forEach((option) => {
        const member = findModelType(unit, typeId)!.members[0];
        const groupId = member.availableOptions.find((o) => o.id === option.id)?.groupId;
        const keysOf = (ids: (id: string, g?: string) => boolean): string[] =>
          member.availableOptions
            .filter((o) => ids(o.id, o.groupId))
            .map((o) => itemKeyOf(o.name ?? o.description));
        const actions =
          group.kind === 'select' ? (['select', 'remove'] as const) : (['add', 'remove'] as const);
        actions.forEach((action) => {
          if (!(action === 'remove' ? option.canRemove : option.canAdd)) return;
          clicks.push({
            what: `${typeId} ${action} ${option.id}`,
            typeId,
            asked: own(
              action === 'remove' || groupId === undefined
                ? keysOf((id) => id === option.id)
                : keysOf((_, g) => g === groupId)
            ),
            run: (on) => applyTypeWargearChange(unit, typeId, option.id, action, on),
          });
        });
      });
    });
  });
  return clicks;
};

/** The names of the start options of a type's members: a model that leaves takes one of each. */
const startKeys = (unit: Unit, typeId: string): Set<string> =>
  new Set(
    findModelType(unit, typeId)!.members.flatMap((member) =>
      (member.wargearGroups ?? []).flatMap((g) =>
        member.availableOptions
          .filter((o) => g.startOptionIds?.includes(o.id))
          .map((o) => `${typeId}|${itemKeyOf(o.name ?? o.description)}`)
      )
    )
  );

/** Most ways to share a squad's models over its members that are listed. */
const COMPOSITION_CAP = 20_000;

/**
 * Every way to share each type's models over its members, `typeId` with one model less, or
 * `undefined` when there are too many to list.
 */
const compositionsOf = (unit: Unit, typeId: string): Record<string, number>[] | undefined => {
  let found: Record<string, number>[] = [{}];
  for (const type of getModelTypes(unit)) {
    const total =
      type.members.reduce((sum, m) => sum + (unit.composition![m.id] ?? 0), 0) -
      (type.id === typeId ? 1 : 0);
    let shares: { counts: Record<string, number>; left: number }[] = [{ counts: {}, left: total }];
    for (let i = 0; i < type.members.length; i += 1) {
      const member = type.members[i];
      const last = i === type.members.length - 1;
      shares = shares.flatMap(({ counts, left }) =>
        Array.from({ length: left + 1 }, (_, n) => n)
          .filter((n) => !last || n === left)
          .map((n) => ({ counts: { ...counts, [member.id]: n }, left: left - n }))
      );
      if (shares.length > COMPOSITION_CAP) return undefined;
    }
    found = found.flatMap((done) => shares.map(({ counts }) => ({ ...done, ...counts })));
    if (found.length > COMPOSITION_CAP) return undefined;
  }
  return found;
};

/** Whether no pick can change what these limit rules say: they count models only. */
const readsModels = (rules: unknown): boolean =>
  (JSON.stringify(rules ?? []).match(/"kind":"\w+"/g) ?? []).every((k) => k === '"kind":"models"');

/** Whether the squad breaks a limit that no pick can change. */
const brokenByModels = (unit: Unit): boolean =>
  findingsOf(unit).some((f) => {
    if (sizeRaised(unit, f)) return false;
    if (f.kind === 'totalOver' || f.kind === 'typeUnder') return true;
    if (f.kind === 'modelsOver' || f.kind === 'modelsUnder') {
      return readsModels(unit.modelGroups![f.groupId].limitModifiers);
    }
    if (f.kind !== 'sharedOver' && f.kind !== 'sharedUnder') return false;
    const limit = unit.sharedLimits!.find((l) => l.id === f.limitId)!;
    return readsModels([limit.count, limit.limitModifiers]);
  });

/** How far a squad is from legal: every finding's distance to its limit, added up. */
const distance = (unit: Unit): number =>
  findingsOf(unit).reduce((sum, f) => {
    if (sizeRaised(unit, f)) return sum;
    if (f.kind === 'choose' || f.kind === 'unitGearChoose') return sum + f.missing;
    if (f.kind === 'groupOver' || f.kind === 'unitGearGroupOver') return sum + f.total - f.limit;
    return sum + Math.abs(f.count - f.limit);
  }, 0);

/** Every squad one step away: a pick off or on, or a model moved inside its type. */
const neighbours = (unit: Unit): Unit[] => {
  const found: Unit[] = [];
  const added: Unit[] = [];
  getModelTypes(unit).forEach((type) =>
    type.members.forEach((member) => {
      const models = unit.composition![member.id] ?? 0;
      const picks = unit.wargear?.[member.id] ?? {};
      member.availableOptions.forEach((option) => {
        const n = picks[option.id] ?? 0;
        const wargear = (count: number): Unit => ({
          ...unit,
          wargear: { ...unit.wargear, [member.id]: { ...picks, [option.id]: count } },
        });
        if (n > 0) found.push(wargear(n - 1));
        if (models > 0 && n < models * 4) added.push(wargear(n + 1));
      });
      type.members.forEach((to) => {
        const composition = moveModel(unit, unit.composition!, member.id, to.id);
        if (composition !== unit.composition) found.push({ ...unit, composition });
      });
    })
  );
  (unit.unitWargearOptions ?? []).forEach((option) => {
    const n = unit.unitWargear?.[option.id] ?? 0;
    const gear = (count: number): Unit => ({
      ...unit,
      unitWargear: { ...unit.unitWargear, [option.id]: count },
    });
    if (n > 0) found.push(gear(n - 1));
    if (n < totalOf(unit)) added.push(gear(n + 1));
  });
  return found.concat(added);
};

type Answer = 'found' | 'none' | 'undecided';

/**
 * A smaller legal squad with one model less of a type: one model off any member, then picks off
 * or on and models moved inside their types, the squad nearest to legal looked at first. "none"
 * only at the fewest models, when every way to share the models over the members breaks a limit
 * that picks cannot change, or when every squad in reach has been looked at.
 */
const smallerSquad = (unit: Unit, typeId: string): Answer => {
  const type = findModelType(unit, typeId)!;
  const count = type.members.reduce((sum, m) => sum + (unit.composition![m.id] ?? 0), 0);
  if (totalOf(unit) <= getUnitMinModels(unit) || count <= getModelTypeTotals(unit, type).min) {
    return 'none';
  }
  let seeds: Unit[] = type.members
    .filter((m) => (unit.composition![m.id] ?? 0) > 0)
    .map((m) => ({
      ...unit,
      composition: { ...unit.composition, [m.id]: unit.composition![m.id] - 1 },
    }));
  const compositions = compositionsOf(unit, typeId);
  if (compositions !== undefined) {
    const possible = compositions.filter(
      (composition) => !brokenByModels({ ...unit, composition, wargear: undefined })
    );
    if (possible.length === 0) return 'none';
    // Each with the picks as they are, and with none.
    seeds = seeds.concat(
      possible.slice(0, SEARCH_CAP / 4).flatMap((composition) => [
        { ...unit, composition },
        { ...unit, composition, wargear: undefined, unitWargear: undefined },
      ])
    );
  }
  const seen = new Set<string>();
  /** Squads still to look around, by their distance from legal. */
  const open: Unit[][] = [];
  /** Whether `next` is legal; otherwise it waits to be looked around. */
  const reached = (next: Unit): boolean => {
    const key = JSON.stringify([next.composition, next.wargear, next.unitWargear]);
    if (seen.has(key)) return false;
    seen.add(key);
    const far = distance(next);
    if (far === 0) return true;
    (open[far] = open[far] ?? []).push(next);
    return false;
  };
  if (seeds.some(reached)) return 'found';
  while (seen.size < SEARCH_CAP) {
    const nearest = open.find((squads) => squads !== undefined && squads.length > 0);
    if (nearest === undefined) return 'none';
    if (neighbours(nearest.shift()!).some(reached)) return 'found';
  }
  return 'undecided';
};

describe.runIf(HAS_REAL_DATA)('every click over every real unit (task 21.93)', () => {
  it('keeps squads legal, shrinkable and honest about what went', () => {
    const counts = { units: 0, states: 0, legal: 0, clicks: 0, shrinks: 0, named: 0 };
    const searches = { controls: 0, disabled: 0 };
    const namedBy = { '+': 0, '-': 0, pick: 0 };
    const controlled = new Set<string>();
    const undecided = new Set<string>();
    const failures: string[] = [];
    const underMinimum = new Set<string>();
    const follows = new Set<string>();
    const disabled = new Set<string>();

    /** The search has to find a squad where the app does, or its "none" proves nothing. */
    const control = (unit: Unit, typeId: string): void => {
      const key = JSON.stringify([unit.name, typeId, unit.composition, unit.wargear]);
      const sampled =
        Array.from(key).reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) % 9973, 0) % 10;
      if ((!FULL && sampled !== 0) || controlled.has(key)) return;
      controlled.add(key);
      searches.controls += 1;
      const answer = smallerSquad(unit, typeId);
      if (answer !== 'found') {
        failures.push(`the search says ${answer} where "-" works: ${key}`);
      }
    };

    /** Every "-" that is off above the fewest models must have no smaller legal squad. */
    const searchDisabled = (unit: Unit, shown: TypeView[]): void =>
      shown.forEach((view) => {
        if (view.canDecrease || view.models === 0) return;
        const type = findModelType(unit, view.id)!;
        if (view.models <= getModelTypeTotals(unit, type).min) return;
        if (totalOf(unit) <= getUnitMinModels(unit)) return;
        searches.disabled += 1;
        const answer = smallerSquad(unit, view.id);
        const what = `${unit.name} ${view.id} ${JSON.stringify(unit.wargear)}`;
        if (answer === 'found') disabled.add(what);
        if (answer === 'undecided') undecided.add(what);
      });

    const check = (state: Unit, click: Click): Unit => {
      counts.clicks += 1;
      const at = `${state.name}: ${click.what} at ${JSON.stringify(state.composition)} ${JSON.stringify(state.wargear)}`;
      let names: string[] = [];
      const next = click.run((takenOff, withModel) => (names = [...takenOff, ...withModel]));
      if (next === state) {
        failures.push(`enabled but no change: ${at}`);
        return next;
      }
      if (names.length > 0) {
        counts.named += 1;
        namedBy[click.header === undefined ? 'pick' : click.header > 0 ? '+' : '-'] += 1;
      }
      if (next.totalPoints !== calculateUnitPoints(next, next.selectedOptions)) {
        failures.push(`price not recalculated: ${at}`);
      }
      const before = findingsOf(state);
      const after = findingsOf(next);
      if (excessAdded(before, after) > 0) {
        if (FOLLOWS.includes(state.name) && click.header === undefined) follows.add(state.name);
        else failures.push(`new over: ${at} -> ${JSON.stringify(after)}`);
      }
      const delta = totalOf(next) - totalOf(state);
      if (delta !== (click.header ?? 0)) failures.push(`models ${delta}: ${at}`);
      if (click.header === -1) {
        counts.shrinks += 1;
        if (before.length === 0) control(state, click.typeId);
        if (before.length === 0 && after.length > 0) {
          if (after.every((f) => sizeRaised(next, f))) underMinimum.add(state.name);
          else failures.push(`legal to illegal: ${at} -> ${JSON.stringify(after)}`);
        }
      }
      // A stored pick that is gone and no longer carried (a default takes some back).
      const now = picksByName(next);
      const was = picksByName(state);
      const start = click.header === -1 ? startKeys(state, click.typeId) : new Set<string>();
      was.stored.forEach((n, key) => {
        const own = start.has(key) ? 1 : 0;
        const gone = n - (now.stored.get(key) ?? 0) > own;
        const lost = (was.carried.get(key) ?? 0) - (now.carried.get(key) ?? 0) > own;
        if (!gone || !lost || click.asked.has(key)) return;
        const name = key.slice(key.indexOf('|') + 1);
        if (!names.some((x) => itemKeyOf(x) === name)) failures.push(`unnamed ${name}: ${at}`);
      });
      return next;
    };

    for (const sheet of sheets()) {
      counts.units += 1;
      for (const state of statesOf(sheet)) {
        counts.states += 1;
        const legal = findingsOf(state).length === 0;
        if (legal) counts.legal += 1;
        const views = getUnitTypeView(state);
        for (const click of clicksOf(state, views)) check(state, click);
        if (legal) searchDisabled(state, views);
        // Down to the fewest models, one "-" at a time, through every size on the way.
        let unit = state;
        for (let i = 0; i < 60; i += 1) {
          const type = getModelTypes(unit).find(
            (t) => applyTypeCountChange(unit, t.id, -1) !== unit
          );
          if (type === undefined) break;
          unit = check(unit, {
            what: `${type.id} header -1`,
            header: -1,
            typeId: type.id,
            asked: new Set(),
            run: (on) => applyTypeCountChange(unit, type.id, -1, on),
          });
          if (FULL && findingsOf(unit).length === 0) searchDisabled(unit, getUnitTypeView(unit));
        }
        if (!FULL && unit !== state && findingsOf(unit).length === 0) {
          searchDisabled(unit, getUnitTypeView(unit));
        }
      }
      if (failures.length > 30) break;
    }

    if (process.env.SWEEP !== undefined) {
      console.info(
        JSON.stringify({
          ...counts,
          searches,
          namedBy,
          underMinimum: Array.from(underMinimum),
          follows: Array.from(follows),
          disabled: Array.from(disabled),
          undecided: Array.from(undecided),
        })
      );
    }
    expect(failures.slice(0, 30)).toEqual([]);
    expect(Array.from(disabled)).toEqual([]);
    expect(Array.from(undecided)).toEqual([]);
    expect(counts.shrinks).toBeGreaterThan(3000);
    expect(searches.controls).toBeGreaterThan(FULL ? 3000 : 150);
  }, 900_000);
});
