import { describe, expect, it } from 'vitest';

import type { Unit } from '@/types/army';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
  getUnitTypeWarnings,
} from './unitTypeWargear';
import { normalizeStoredUnit } from './unitNormalize';
import { collectFindings } from './typeFindings';
import { createArmyUnit, normalizeModelGroupComposition } from './unitUtils';
import { effectiveWargear } from './wargearSelection';
import { findRealUnit, HAS_REAL_DATA, loadRealFactionSync } from './testRealData';

/* Task 21.24: units whose gear the data now gets right. */

const real = (faction: string, id: string): Unit => findRealUnit(loadRealFactionSync(faction), id);
const added = (faction: string, id: string): Unit => createArmyUnit(real(faction, id));

/** The screen's warnings and every finding, those the screen leaves out included. */
const warningsOf = (unit: Unit): string[] => [
  ...getUnitTypeWarnings(unit),
  ...collectFindings(
    unit,
    normalizeModelGroupComposition(unit, unit.composition),
    unit.wargear
  ).map((f) => JSON.stringify(f)),
];

const typeOf = (unit: Unit, typeId: string) => {
  const found = getUnitTypeView(unit).find((t) => t.id === typeId);
  if (found === undefined) throw new Error('no type ' + typeId);
  return found;
};

const countOf = (unit: Unit, typeId: string, name: string): number => {
  const view = typeOf(unit, typeId);
  const item = view.items.find((i) => i.name === name);
  if (item !== undefined) return item.count;
  return (view.groups ?? []).flatMap((g) => g.options).find((o) => o.name === name)?.count ?? 0;
};

describe.runIf(HAS_REAL_DATA)(
  'starting gear on real data (task 21.24)',
  { timeout: 60_000 },
  () => {
    it.each([
      ['space-marines', 'command-squad-legends'],
      ['t-au-empire', 'crisis-battlesuits-legends'],
      ['t-au-empire', 'commander-in-crisis-battlesuit-legends'],
      ['t-au-empire', 'commander-in-enforcer-battlesuit'],
    ])('a new %s %s has no warning', (faction, id) => {
      expect(warningsOf(added(faction, id))).toEqual([]);
    });

    it('starts a Commander with its burst cannon as a pick that "-" takes off', () => {
      const unit = added('t-au-empire', 'commander-in-enforcer-battlesuit');
      const [view] = getUnitTypeView(unit);
      const options = (view.groups ?? []).flatMap((g) => g.options);
      const cannon = options.find((o) => o.name === 'Burst Cannon' || o.name === 'Burst cannon');
      expect(cannon).toMatchObject({ count: 1 });
      const off = applyTypeWargearChange(unit, view.id, cannon?.id as string, 'remove');
      expect(off).not.toBe(unit);
      expect(off.wargear).toBeUndefined();
    });

    it('counts both multi-meltas of a Gladiator Valiant', () => {
      const unit = added('space-marines', 'gladiator-valiant');
      const [view] = getUnitTypeView(unit);
      expect(view.items.find((i) => i.name.toLowerCase().includes('multi-melta'))?.count).toBe(2);
    });

    it('gives each of the Iron-master E-COGs a type of its own', () => {
      const unit = added('leagues-of-votann', 'br-khyr-iron-master');
      expect(getUnitTypeView(unit).map((t) => t.memberIds)).toContainEqual(['e-cog-2']);
      expect(getUnitTypeView(unit)).toHaveLength(5);
    });

    it('gives the two Navis Armsmen with their own gear a type of their own', () => {
      const unit = added('agents-of-the-imperium', 'imperial-navy-breachers');
      const members = getUnitTypeView(unit).map((t) => t.memberIds);
      expect(members).toContainEqual(['navis-armsman-w-heavy-shotgun']);
      expect(members).toContainEqual(['navis-armsman-w-special-weapon']);
    });

    it('can field the two-weapon Grot Tank and pick both its weapons', () => {
      const typeId = 'grot-tank-w-additional-weapon';
      let unit = added('orks', 'grot-tanks-legends');
      expect(typeOf(unit, typeId).models).toBe(0);
      unit = applyTypeCountChange(unit, typeId, 1);
      expect(typeOf(unit, typeId).models).toBe(1);
      unit = applyTypeItemChange(unit, typeId, 'skorcha', 'add');
      unit = applyTypeItemChange(unit, typeId, 'grotzooka', 'add');
      expect(countOf(unit, typeId, 'Skorcha')).toBe(1);
      expect(countOf(unit, typeId, 'Grotzooka')).toBe(1);
      expect(warningsOf(unit)).toEqual([]);
    });

    it('trades the Hand of the Archon special weapon agent in, between its weapons', () => {
      const squad = 'kabalite-agent';
      let unit = added('drukhari', 'hand-of-the-archon');
      expect(warningsOf(unit)).toEqual([]);
      unit = applyTypeItemChange(unit, squad, 'blaster', 'add');
      expect(unit.composition?.['kabalite-agent-with-special-weapon']).toBe(1);
      expect(countOf(unit, squad, 'Blaster')).toBe(1);
      // One special weapon model: the Blaster is taken off before another weapon goes on.
      unit = applyTypeItemChange(unit, squad, 'blaster', 'remove');
      unit = applyTypeItemChange(unit, squad, 'shredder', 'add');
      expect(countOf(unit, squad, 'Shredder')).toBe(1);
      expect(countOf(unit, squad, 'Blaster')).toBe(0);
      expect(warningsOf(unit)).toEqual([]);
    });

    it.each([
      ['space-marines', 'command-squad-legends', 'company-veterans', 'weapon-option-2-boltgun'],
      [
        'dark-angels',
        'deathwing-strikemaster-legends',
        'deathwing-strikemaster-legends',
        'wargear-master-crafted-power-weapon',
      ],
    ])(
      'counts a saved pick of a new default once on %s %s',
      (faction, id, modelGroup, optionId) => {
        const unit = added(faction, id);
        expect(warningsOf({ ...unit, wargear: { [modelGroup]: { [optionId]: 1 } } })).toEqual([]);
      }
    );

    it('starts a Deathwatch Sergeant with the squad weapons and lets him change and return', () => {
      let unit = added('deathwatch', 'deathwatch-veterans');
      expect(unit.composition?.['sgt-w-boltgun-and-power-weapon']).toBe(1);
      expect(warningsOf(unit)).toEqual([]);
      unit = applyTypeItemChange(unit, 'sgt', 'xenophase blade', 'add');
      expect(unit.composition?.['sgt-w-boltgun-and-xenophase-blade']).toBe(1);
      unit = applyTypeItemChange(unit, 'sgt', 'xenophase blade', 'remove');
      expect(unit.composition?.['sgt-w-boltgun-and-power-weapon']).toBe(1);
    });

    // Criterion 7: all or none. The squad is swapped one model at a time, then the Theyn.
    it('swaps a whole Hernkyn Yaegirs squad to revolver and knife, warned while mixed', () => {
      const squad = 'hernkyn-yaegir';
      let unit = added('leagues-of-votann', 'hernkyn-yaegirs');
      expect(warningsOf(unit)).toEqual([]);
      for (let i = 0; i < 9; i += 1)
        unit = applyTypeItemChange(unit, squad, 'bolt revolver', 'add');
      expect(unit.composition?.['hernkyn-yaegir-w-revolver-and-knife']).toBe(9);
      expect(warningsOf(unit).length).toBeGreaterThan(0);
      const theyn = typeOf(unit, 'yaegir-theyn');
      const option = (theyn.groups ?? [])
        .flatMap((g) => g.options)
        .find((o) => o.name === 'Bolt revolver and plasma knife');
      unit = applyTypeWargearChange(unit, theyn.id, option?.id as string, 'select');
      expect(warningsOf(unit)).toEqual([]);
    });
  }
);

/* The Company Veterans: each trades their own bolt pistol and boltgun for twin lightning claws. */
describe.runIf(HAS_REAL_DATA)('the Command Squad veterans', { timeout: 60_000 }, () => {
  const TYPE = 'company-veterans';
  const CLAWS_GROUP = 'company-veterans-w-twin-lightning-claws';
  const fresh = (): Unit => added('space-marines', 'command-squad-legends');
  const click = (unit: Unit, key: string, action: 'add' | 'remove' = 'add'): Unit =>
    applyTypeItemChange(unit, TYPE, key, action);
  const clicks = (unit: Unit, ...keys: string[]): Unit =>
    keys.reduce((u, key) => click(u, key), unit);
  const carried = (unit: Unit): Record<string, number> =>
    Object.fromEntries(
      typeOf(unit, TYPE)
        .items.filter((i) => i.count > 0)
        .map((i) => [i.key, i.count])
    );
  const loadouts = (unit: Unit): [number, number] => [
    unit.composition?.[TYPE] ?? 0,
    unit.composition?.[CLAWS_GROUP] ?? 0,
  ];

  it('starts with two veterans in one block, both with all three weapons', () => {
    const unit = fresh();
    expect(getUnitTypeView(unit).filter((t) => t.name === 'Company Veterans')).toHaveLength(1);
    expect(typeOf(unit, TYPE)).toMatchObject({
      models: 2,
      showsCounter: false,
      memberIds: [TYPE, CLAWS_GROUP],
    });
    expect(carried(unit)).toEqual({ 'bolt pistol': 2, boltgun: 2, 'close combat weapon': 2 });
    expect(warningsOf(unit)).toEqual([]);
  });

  it('gives the claws to one veteran at a time and leaves the other every weapon', () => {
    const one = click(fresh(), 'twin lightning claws');
    expect(loadouts(one)).toEqual([1, 1]);
    expect(carried(one)).toEqual({
      'twin lightning claws': 1,
      'bolt pistol': 1,
      boltgun: 1,
      'close combat weapon': 2,
    });
    // Every other weapon of the two slots.
    const own = ['twin lightning claws', 'bolt pistol', 'boltgun', 'close combat weapon'];
    const offered = typeOf(one, TYPE)
      .items.map((i) => i.key)
      .filter((key) => !own.includes(key));
    expect(offered).toHaveLength(22);
    offered.forEach((key) => {
      const swapped = click(one, key);
      expect([key, carried(swapped)[key], loadouts(swapped)]).toEqual([key, 1, [1, 1]]);
      expect(warningsOf(swapped)).toEqual([]);
    });

    const both = click(one, 'twin lightning claws');
    expect(loadouts(both)).toEqual([0, 2]);
    expect(carried(both)).toEqual({ 'twin lightning claws': 2, 'close combat weapon': 2 });
    expect(warningsOf(both)).toEqual([]);
    expect(click(both, 'twin lightning claws')).toBe(both);

    const back = click(both, 'twin lightning claws', 'remove');
    expect(carried(back)).toEqual(carried(one));
    expect(click(back, 'twin lightning claws', 'remove').composition).toEqual(fresh().composition);
  });

  it('takes the veteran with no swapped weapon first', () => {
    const swapped = clicks(fresh(), 'plasma pistol', 'flamer');
    const one = click(swapped, 'twin lightning claws');
    expect(carried(one)).toEqual({
      'twin lightning claws': 1,
      'plasma pistol': 1,
      flamer: 1,
      'close combat weapon': 2,
    });
    // The other veteran holds swapped weapons: the claws never take those away.
    expect(click(one, 'twin lightning claws')).toBe(one);
  });

  it('never leaves a veteran short of a weapon or with claws and another, in any click order', () => {
    const keys = [
      'twin lightning claws',
      'bolt pistol',
      'boltgun',
      'plasma pistol',
      'flamer',
      'astartes shield',
    ];
    const stateOf = (u: Unit): string => JSON.stringify([u.composition, u.wargear ?? {}]);
    const queue = [fresh()];
    const seen = new Set([stateOf(queue[0])]);
    for (let at = 0; at < queue.length; at += 1) {
      const unit = queue[at];
      const [ordinary, clawed] = loadouts(unit);
      expect(ordinary + clawed).toBe(2);
      const picks = effectiveWargear(unit, unit.composition ?? {}, unit.wargear)?.[TYPE] ?? {};
      ['weapon-option-1', 'weapon-option-2'].forEach((slot) => {
        const held = Object.entries(picks).filter(([id]) => id.startsWith(slot));
        expect(held.reduce((sum, [, n]) => sum + n, 0)).toBe(ordinary);
      });
      expect(carried(unit)['twin lightning claws'] ?? 0).toBe(clawed);
      expect(carried(unit)['close combat weapon']).toBe(2);
      expect(warningsOf(unit)).toEqual([]);
      keys.forEach((key) => {
        (['add', 'remove'] as const).forEach((action) => {
          const next = click(unit, key, action);
          if (seen.has(stateOf(next))) return;
          seen.add(stateOf(next));
          queue.push(next);
        });
      });
    }
    expect(queue.some((u) => loadouts(u)[1] === 2)).toBe(true);
  });

  // A unit saved before the claws were a loadout: both veterans are in the ordinary group.
  it.each([
    [{ 'weapon-option-2-boltgun': 1 }],
    [{ 'weapon-option-2-boltgun': 1, 'weapon-option-2-meltagun': 1 }],
    [
      {
        'weapon-option-1-plasma-pistol': 2,
        'weapon-option-2-flamer': 1,
        'weapon-option-2-meltagun': 1,
      },
    ],
  ])('loads a saved squad with every pick, its price and no warning: %o', (picks) => {
    const unit = normalizeStoredUnit({
      ...fresh(),
      composition: { apothecary: 1, 'company-ancient': 1, 'company-champion': 1, [TYPE]: 2 },
      wargear: { [TYPE]: picks },
      totalPoints: 0,
    });
    expect(loadouts(unit)).toEqual([2, 0]);
    expect(unit.wargear?.[TYPE]).toEqual(picks);
    expect(unit.totalPoints).toBe(fresh().totalPoints);
    expect(warningsOf(unit)).toEqual([]);
  });
});
