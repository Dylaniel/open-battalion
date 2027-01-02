/**
 * The two datasheets with hand-listed make-ups (task 21.97), over the real data: every squad the
 * unit screen's buttons reach from a new unit, and its price.
 */
import { describe, expect, it } from 'vitest';

import type { Unit } from '../types/army';
import { HAS_REAL_DATA, loadRealFactionSync } from './testRealData';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  getUnitTypeView,
  getUnitTypeWarnings,
} from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';
import { normalizeStoredUnit } from './unitNormalize';

const sheetOf = (faction: string, id: string): Unit => {
  const found = loadRealFactionSync(faction).find((u) => u.id === id);
  if (found === undefined) throw new Error(`missing ${faction} ${id}`);
  return found;
};

/** Models of the groups whose id starts with `prefix`. */
const modelsOfKind = (composition: Record<string, number> | undefined, prefix: string): number =>
  Object.entries(composition ?? {}).reduce(
    (sum, [id, n]) => sum + (id.startsWith(prefix) ? n : 0),
    0
  );

/** Every unit state the clicks reach from `start`, one per `keyOf`. */
const reachable = (
  start: Unit,
  clicks: (unit: Unit) => Unit[],
  keyOf: (unit: Unit) => string
): Map<string, Unit> => {
  const found = new Map([[keyOf(start), start]]);
  const queue = [start];
  for (let i = 0; i < queue.length; i += 1) {
    for (const next of clicks(queue[i])) {
      if (found.has(keyOf(next))) continue;
      found.set(keyOf(next), next);
      queue.push(next);
    }
  }
  return found;
};

const headerClicks = (unit: Unit): Unit[] =>
  getUnitTypeView(unit).flatMap((view) =>
    [1, -1].map((delta) => applyTypeCountChange(unit, view.id, delta))
  );

const itemClicks = (unit: Unit): Unit[] =>
  getUnitTypeView(unit).flatMap((view) =>
    view.items.flatMap((item) =>
      (['add', 'remove'] as const).map((action) =>
        applyTypeItemChange(unit, view.id, item.key, action)
      )
    )
  );

describe.runIf(HAS_REAL_DATA)('Crusader Squad [Legends], every make-up (task 21.97)', () => {
  const sheet = (): Unit => sheetOf('black-templars', 'crusader-squad-legends');
  const INITIATES = [4, 5, 6, 7, 8, 9];
  const NEOPHYTES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const countsOf = (unit: Unit): [number, number] => [
    modelsOfKind(unit.composition, 'initiate'),
    modelsOfKind(unit.composition, 'neophyte'),
  ];

  /** The cheapest line of the data that holds both counts. */
  const priceAt = (unit: Unit, initiates: number, neophytes: number): number =>
    Math.min(
      ...(unit.pointTiers ?? [])
        .filter(
          (tier) =>
            tier.composition !== null &&
            modelsOfKind(tier.composition, 'initiate') >= initiates &&
            modelsOfKind(tier.composition, 'neophyte') >= neophytes
        )
        .map((tier) => tier.points)
    );

  /** A new squad, and one whose Initiates have a special and a heavy weapon. */
  const starts = (): [string, Unit][] => {
    const plain = createArmyUnit(sheet());
    let armed = plain;
    for (const name of ['plasma gun', 'lascannon']) {
      armed = applyTypeItemChange(armed, 'initiate', name, 'add');
    }
    expect(armed.composition).not.toEqual(plain.composition);
    return [
      ['a new squad', plain],
      ['an armed squad', armed],
    ];
  };

  it('reaches every make-up of print and no other, each at its price', { timeout: 60_000 }, () => {
    for (const [name, start] of starts()) {
      const found = reachable(start, headerClicks, (unit) => countsOf(unit).join('+'));
      const wanted = INITIATES.flatMap((i) => NEOPHYTES.map((n) => `${i}+${n}`));
      expect(Array.from(found.keys()).sort(), name).toEqual(wanted.sort());
      for (const unit of Array.from(found.values())) {
        const [initiates, neophytes] = countsOf(unit);
        expect([name, initiates, neophytes, unit.totalPoints]).toEqual([
          name,
          initiates,
          neophytes,
          priceAt(unit, initiates, neophytes),
        ]);
      }
    }
  });

  it('offers "-" and "+" wherever one model fewer or more is legal', { timeout: 60_000 }, () => {
    for (const [name, start] of starts()) {
      const found = reachable(start, headerClicks, (unit) => countsOf(unit).join('+'));
      for (const [key, unit] of Array.from(found)) {
        const [initiates, neophytes] = countsOf(unit);
        const can = (typeId: string): [boolean, boolean] => {
          const [view] = getUnitTypeView(unit, typeId);
          return [view.canDecrease, view.canIncrease];
        };
        expect([name, key, ...can('initiate')]).toEqual([name, key, initiates > 4, initiates < 9]);
        expect([name, key, ...can('neophyte')]).toEqual([name, key, neophytes > 0, neophytes < 10]);
      }
    }
  });
});

describe.runIf(HAS_REAL_DATA)('Death Korps Grenadier Squad [Legends] (task 21.97)', () => {
  const ID = 'death-korps-grenadier-squad-legends';
  const specials = (unit: Unit): number => modelsOfKind(unit.composition, 'grenadier-w-');

  it.each(['astra-militarum', 'genestealer-cults'])(
    'in %s loads a stored Sergeant and 2 special weapons as the standard squad',
    (faction) => {
      const start = createArmyUnit(sheetOf(faction, ID));
      const loaded = normalizeStoredUnit({
        ...start,
        composition: { 'grenadier-sergeant': 1, 'grenadier-w-meltagun': 2 },
      });
      expect(loaded.composition).toMatchObject({
        'grenadier-sergeant': 1,
        grenadier: 7,
        'grenadier-w-meltagun': 2,
        'heavy-weapons-team': 0,
      });
      expect(getUnitTypeWarnings(loaded)).toEqual([]);
      const none = normalizeStoredUnit({ ...start, composition: undefined });
      expect(none.composition).toEqual(start.composition);
    }
  );

  it.each(['astra-militarum', 'genestealer-cults'])(
    'in %s reaches both make-ups with any 0 to 2 special weapons, and nothing else',
    { timeout: 60_000 },
    (faction) => {
      const start = createArmyUnit(sheetOf(faction, ID));
      expect(start.composition).toMatchObject({ grenadier: 9, 'heavy-weapons-team': 0 });
      const found = reachable(
        start,
        (unit) => [...headerClicks(unit), ...itemClicks(unit)],
        (unit) => JSON.stringify(unit.composition)
      );
      // Six special weapons, none, one or two of them: 1 + 6 + 21, in each make-up.
      expect(found.size).toBe(56);
      for (const unit of Array.from(found.values())) {
        const team = unit.composition?.['heavy-weapons-team'] ?? 0;
        expect(unit.composition?.['grenadier-sergeant']).toBe(1);
        expect(specials(unit)).toBeLessThanOrEqual(2);
        expect((unit.composition?.grenadier ?? 0) + specials(unit)).toBe(team === 1 ? 7 : 9);
        expect(unit.totalPoints).toBe(start.totalPoints);
        expect(getUnitTypeWarnings(unit)).toEqual([]);
        // There and back again, by either pair of buttons, with every weapon kept.
        const away = team === 1 ? -1 : 1;
        for (const [typeId, delta] of [
          ['heavy-weapons-team', away],
          ['grenadier', -away],
        ] as const) {
          const other = applyTypeCountChange(unit, typeId, delta);
          expect(other.composition?.['heavy-weapons-team']).toBe(1 - team);
          expect(specials(other)).toBe(specials(unit));
          expect(applyTypeCountChange(other, typeId, -delta).composition).toEqual(unit.composition);
        }
      }
    }
  );
});
