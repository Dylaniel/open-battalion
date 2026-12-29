import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

import type { Unit } from '@/types/army';
import { getModelTypes, isSingleModelType } from './modelTypes';
import { evaluateSharedLimits, findSharedBreaches } from './sharedLimits';
import { collectFindings } from './typeFindings';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
} from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';

/** The shared limits of the public data (task 21.12), driven through the clicks of the app. */

const DIR = join(__dirname, '..', 'data', 'public', 'factions-v3');
const units = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Unit[]);

const realUnit = (faction: string, id: string): Unit => {
  const unit = units.find((u) => u.faction === faction && u.id === id);
  if (unit === undefined) throw new Error('no unit ' + faction + ' ' + id);
  return unit;
};

const breaches = (unit: Unit) =>
  findSharedBreaches(unit, { composition: unit.composition!, wargear: unit.wargear ?? {} });

const size = (unit: Unit): number => Object.values(unit.composition!).reduce((a, b) => a + b, 0);

/** The unit at the largest size "+" reaches. */
const grown = (start: Unit): Unit => {
  let unit = start;
  for (let step = 0; step < 60; step += 1) {
    const next = getUnitTypeView(unit)
      .filter((v) => v.showsCounter)
      .reduce((u, v) => (u === unit ? applyTypeCountChange(unit, v.id, 1) : u), unit);
    if (next === unit) break;
    unit = next;
  }
  return unit;
};

/** Every add click on the screen, over and over until none changes anything. */
const filled = (start: Unit, prefer?: RegExp): Unit => {
  let unit = start;
  for (let pass = 0; pass < 4; pass += 1) {
    getModelTypes(unit).forEach((type) => {
      if (isSingleModelType(unit, type)) {
        type.members[0].availableOptions
          .filter((o) => prefer === undefined || prefer.test(o.name ?? o.id))
          .forEach((o) => {
            unit = applyTypeWargearChange(unit, type.id, o.id, 'select');
          });
        return;
      }
      getUnitTypeView(unit, type.id)[0]
        .items.filter((i) => prefer === undefined || prefer.test(i.key))
        .forEach((item) => {
          for (let n = 0; n < 40; n += 1) {
            const next = applyTypeItemChange(unit, type.id, item.key, 'add');
            if (next === unit) break;
            unit = next;
          }
        });
    });
  }
  return unit;
};

const limitNamed = (unit: Unit, name: string) => {
  const state = evaluateSharedLimits(unit, {
    composition: unit.composition!,
    wargear: unit.wargear ?? {},
  }).find((s) => s.name === name);
  if (state === undefined) throw new Error('no limit ' + name);
  return state;
};

const limited = units.filter((u) => u.sharedLimits !== undefined);

describe('shared limits in the public data', () => {
  it('a new unit of every datasheet breaks none', () => {
    expect(units.length).toBeGreaterThan(1700);
    const broken = units.filter((u) => u.modelGroups && breaches(createArmyUnit(u)).length > 0);
    expect(broken.map((u) => `${u.faction} ${u.id}`)).toEqual([]);
  });

  it('there are limits to test', () => {
    expect(limited.length).toBeGreaterThan(80);
  });

  it('no add click or "+" passes one', () => {
    const over: string[] = [];
    limited.forEach((sheet) => {
      [createArmyUnit(sheet), grown(createArmyUnit(sheet))].forEach((start) => {
        const unit = filled(start);
        if (breaches(unit).length > 0) over.push(`${sheet.faction} ${sheet.id}`);
      });
    });
    expect(Array.from(new Set(over))).toEqual([]);
  }, 120_000);

  it('Chaos Bikers: a maximum on a group of model entries', () => {
    const unit = filled(
      grown(createArmyUnit(realUnit('Chaos Space Marines', 'chaos-bikers'))),
      /flamer|melta/i
    );
    const pool = limitNamed(
      unit,
      'Biker w/ flamer / Biker w/ meltagun / Biker w/ plasma gun / Biker w/ combi-weapon'
    );
    expect([pool.count, pool.max]).toEqual([2, 2]);
  });

  it('Chosen: one cap over the champion and the squad', () => {
    const unit = filled(grown(createArmyUnit(realUnit('Chaos Space Marines', 'chosen'))), /fist/i);
    expect(size(unit)).toBe(10);
    const fists = limitNamed(unit, 'Power fist');
    expect([fists.count, fists.max]).toEqual([2, 2]);
  });

  it('Termagants: none below ten models, one from ten, two from twenty', () => {
    const sheet = realUnit('Tyranids', 'termagants');
    expect(limitNamed(createArmyUnit(sheet), 'Spike rifle').max).toBe(1);
    const big = filled(grown(createArmyUnit(sheet)), /spike/i);
    expect([size(big), limitNamed(big, 'Spike rifle').count]).toEqual([20, 2]);
  });

  it('Sword Brethren: the Thunder Hammer, none below five, one from five, two from ten', () => {
    const sheet = realUnit('Black Templars', 'sword-brethren-squad');
    const small = filled(createArmyUnit(sheet), /hammer/i);
    expect(size(small)).toBe(4);
    expect(limitNamed(small, 'Thunder Hammer').count).toBe(0);
    const five = filled(applyTypeCountChange(small, getUnitTypeView(small)[0].id, 1), /hammer/i);
    expect([size(five), limitNamed(five, 'Thunder Hammer').count]).toEqual([5, 1]);
    const big = filled(grown(createArmyUnit(sheet)), /hammer/i);
    expect(limitNamed(big, 'Thunder Hammer').count).toBe(2);
  });

  it('Reavers: a second Cluster Caltrops is refused below six models', () => {
    (['Drukhari', 'Aeldari'] as const).forEach((faction) => {
      const sheet = units.find((u) => u.faction === faction && /^(ynnari-)?reavers$/.test(u.id));
      const unit = filled(createArmyUnit(sheet!), /caltrops|talon/i);
      expect(breaches(unit)).toEqual([]);
      expect(collectFindings(unit, unit.composition!, unit.wargear)).toEqual([]);
      expect(limitNamed(unit, 'Cluster Caltrops / Grav Talon').count).toBe(1);
    });
  });

  it('Deathwatch Veterans: never a second Watch Sergeant', () => {
    const sheet = realUnit('Deathwatch', 'deathwatch-veterans');
    const unit = filled(grown(createArmyUnit(sheet)));
    expect(limitNamed(unit, 'Watch Sergeant loadout').count).toBe(1);
  });

  it('Knight Destrier: never two of one melee weapon', () => {
    const sheet = realUnit('Imperial Knights', 'knight-destrier');
    const unit = filled(createArmyUnit(sheet), /spear/i);
    expect(limitNamed(unit, 'Thundershock spear').count).toBe(1);
  });

  it('Helbrute: not both the hammer and the scourge', () => {
    const sheet = realUnit('Death Guard', 'helbrute');
    const unit = filled(createArmyUnit(sheet), /scourge|hammer/i);
    expect(limitNamed(unit, 'Power scourge / Helbrute hammer').count).toBe(1);
  });

  it('Death Guard Cultists: one of each special weapon at ten models', () => {
    let unit = createArmyUnit(realUnit('Death Guard', 'death-guard-cultists-legends'));
    const type = getUnitTypeView(unit).find((v) => v.items.some((i) => i.key === 'flamer'))!.id;
    ['flamer', 'heavy stubber', 'grenade launcher'].forEach((key) => {
      const next = applyTypeItemChange(unit, type, key, 'add');
      expect(next).not.toBe(unit);
      unit = next;
    });
    expect(breaches(unit)).toEqual([]);
  });

  it('a saved unit over a limit keeps its picks and is warned about', () => {
    const sheet = realUnit('Imperial Knights', 'knight-destrier');
    const two: Unit = {
      ...createArmyUnit(sheet),
      wargear: {
        'knight-destrier': {
          'chastiser-gatling-cannon-thundershock-spear': 1,
          'frag-bombard-thundershock-spear': 1,
        },
      },
    };
    expect(breaches(two)).toEqual([expect.objectContaining({ kind: 'sharedOver', count: 2 })]);
  });
});
