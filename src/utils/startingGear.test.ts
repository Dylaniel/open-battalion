import { describe, expect, it } from 'vitest';

import type { Unit } from '@/types/army';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
  getUnitTypeWarnings,
} from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';
import { getUnitWarnings } from './unitWarnings';
import { getWargearWarnings } from './wargearSelection';
import { findRealUnit, HAS_REAL_DATA, loadRealFactionSync } from './testRealData';

/* Task 21.24: units whose gear the data now gets right. */

const real = (faction: string, id: string): Unit => findRealUnit(loadRealFactionSync(faction), id);
const added = (faction: string, id: string): Unit => createArmyUnit(real(faction, id));

const warningsOf = (unit: Unit): string[] => [
  ...getUnitTypeWarnings(unit),
  ...getUnitWarnings(unit),
  ...getWargearWarnings(unit, unit.composition ?? {}, unit.wargear),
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
