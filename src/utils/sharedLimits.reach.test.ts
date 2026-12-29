import { describe, expect, it } from 'vitest';

import type { LimitModifier, SharedLimit, Unit } from '@/types/army';
import { getModelTypes, isSingleModelType } from './modelTypes';
import { collectFindings } from './typeFindings';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
} from './unitTypeWargear';
import { createArmyUnit, getUnitMinModels, getUnitModelCeiling } from './unitUtils';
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

/**
 * No shared limit may leave a dead end (task 21.11): from every legal state a walk meets, some
 * sequence of enabled clicks leads to the smallest and to the largest size. Every limit here can
 * be met at every size. A click is enabled exactly when it changes the unit, so the search applies
 * clicks; header buttons count only for the types whose counter is shown (`showsCounter`).
 */

const from = (value: number) => ({
  count: { kind: 'models' as const },
  op: 'atLeast' as const,
  value,
});
const set = (field: 'min' | 'max', value: number, at: number): LimitModifier => ({
  field,
  op: 'set',
  value,
  when: from(at),
});
const stepped = (limit: SharedLimit, ...limitModifiers: LimitModifier[]): SharedLimit => ({
  ...limit,
  limitModifiers,
});

const RIFLES = [`${TROOPER}:rifle`, `${TUBE}:rifle`];
const FLAMERS = [`${TROOPER}:flamer`, `${TUBE}:flamer`];
const MELTAS = [`${TROOPER}:melta`, `${TUBE}:melta`];
const specials = (max: number, ...mods: LimitModifier[]) =>
  stepped(onOptions('specials', 'Flamer / Melta', SPECIALS, { max }), ...mods);

/** `squad` whose tube model may only be taken from 10 models, as a loadout the size brings. */
const lateTube = (limits: SharedLimit[]): Unit => {
  const sheet = squad(limits);
  const tube = sheet.modelGroups![TUBE];
  return {
    ...sheet,
    modelGroups: {
      ...sheet.modelGroups,
      [TUBE]: {
        ...tube,
        maxQuantity: 0,
        limitModifiers: [set('max', 6, 10)],
      },
    },
  };
};

/** `squad` whose new Troopers start with a flamer. */
const startsArmed = (limits: SharedLimit[]): Unit => {
  const sheet = squad(limits);
  const trooper = sheet.modelGroups![TROOPER];
  return {
    ...sheet,
    modelGroups: {
      ...sheet.modelGroups,
      [TROOPER]: {
        ...trooper,
        wargearGroups: trooper.wargearGroups!.map((g) => ({ ...g, startOptionIds: ['flamer'] })),
      },
    },
  };
};

const sheets: Record<string, Unit> = {
  // The review's case: a required loadout model at the larger size, not allowed below it.
  requiredLate: lateTube([stepped(onModels('need', 'Tube', [TUBE], {}), set('min', 1, 10))]),
  requiredAlways: squad([onModels('need', 'Tube', [TUBE], { min: 1 })]),
  requiredSpecials: squad([
    stepped(onOptions('need', 'Flamer / Melta', SPECIALS, { max: 20 }), set('min', 2, 10)),
  ]),
  // A minimum that is met by most of the squad, and falls with the size.
  mostArmed: squad([
    stepped(onOptions('need', 'Flamer', FLAMERS, {}), set('min', 4, 7), set('min', 9, 10)),
  ]),
  fallingMax: squad([specials(1, set('max', 3, 10), set('max', 5, 15))]),
  perModel: squad([
    stepped(onOptions('specials', 'Flamer / Melta', SPECIALS, { max: 0 }), {
      field: 'max',
      op: 'add',
      value: 1,
      perCount: { kind: 'models' },
    } as LimitModifier),
  ]),
  exclusion: squad([
    onOptions('one', 'Flamer / Melta', SPECIALS, { max: 1 }),
    onModels('tubes', 'Tube', [TUBE, TUBE], { max: 2 }),
  ]),
  // Few rifles: each larger size needs specials first, or a new model with another weapon.
  fewRifles: squad([stepped(onOptions('rifles', 'Rifle', RIFLES, { max: 4 }), set('max', 9, 10))]),
  fallingMaxAndRifles: squad([
    specials(1, set('max', 3, 10)),
    stepped(onOptions('rifles', 'Rifle', RIFLES, { max: 7 }), set('max', 16, 10)),
  ]),
  startingWeapon: startsArmed([onOptions('flamers', 'Flamer', FLAMERS, { max: 3 })]),
  startingAndNeed: startsArmed([
    stepped(onOptions('flamers', 'Flamer', FLAMERS, { max: 3 }), set('min', 2, 10)),
    onModels('need', 'Tube', [TUBE], { min: 1 }),
  ]),
  meltaNeeded: squad([
    stepped(onOptions('melta', 'Melta', MELTAS, { max: 1 }), set('max', 4, 10), set('min', 3, 10)),
  ]),
  twoTypes: duel([
    stepped(
      onOptions('mixed', 'Fist / Flamer', [`${CHAMP}:fist`, `${TROOPER}:flamer`], { max: 1 }),
      set('max', 3, 10),
      set('min', 2, 10)
    ),
  ]),
  twoTypesFew: duel([
    onOptions('rifles', 'Fist / Rifle', [`${CHAMP}:knife`, `${TROOPER}:rifle`], { max: 5 }),
  ]),
  oneType: suits([
    stepped(onOptions('cannons', 'Cannon', [`${SUIT}:cannon`], { max: 2 }), set('max', 5, 5)),
  ]),
  oneTypeNeed: suits([
    stepped(onOptions('cannons', 'Cannon', [`${SUIT}:cannon`], {}), set('min', 5, 4)),
  ]),
};

const total = (unit: Unit): number =>
  Object.values(unit.composition!).reduce((sum, n) => sum + n, 0);

const keyOf = (unit: Unit): string =>
  JSON.stringify([unit.composition, unit.wargear ?? {}], (_, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value
  );

const isLegal = (unit: Unit): boolean =>
  collectFindings(unit, unit.composition!, unit.wargear).length === 0;

/** The items of each type, which no click changes. */
const itemKeys = new Map<string, string[]>();
const keysOf = (unit: Unit, typeId: string): string[] => {
  const id = `${unit.id}|${typeId}`;
  let keys = itemKeys.get(id);
  if (keys === undefined) {
    keys = getUnitTypeView(createArmyUnit(unit), typeId)[0].items.map((i) => i.key);
    itemKeys.set(id, keys);
  }
  return keys;
};

/**
 * The types whose header buttons the player has. `showsCounter` follows from the datasheet and the
 * model counts alone, so it is cached by those (the view is slow to build).
 */
const counters = new WeakMap<object, Map<string, string[]>>();
const countersOf = (unit: Unit): string[] => {
  const sheet = unit.modelGroups!;
  const bySize = counters.get(sheet) ?? new Map<string, string[]>();
  counters.set(sheet, bySize);
  const size = JSON.stringify(Object.entries(unit.composition!).sort());
  let ids = bySize.get(size);
  if (ids === undefined) {
    ids = getUnitTypeView(unit)
      .filter((v) => v.showsCounter)
      .map((v) => v.id);
    bySize.set(size, ids);
  }
  return ids;
};

/** Every click on the screen, as a function: item and one-model clicks, then header. */
const clicks = (unit: Unit): (() => Unit)[] => {
  const result: (() => Unit)[] = [];
  getModelTypes(unit).forEach((type) => {
    if (isSingleModelType(unit, type)) {
      type.members[0].availableOptions.forEach((o) =>
        (['remove', 'select', 'add'] as const).forEach((action) =>
          result.push(() => applyTypeWargearChange(unit, type.id, o.id, action))
        )
      );
    } else {
      keysOf(unit, type.id).forEach((key) =>
        (['remove', 'add'] as const).forEach((action) =>
          result.push(() => applyTypeItemChange(unit, type.id, key, action))
        )
      );
    }
  });
  countersOf(unit).forEach((id) =>
    ([1, -1] as const).forEach((d) => result.push(() => applyTypeCountChange(unit, id, d)))
  );
  return result;
};

/**
 * Depth-first search for `target` models over enabled clicks, header clicks toward it first.
 * `known` holds the states already shown to reach it.
 */
const reaches = (start: Unit, target: number, known: Set<string>): boolean => {
  const seen = new Set<string>();
  const visit = (unit: Unit): boolean => {
    const key = keyOf(unit);
    if (total(unit) === target || known.has(key)) {
      known.add(key);
      return true;
    }
    if (seen.has(key) || seen.size >= 2000) return false;
    seen.add(key);
    const toward = total(unit) < target ? 1 : -1;
    const header = countersOf(unit).map((id) => () => applyTypeCountChange(unit, id, toward));
    const found = header.concat(clicks(unit)).some((click) => {
      const next = click();
      return next !== unit && visit(next);
    });
    if (found) known.add(key);
    return found;
  };
  return visit(start);
};

const rng = (seed: number): (() => number) => {
  let a = seed;
  return () => {
    a = (a * 1103515245 + 12345) % 2147483648;
    return a / 2147483648;
  };
};

/** The legal states random walks of enabled clicks meet, from a fresh unit. */
const legalStates = (sheet: Unit, walks: number, steps: number): Unit[] => {
  const found = new Map<string, Unit>();
  for (let walk = 0; walk < walks; walk += 1) {
    const random = rng(walk * 7919 + 17);
    let unit = createArmyUnit(sheet);
    // Each walk leans up, down or neither.
    const lean = walk % 3;
    for (let step = 0; step < steps; step += 1) {
      if (isLegal(unit)) found.set(keyOf(unit), unit);
      const all = clicks(unit);
      let next = unit;
      for (let tries = 0; tries < 12 && next === unit; tries += 1) {
        const counted = countersOf(unit).slice(-1)[0];
        const header = counted !== undefined && lean !== 2 && random() < 0.3;
        next = header
          ? applyTypeCountChange(unit, counted, lean === 0 ? 1 : -1)
          : all[Math.floor(random() * all.length)]();
      }
      unit = next;
    }
  }
  return Array.from(found.values());
};

describe('no shared limit leaves a dead end', () => {
  it.each(Object.keys(sheets))(
    '%s: every legal state can reach the smallest and the largest size',
    (name) => {
      const sheet = sheets[name];
      const min = getUnitMinModels(sheet);
      const max = getUnitModelCeiling(sheet)!;
      const down = new Set<string>();
      const up = new Set<string>();
      const stuck: string[] = [];
      const states = legalStates(sheet, 6, 60);
      states.forEach((unit) => {
        if (!reaches(unit, min, down)) stuck.push(`down from ${keyOf(unit)}`);
        if (!reaches(unit, max, up)) stuck.push(`up from ${keyOf(unit)}`);
      });
      expect(stuck.slice(0, 3)).toEqual([]);
      expect(states.length).toBeGreaterThan(5);
    },
    60_000
  );
});
