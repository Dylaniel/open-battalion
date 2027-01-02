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

  it('grows Cadian Shock Troops from 10 to 20 with warnings and gated vox, then shrinks cleanly in both orders', () => {
    const sheet = loadUnit('astra-militarum', 'Cadian Shock Troops');
    let u = createArmyUnit(sheet);
    expect(getUnitTypeWarnings(u)).toEqual([]);
    const trooper = 'shock-trooper';
    const sergeant = 'shock-trooper-sergeant';
    const vox = 'shock-trooper-w-vox-caster';
    // At 10 models, adding a 2nd sergeant moves to 11 models (the 20-model tier), where
    // the branch-0 cap (<= 10 models) lifts so the player can build toward 20.
    const tier20 = sheet.pointTiers?.find(
      (tier) =>
        tier.composition !== null &&
        Object.values(tier.composition).reduce((a, b) => a + b, 0) === 20
    );
    expect(tier20?.points).toBeDefined();
    const at11 = applyTypeCountChange(u, sergeant, 1);
    expect(at11.composition?.[sergeant]).toBe(2);
    expect(at11.totalPoints).toBe(tier20!.points);
    // Take 1 vox-caster at 10 models, then grow troopers 10 -> 19: emits a non-blocking
    // minimum warning for the 2nd sergeant AND keeps the 2nd vox-caster locked until 20 models.
    const voxItem = (unit: Unit) =>
      getUnitTypeView(unit)
        .find((v) => v.id === trooper)
        ?.items.find((i) => i.name.toLowerCase().includes('vox-caster'));
    const voxKey = voxItem(u)!.key;
    let withVox = applyTypeItemChange(u, trooper, voxKey, 'add');
    expect(withVox.composition?.[vox]).toBe(1);
    for (let i = 0; i < 9; i += 1) {
      withVox = applyTypeCountChange(withVox, trooper, 1);
      const total = Object.values(withVox.composition ?? {}).reduce((a, b) => a + b, 0);
      expect(total).toBe(11 + i);
      const warnings = getUnitTypeWarnings(withVox);
      expect(
        warnings.some(
          (w) => w.includes('Shock Trooper Sergeant') && w.includes('below its minimum of 2')
        )
      ).toBe(true);
      expect(voxItem(withVox)?.canAdd).toBe(false);
      expect(applyTypeItemChange(withVox, trooper, voxKey, 'add')).toBe(withVox);
    }
    expect(Object.values(withVox.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(19);
    // Starting with 0 vox-casters and growing to 19 allows adding the 1st vox-caster, not a 2nd.
    for (let i = 0; i < 9; i += 1) {
      u = applyTypeCountChange(u, trooper, 1);
      expect(
        getUnitTypeWarnings(u).some(
          (w) => w.includes('Shock Trooper Sergeant') && w.includes('below its minimum of 2')
        )
      ).toBe(true);
    }
    expect(Object.values(u.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(19);
    const oneVox19 = applyTypeItemChange(u, trooper, voxKey, 'add');
    expect(oneVox19.composition?.[vox]).toBe(1);
    expect(voxItem(oneVox19)?.canAdd).toBe(false);
    // Reaches 20 by adding the 2nd sergeant, clearing warnings and unlocking the 2nd vox-caster.
    const with2 = applyTypeCountChange(u, sergeant, 1);
    expect(Object.values(with2.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(20);
    expect(with2.composition?.[sergeant]).toBe(2);
    expect(getUnitTypeWarnings(with2)).toEqual([]);
    let twoVox = applyTypeItemChange(with2, trooper, voxKey, 'add');
    twoVox = applyTypeItemChange(twoVox, trooper, voxKey, 'add');
    expect(twoVox.composition?.[vox]).toBe(2);
    expect(getUnitTypeWarnings(twoVox)).toEqual([]);
    // With 2 vox-casters at 20 models, 19 allow one: a "-" takes a vox-caster model, or, for the
    // sergeant, puts one back to being a plain trooper (task 21.93).
    expect(applyTypeCountChange(twoVox, trooper, -1).composition?.[vox]).toBe(1);
    const lessSergeant = applyTypeCountChange(twoVox, sergeant, -1);
    expect(lessSergeant.composition?.[sergeant]).toBe(1);
    expect(lessSergeant.composition?.[vox]).toBe(1);
    // Removing the 2nd vox-caster first works too.
    const oneVox20 = applyTypeItemChange(twoVox, trooper, voxKey, 'remove');
    expect(oneVox20.composition?.[vox]).toBe(1);
    expect(applyTypeCountChange(oneVox20, trooper, -1)).not.toBe(oneVox20);
    // Shrinking 20 -> 10 works cleanly Troopers-first with 0 warnings at 10.
    let troopersFirst = with2;
    for (let i = 0; i < 9; i += 1) {
      troopersFirst = applyTypeCountChange(troopersFirst, trooper, -1);
    }
    expect(Object.values(troopersFirst.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(11);
    troopersFirst = applyTypeCountChange(troopersFirst, sergeant, -1);
    expect(Object.values(troopersFirst.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(10);
    expect(getUnitTypeWarnings(troopersFirst)).toEqual([]);
    // Shrinking 20 -> 10 works cleanly Sergeant-first with 0 warnings at 10.
    let sgtFirst = applyTypeCountChange(with2, sergeant, -1);
    expect(sgtFirst.composition?.[sergeant]).toBe(1);
    expect(getUnitTypeWarnings(sgtFirst).some((w) => w.includes('below its minimum of 2'))).toBe(
      true
    );
    for (let i = 0; i < 9; i += 1) {
      sgtFirst = applyTypeCountChange(sgtFirst, trooper, -1);
    }
    expect(Object.values(sgtFirst.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(10);
    expect(getUnitTypeWarnings(sgtFirst)).toEqual([]);
  });

  it('warns for the 2nd Hunting Wolf and gates Instigator Bolt Carbine on Wolf Scouts', () => {
    const sheet = loadUnit('space-wolves', 'Wolf Scouts');
    let u = createArmyUnit(sheet);
    expect(getUnitTypeWarnings(u)).toEqual([]);
    const scout = 'wolf-scout';
    const wolf = 'hunting-wolf';
    const carbineItem = (unit: Unit) =>
      getUnitTypeView(unit)
        .find((v) => v.id === scout)
        ?.items.find((i) => i.name.toLowerCase().includes('instigator'));
    // Growing Wolf Scouts 6 -> 11 emits a minimum warning for the 2nd Hunting Wolf and keeps
    // Instigator Bolt Carbine locked (max 0) until 12 models.
    for (let i = 0; i < 5; i += 1) {
      u = applyTypeCountChange(u, scout, 1);
      expect(Object.values(u.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(7 + i);
      expect(
        getUnitTypeWarnings(u).some(
          (w) => w.includes('Hunting Wolf') && w.includes('below its minimum of 2')
        )
      ).toBe(true);
      expect(carbineItem(u)?.canAdd ?? false).toBe(false);
    }
    // Adding the 2nd Hunting Wolf reaches 12 models, clears the warning, and unlocks the carbine.
    const at12 = applyTypeCountChange(u, wolf, 1);
    expect(Object.values(at12.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(12);
    expect(getUnitTypeWarnings(at12)).toEqual([]);
    expect(carbineItem(at12)?.canAdd).toBe(true);
    // Shrinking 12 -> 6 works cleanly with 0 warnings at 6.
    let cur = at12;
    for (let i = 0; i < 6; i += 1) {
      const dec = getUnitTypeView(cur).find((v) => v.showsCounter && v.canDecrease);
      expect(dec).toBeDefined();
      cur = applyTypeCountChange(cur, dec!.id, -1);
    }
    expect(Object.values(cur.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(6);
    expect(getUnitTypeWarnings(cur)).toEqual([]);
  });

  it.each([
    ['agents-of-the-imperium', 'Aquila Kill Team'],
    ['astra-militarum', 'Cadian Shock Troops'],
    ['astra-militarum', 'Catachan Jungle Fighters'],
    ['astra-militarum', 'Death Korps of Krieg'],
    ['deathwatch', 'Decimus Kill Team'],
    ['genestealer-cults', 'Cadian Shock Troops'],
    ['genestealer-cults', 'Catachan Jungle Fighters'],
    ['genestealer-cults', 'Death Korps of Krieg'],
    ['orks', 'Burna Boyz'],
    ['orks', 'Gretchin'],
    ['orks', 'Lootas'],
    ['orks', 'Squighog Boyz'],
    ['space-wolves', 'Wolf Scouts'],
  ])('grows min -> max and shrinks max -> min cleanly by clicks on %s / %s', (slug, name) => {
    const sheet = loadUnit(slug, name);
    const tierTotals = (sheet.pointTiers ?? []).map((t) =>
      Object.values(t.composition ?? {}).reduce((a, b) => a + b, 0)
    );
    const minTotal = Math.min(...tierTotals);
    const maxTotal = Math.max(...tierTotals);
    let u = createArmyUnit(sheet);
    expect(Object.values(u.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(minTotal);
    expect(getUnitTypeWarnings(u)).toEqual([]);
    for (let i = minTotal; i < maxTotal; i += 1) {
      const inc = getUnitTypeView(u).find((v) => v.canIncrease);
      expect(inc, `step ${i} -> ${i + 1} on ${slug}/${name}`).toBeDefined();
      u = applyTypeCountChange(u, inc!.id, 1);
    }
    expect(Object.values(u.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(maxTotal);
    expect(getUnitTypeWarnings(u)).toEqual([]);
    for (let i = maxTotal; i > minTotal; i -= 1) {
      const dec = getUnitTypeView(u).find((v) => v.canDecrease);
      expect(dec, `step ${i} -> ${i - 1} on ${slug}/${name}`).toBeDefined();
      u = applyTypeCountChange(u, dec!.id, -1);
    }
    expect(Object.values(u.composition ?? {}).reduce((a, b) => a + b, 0)).toBe(minTotal);
    expect(getUnitTypeWarnings(u)).toEqual([]);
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
