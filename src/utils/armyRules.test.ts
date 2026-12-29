import { describe, expect, it } from 'vitest';
import type { ArmyRules } from '../editions/types';
import type { Army, Unit } from '../types/army';
import {
  assignForcedWarlord,
  getExclusionBreaches,
  getExclusionGrowthError,
  getWarlordBreach,
  getWarlordRefusal,
  reassignForcedWarlord,
} from './armyRules';

const rules: ArmyRules = {
  mustBeWarlord: ['Boss', 'Chief', 'Both'],
  neverWarlord: ['Grot', 'Both'],
  neverWarlordIn: { Orks: ['Guest'] },
  warlordBarLiftedBy: { Orks: { Sneaky: ['Grot'] } },
  exclusions: [{ units: ['Loner [Legends]'], excludes: ['Rival', 'Foe'] }],
};

const unit = (name: string, isWarlord = false, id = name): Unit =>
  ({ id, name, isWarlord }) as Unit;
const army = (characters: Unit[], faction = 'Orks'): Army =>
  ({ faction, characters, battleline: [] }) as unknown as Army;

describe('getExclusionBreaches', () => {
  it('lists each pair present, matched without case or the [Legends] tag', () => {
    const breaches = getExclusionBreaches(
      army([unit('loner'), unit('Rival'), unit('Rival', false, 'r2'), unit('Foe')]),
      rules
    );
    expect(breaches.map((b) => [b.message, b.count])).toEqual([
      ["loner and Rival can't be in the same army.", 3],
      ["loner and Foe can't be in the same army.", 2],
    ]);
  });

  it('refuses only a new pair or more units in one', () => {
    const broken = army([unit('Loner'), unit('Rival')]);
    const more = army([...broken.characters, unit('Rival', false, 'r2')]);
    expect(getExclusionGrowthError(broken, more, rules)).toContain('Rival');
    expect(getExclusionGrowthError(more, broken, rules)).toBeNull();
    const unrelated = army([...broken.characters, unit('Boyz')]);
    expect(getExclusionGrowthError(broken, unrelated, rules)).toBeNull();
  });
});

describe('the Warlord', () => {
  it('counts a unit both barred and bound as barred', () => {
    expect(getWarlordRefusal(army([unit('Both'), unit('Nob')]), unit('Both'), rules)).toBe(
      "Both can't be your Warlord."
    );
    expect(getWarlordRefusal(army([unit('Both'), unit('Nob')]), unit('Nob'), rules)).toBeNull();
  });

  it('names every unit that must be Warlord in a refusal', () => {
    const target = army([unit('Boss'), unit('Chief'), unit('Nob')]);
    expect(getWarlordRefusal(target, unit('Nob'), rules)).toBe(
      "Nob can't be your Warlord while Boss and Chief are in the army."
    );
    expect(getWarlordRefusal(target, unit('Chief'), rules)).toBeNull();
  });

  it('reads a faction bar only in that faction', () => {
    expect(getWarlordRefusal(army([]), unit('Guest'), rules)).not.toBeNull();
    expect(getWarlordRefusal(army([], 'Necrons'), unit('Guest'), rules)).toBeNull();
    expect(getWarlordRefusal(army([], '__proto__'), unit('Guest'), rules)).toBeNull();
  });

  it('lifts a bar only for that faction and detachment', () => {
    const inDetachment = (faction: string, detachment: string): Army => ({
      ...army([], faction),
      detachment,
    });
    expect(getWarlordRefusal(inDetachment('Orks', 'Sneaky'), unit('Grot'), rules)).toBeNull();
    for (const [faction, detachment] of [
      ['Orks', 'Loud'],
      ['Necrons', 'Sneaky'],
      ['Orks', 'constructor'],
    ]) {
      const target = inDetachment(faction, detachment);
      expect(getWarlordRefusal(target, unit('Grot'), rules)).not.toBeNull();
    }
  });

  it('reports a barred Warlord and an unmarked unit that must be', () => {
    expect(getWarlordBreach(army([unit('Grot', true), unit('Boss')]), rules)).toEqual({
      barred: ['Grot'],
      forced: 'Boss must be your Warlord.',
      allBarred: false,
    });
    expect(getWarlordBreach(army([unit('Grot')]), rules).allBarred).toBe(true);
    expect(getWarlordBreach(army([]), rules).allBarred).toBe(false);
  });

  it('marks only the added unit, and after a delete only a single one', () => {
    const two = army([unit('Boss'), unit('Chief')]);
    const assigned = assignForcedWarlord(two, 'Chief', rules);
    expect(assigned.army.characters.map((u) => u.isWarlord)).toEqual([false, true]);
    expect(assignForcedWarlord(two, 'other', rules).army).toBe(two);
    expect(reassignForcedWarlord(two, rules).army).toBe(two);
    expect(reassignForcedWarlord(army([unit('Boss')]), rules).notice).toContain('Boss');
  });
});
