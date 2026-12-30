import { describe, expect, it } from 'vitest';
import type { AllyRules } from '../editions/types';
import type { AllyGroup, Army, Unit } from '../types/army';
import { getAllyBreaches, getUnalignedPointsCap } from './allyLimits';
import { getArmyChangeError, keepWithinArmyLimits } from './armyLimits';
import { getEdition } from '../editions/registry';
import { TENTH_ALLY_RULES } from '../editions/tenthAllyRules';
import { fakeSheet } from './testEditions';

// Invented sizes and prices: only the boundaries of the edition's own table are read from it.
const rules: AllyRules = {
  unalignedPointsCaps: [
    { armyPointsUpTo: 1000, points: 100 },
    { armyPointsUpTo: 2000, points: 200 },
    { armyPointsUpTo: Infinity, points: 300 },
  ],
  titans: 1,
};

const [SMALL, MIDDLE, LARGE] = TENTH_ALLY_RULES.unalignedPointsCaps.map((cap) => cap.points);

const ally = (id: string, allyGroup: AllyGroup, points: number, extra: Partial<Unit> = {}): Unit =>
  fakeSheet(id, 'Orks', points, { allyGroup, totalPoints: points, ...extra });
const unaligned = (id: string, points: number): Unit => ally(id, 'unaligned', points);
const titan = (id: string): Unit => ally(id, 'titan', 1);

const army = (alliedUnits: Unit[], points = 2000): Army => ({
  id: 'a',
  armyName: 'Test',
  edition: '10th',
  faction: 'Orks',
  detachment: 'War Horde',
  points,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits,
});

const kinds = (of: Army) => getAllyBreaches(of, rules).map((breach) => breach.kind);

describe('the Unaligned points cap', () => {
  it('goes by the army points limit, each row up to and including its own', () => {
    expect([1, 1000, 1001, 2000, 2001, 4000].map((p) => getUnalignedPointsCap(p, rules))).toEqual([
      100, 100, 200, 200, 300, 300,
    ]);
  });

  it('allows exactly the cap and breaks at one over, counting every Unaligned unit', () => {
    expect(kinds(army([unaligned('a', 120), unaligned('b', 80)]))).toEqual([]);
    expect(kinds(army([unaligned('a', 120), unaligned('b', 81)]))).toEqual(['unaligned-points']);
    expect(kinds(army([unaligned('a', 101)], 1000))).toEqual(['unaligned-points']);
  });

  it('reads them from any section and ignores other units', () => {
    const other = fakeSheet('boyz', 'Orks', 500, { totalPoints: 500 });
    const spread = { ...army([other]), otherDatasheets: [unaligned('a', 201)] };
    expect(kinds(spread)).toEqual(['unaligned-points']);
    expect(kinds(army([other]))).toEqual([]);
  });
});

describe('the Titan limits', () => {
  it('allows one Titan, not two', () => {
    expect(kinds(army([titan('a')]))).toEqual([]);
    expect(kinds(army([titan('a'), titan('b')]))).toEqual(['titan-count']);
  });

  it('keeps a Titan and Unaligned Forces apart', () => {
    expect(kinds(army([titan('a'), unaligned('b', 1)]))).toEqual(['titan-with-unaligned']);
  });
});

describe('refusing allied units (10th edition)', () => {
  const over = `An army of this size can have no more than ${MIDDLE} points of Unaligned Forces.`;
  const refused = (current: Army, next: Army) => getArmyChangeError(current, next);

  it('takes a unit up to the cap and refuses the first point over', () => {
    const empty = army([]);
    const full = army([unaligned('a', MIDDLE)]);
    expect(refused(empty, full)).toBeNull();
    expect(keepWithinArmyLimits(empty, full)).toBe(full);
    const more = army([unaligned('a', MIDDLE), unaligned('b', 1)]);
    expect(refused(full, more)).toBe(over);
    expect(keepWithinArmyLimits(full, more)).toBe(full);
  });

  it('refuses an edit that raises a unit over the cap, such as a size or gear change', () => {
    const full = army([unaligned('a', MIDDLE)]);
    expect(refused(full, army([unaligned('a', MIDDLE + 1)]))).toBe(over);
  });

  it('refuses a second Titan and a mix of Titan and Unaligned Forces, whichever came first', () => {
    const withTitan = army([titan('a')]);
    expect(refused(withTitan, army([titan('a'), titan('b')]))).toBe(
      'An army can have only one Titan.'
    );
    const mixed = "A Titan and Unaligned Forces can't be in the same army.";
    expect(refused(withTitan, army([titan('a'), unaligned('b', 1)]))).toBe(mixed);
    expect(refused(army([unaligned('b', 1)]), army([unaligned('b', 1), titan('a')]))).toBe(mixed);
  });

  it('lets an army already over a limit be edited and reduced, but not made worse', () => {
    const saved = army([unaligned('a', SMALL), unaligned('b', LARGE)], 1000);
    expect(refused(saved, { ...saved, armyName: 'Renamed' })).toBeNull();
    expect(refused(saved, army([unaligned('a', SMALL)], 1000))).toBeNull();
    const boyz = fakeSheet('boyz', 'Orks', 10, { totalPoints: 10 });
    expect(refused(saved, { ...saved, battleline: [boyz] })).toBeNull();
    expect(refused(saved, { ...saved, alliedUnits: [...saved.alliedUnits, unaligned('c', 1)] })).toBe(
      `An army of this size can have no more than ${SMALL} points of Unaligned Forces.`
    );

    const titans = army([titan('a'), titan('b'), unaligned('c', 1)]);
    expect(refused(titans, army([titan('a'), unaligned('c', 1)]))).toBeNull();
    expect(refused(titans, army([...titans.alliedUnits, titan('d')]))).toBe(
      'An army can have only one Titan.'
    );
    expect(refused(titans, army([...titans.alliedUnits, unaligned('e', 1)]))).toContain('Titan');
  });

  it('does not refuse a lower points limit, which only leaves the army over it', () => {
    const before = army([unaligned('a', MIDDLE)]);
    const lowered = { ...before, points: 1000 };
    expect(refused(before, lowered)).toBeNull();
    expect(getAllyBreaches(lowered, TENTH_ALLY_RULES)).toHaveLength(1);
  });

  it('has no such limits in 11th edition', () => {
    expect(getEdition('11th').allyRules).toBeNull();
    const eleventh: Army = { ...army([]), edition: '11th' };
    const next: Army = { ...eleventh, alliedUnits: [titan('a'), titan('b')] };
    expect(refused(eleventh, next)).toBeNull();
  });
});
