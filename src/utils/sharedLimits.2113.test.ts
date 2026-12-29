import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import type { Unit } from '@/types/army';
import { createArmyUnit } from './unitUtils';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
  getUnitTypeWarnings,
} from './unitTypeWargear';

const DATA_DIR = path.join(__dirname, '../data/public/factions-v3');
const loadUnit = (slug: string, name: string): Unit => {
  const list = JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${slug}.json`), 'utf8')) as Unit[];
  const found = list.find((u) => u.name === name);
  if (found === undefined) throw new Error(`Missing unit: ${slug} / ${name}`);
  return found;
};

describe('shared limits and size bounds on 21.13 real public units', () => {
  it('enforces tiered error-message caps on Blightlord Terminators at 3, 5, and 10 models', () => {
    const sheet = loadUnit('death-guard', 'Blightlord Terminators');
    let u = createArmyUnit(sheet);
    expect(getUnitTypeWarnings(u)).toEqual([]);
    const flailLimit = u.sharedLimits?.find((s) => s.id === 'blightlord-terminator-w-flail');
    expect(flailLimit?.limitModifiers?.map((m) => m.value)).toEqual([1, 0]);
    const ccwSpewer = u.sharedLimits?.find(
      (s) => s.id === 'blightlord-terminator-w-plague-spewer-and-ccw'
    );
    expect(ccwSpewer?.limitModifiers?.[0]).toMatchObject({ field: 'max', op: 'set', value: 0 });
    // Combi-weapon merges max 6 constraint with tiered error cap (3 under 10, 0 under 5).
    const combi = u.sharedLimits?.find((s) => s.id === 'combi-weapon');
    expect(combi?.max).toBe(6);
    expect(combi?.limitModifiers?.map((m) => m.value)).toEqual([3, 0]);
    // Fresh 3-model squad grows smoothly to 10 models.
    for (let i = 0; i < 7; i += 1) {
      const view = getUnitTypeView(u).find((v) => v.showsCounter && v.canIncrease);
      expect(view).toBeDefined();
      u = applyTypeCountChange(u, view!.id, 1);
    }
    const total = Object.values(u.composition ?? {}).reduce((a, b) => a + b, 0);
    expect(total).toBe(10);
  });

  it('grows Cadian Shock Troops from 10 to 20 with a warning for the 2nd sergeant, then back to 10', () => {
    const sheet = loadUnit('astra-militarum', 'Cadian Shock Troops');
    let u = createArmyUnit(sheet);
    expect(getUnitTypeWarnings(u)).toEqual([]);
    const trooper = 'shock-trooper';
    const sergeant = 'shock-trooper-sergeant';
    // At 10 models, adding a 2nd sergeant moves to 11 models (the 20-model tier), where
    // the branch-0 cap (<= 10 models) lifts so the player can build toward 20.
    const tier20 = sheet.pointTiers?.find(
      (tier) => Object.values(tier.composition).reduce((a, b) => a + b, 0) === 20
    );
    expect(tier20?.points).toBeDefined();
    const at11 = applyTypeCountChange(u, sergeant, 1);
    expect(at11.composition?.[sergeant]).toBe(2);
    expect(at11.totalPoints).toBe(tier20!.points);
    // Growing troopers 10 -> 19 works cleanly (1 sergeant + 18 troopers; branch-0 max is <= 10).
    for (let i = 0; i < 9; i += 1) {
      u = applyTypeCountChange(u, trooper, 1);
    }
    expect(Object.values(u.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(19);
    // Reaches 20 by adding the 2nd sergeant, with no warning.
    const with2 = applyTypeCountChange(u, sergeant, 1);
    expect(Object.values(with2.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(20);
    expect(with2.composition?.[sergeant]).toBe(2);
    expect(getUnitTypeWarnings(with2)).toEqual([]);
    // At 20 models with only 1 sergeant (e.g. a saved unit or adding a 2nd vox-caster -> 20 models),
    // the branch-1 minimum warns instead of refusing to load.
    const oneSgt20: Unit = {
      ...with2,
      composition: {
        ...with2.composition,
        [sergeant]: 1,
        'shock-trooper-w-vox-caster': 1,
      },
    };
    expect(Object.values(oneSgt20.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(20);
    expect(getUnitTypeWarnings(oneSgt20).some((w) => w.includes('minimum'))).toBe(true);
    // Shrinking back to 10 works cleanly.
    let cur = with2;
    for (let i = 0; i < 10; i += 1) {
      const dec = getUnitTypeView(cur).find((v) => v.showsCounter && v.canDecrease);
      expect(dec).toBeDefined();
      cur = applyTypeCountChange(cur, dec!.id, -1);
    }
    expect(Object.values(cur.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(10);
  });

  it('enforces the shared Core minimum on Deathwatch Indomitor Kill Team and Proteus Kill Team [Legends]', () => {
    const indomitor = createArmyUnit(loadUnit('deathwatch', 'Indomitor Kill Team'));
    expect(indomitor.sharedLimits?.some((s) => s.min === 3)).toBe(true);
    expect(getUnitTypeWarnings(indomitor)).toEqual([]);

    const proteus = createArmyUnit(
      loadUnit('agents-of-the-imperium', 'Proteus Kill Team [Legends]')
    );
    expect(proteus.sharedLimits?.some((s) => s.min === 5)).toBe(true);
    const vetView = getUnitTypeView(proteus).find((v) => v.id === 'kill-team-veteran');
    expect(vetView?.kind).toBe('pool');
    expect(vetView?.canIncrease).toBe(true);
  });

  it('enforces champion-scoped max on Legionaries (cannot take two plasma pistols)', () => {
    const sheet = loadUnit('chaos-space-marines', 'Legionaries');
    let u = createArmyUnit(sheet);
    const champ = u.modelGroups!['aspiring-champion'];
    const p1 = champ.availableOptions.find((o) =>
      o.id.includes('replace-bolt-pistol-plasma-pistol')
    )!;
    const p2 = champ.availableOptions.find((o) => o.id.includes('replace-boltgun-plasma-pistol'))!;
    u = applyTypeWargearChange(u, champ.typeId ?? champ.id, p1.id, 'select');
    const second = applyTypeItemChange(u, champ.typeId ?? champ.id, p2.id, 'add');
    expect(second).toBe(u);
  });

  it('enforces Wolf Guard Pack Leader [Legends] multi-group loadout max without warning when empty', () => {
    const sheet = loadUnit('space-wolves', 'Wolf Guard Pack Leader [Legends]');
    let u = createArmyUnit(sheet);
    expect(getUnitTypeWarnings(u)).toEqual([]);
    const loadout = u.sharedLimits?.find((s) => s.id === 'loadout');
    expect(loadout?.min).toBeUndefined();
    expect(loadout?.max).toBe(2);
    // Putting down starting picks produces no minimum warning.
    u = { ...u, wargear: {} };
    expect(getUnitTypeWarnings(u).some((w) => w.includes('below its minimum'))).toBe(false);
  });

  it('closes Overlord resurrection orb while tachyon arrow bundle is held', () => {
    const sheet = loadUnit('necrons', 'Overlord');
    const u = createArmyUnit(sheet);
    expect(getUnitTypeWarnings(u)).toEqual([]);
    const orbGroup = u.modelGroups!.overlord.wargearGroups?.find(
      (g) => g.id === 'resurrection-orb'
    );
    expect(orbGroup?.limitModifiers?.[0]).toMatchObject({ field: 'max', op: 'set', value: 0 });
    const after = applyTypeWargearChange(u, 'overlord', 'resurrection-orb', 'add');
    expect(after).toBe(u);
  });
});
