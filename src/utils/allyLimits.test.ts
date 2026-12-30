import { describe, expect, it } from 'vitest';
import type { AllyRules } from '../editions/types';
import type { AllyGroup, Army, Unit } from '../types/army';
import { getAllyBreaches, getUnalignedPointsCap } from './allyLimits';
import { addUnit, deleteUnit, duplicateUnit, makeWarlord } from './armyActions';
import { getArmyCompositionWarnings } from './armyCompositionWarnings';
import { importArmy } from './armyImport';
import { serializeArmy } from './armyIO';
import { getArmyChangeError, keepWithinArmyLimits } from './armyLimits';
import {
  assignForcedWarlord,
  getWarlordBreach,
  getWarlordRefusal,
  reassignForcedWarlord,
} from './armyRules';
import { FakeStorage } from './fakeStorage';
import { loadArmiesFromStorage, saveArmiesToStorage } from './storedArmies';
import { getEdition } from '../editions/registry';
import { TENTH_ALLY_RULES } from '../editions/tenthAllyRules';
import { TENTH_ARMY_RULES } from '../editions/tenthWarlordRules';
import { createRealDataLoader, HAS_REAL_DATA } from './testRealData';
import { fakeSheet } from './testEditions';
import { applyTypeCountChange, applyTypeWargearChange } from './unitTypeWargear';
import { copyArmyUnit, createArmyUnit } from './unitUtils';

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

  it('gives the smallest cap to a limit that is not a finite number', () => {
    expect([NaN, Infinity, -Infinity].map((p) => getUnalignedPointsCap(p, rules))).toEqual([
      100, 100, 100,
    ]);
    expect(getUnalignedPointsCap(NaN, TENTH_ALLY_RULES)).toBe(SMALL);
    expect(kinds(army([unaligned('a', 101)], NaN))).toEqual(['unaligned-points']);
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
    expect(
      refused(saved, { ...saved, alliedUnits: [...saved.alliedUnits, unaligned('c', 1)] })
    ).toBe(`An army of this size can have no more than ${SMALL} points of Unaligned Forces.`);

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

  it('has no such limits or warnings in 11th edition', () => {
    const eleventhEdition = getEdition('11th');
    expect(eleventhEdition.allyRules).toBeNull();
    const eleventh: Army = { ...army([]), edition: '11th' };
    const next: Army = {
      ...eleventh,
      alliedUnits: [titan('a'), titan('b'), unaligned('u', LARGE + 1)],
    };
    expect(refused(eleventh, next)).toBeNull();
    expect(eleventhEdition.getCompositionWarnings(next)).toEqual([]);
    expect(getArmyCompositionWarnings(next).filter((w) => w.kind === 'ally-limit')).toEqual([]);
  });

  it('emits matching ally-limit warnings in 10th edition and clears them at the boundary', () => {
    const tenthEdition = getEdition('10th');
    const atCap = army([unaligned('a', MIDDLE)]);
    expect(
      tenthEdition.getCompositionWarnings(atCap).filter((w) => w.kind === 'ally-limit')
    ).toEqual([]);
    const overCap = army([unaligned('a', MIDDLE + 1)]);
    expect(
      tenthEdition
        .getCompositionWarnings(overCap)
        .filter((w) => w.kind === 'ally-limit')
        .map((w) => w.message)
    ).toEqual(getAllyBreaches(overCap, TENTH_ALLY_RULES).map((b) => b.message));
    const mixed = army([titan('t'), unaligned('u', 1)]);
    expect(
      tenthEdition
        .getCompositionWarnings(mixed)
        .filter((w) => w.kind === 'ally-limit')
        .map((w) => w.message)
    ).toEqual(getAllyBreaches(mixed, TENTH_ALLY_RULES).map((b) => b.message));
    const twoTitans = army([titan('t1'), titan('t2')]);
    expect(
      tenthEdition
        .getCompositionWarnings(twoTitans)
        .filter((w) => w.kind === 'ally-limit')
        .map((w) => w.message)
    ).toEqual(getAllyBreaches(twoTitans, TENTH_ALLY_RULES).map((b) => b.message));
  });

  it('never lets an allied Character be Warlord or be picked automatically', () => {
    const ambull = ally('ambull-legends', 'unaligned', 10, {
      name: 'Ambull [Legends]',
      role: 'HQ',
    });
    const archivist = ally('the-archivist-legends', 'unaligned', 20, {
      name: 'The Archivist [Legends]',
      role: 'HQ',
    });
    const sole = { ...army([]), characters: [ambull, archivist] };
    expect(getWarlordRefusal(sole, ambull, TENTH_ARMY_RULES)).toBe(
      "Ambull [Legends] can't be your Warlord."
    );
    expect(getWarlordRefusal(sole, archivist, TENTH_ARMY_RULES)).toBe(
      "The Archivist [Legends] can't be your Warlord."
    );
    expect(getWarlordBreach(sole, TENTH_ARMY_RULES).allBarred).toBe(true);
    expect(makeWarlord(sole, ambull.id).error).toBe("Ambull [Legends] can't be your Warlord.");
    expect(assignForcedWarlord(sole, ambull.id, TENTH_ARMY_RULES).army).toBe(sole);
    expect(reassignForcedWarlord(sole, TENTH_ARMY_RULES).army).toBe(sole);
    const other = fakeSheet('cap', 'Orks', 30, { name: 'Warboss', role: 'HQ', isWarlord: true });
    const withBoss = { ...sole, characters: [ambull, archivist, other] };
    expect(deleteUnit(withBoss, other.id).army.characters.some((u) => u.isWarlord)).toBe(false);
  });

  it('refuses a paid wargear change that pushes Unaligned points over the cap', () => {
    const sheet: Unit = {
      ...ally('gear-ally', 'unaligned', SMALL),
      modelGroups: {
        trooper: {
          id: 'trooper',
          name: 'Trooper',
          category: 'follower',
          stats: fakeSheet('x', 'Orks', 0).stats,
          minQuantity: 1,
          maxQuantity: 1,
          equippedWargear: [],
          wargearGroups: [{ id: 'extra', name: 'Extra', min: 0, max: 1, defaultOptionIds: [] }],
          availableOptions: [
            { id: 'big-gun', name: 'Big gun', description: 'Big gun', groupId: 'extra', max: 1 },
          ],
        },
      },
      pointTiers: [{ composition: { trooper: 1 }, points: SMALL }],
      wargearPoints: { 'big gun': 1 },
    };
    const created = createArmyUnit(sheet);
    const before = army([created], 1000);
    const upgraded = applyTypeWargearChange(created, 'trooper', 'big-gun', 'add');
    expect(upgraded.totalPoints).toBe(SMALL + 1);
    expect(refused(before, army([upgraded], 1000))).toBe(
      `An army of this size can have no more than ${SMALL} points of Unaligned Forces.`
    );
  });
});

describe.runIf(HAS_REAL_DATA)('real allied units in armies', () => {
  const real = createRealDataLoader();

  it('keeps allied units in Allied Units through save, reload, export, import and duplicate, and refuses size growth over the cap', async () => {
    const roster = await real.loadRoster('Space Marines', '10th');
    const sheetById = (id: string): Unit => {
      const found = roster.find((u) => u.id === id);
      if (found === undefined) throw new Error(`missing ${id}`);
      return found;
    };

    const ambull = createArmyUnit(sheetById('ambull-legends'));
    const defenceLine = createArmyUnit(sheetById('wall-of-martyrs-defence-line-legends'));
    const warhound = createArmyUnit(sheetById('warhound-titan'));

    // Add via armyActions under Strike Force (2,000 pts): Unaligned allowed, Titan beside Unaligned refused.
    const start = army([], 2000);
    const withFaction: Army = {
      ...start,
      faction: 'Space Marines',
      detachment: 'Gladius Task Force',
    };
    const a1 = addUnit(withFaction, 'Allied Units', defenceLine);
    expect(a1.error).toBeNull();
    const a2 = addUnit(a1.army, 'Allied Units', ambull);
    expect(a2.error).toBeNull();
    expect(addUnit(a2.army, 'Allied Units', warhound).error).toBe(
      "A Titan and Unaligned Forces can't be in the same army."
    );

    // Duplicate works while within cap, and stays in Allied Units.
    const dup = duplicateUnit(a2.army, 'Allied Units', copyArmyUnit(ambull));
    expect(dup.error).toBeNull();
    expect(dup.army.alliedUnits).toHaveLength(3);

    // Save and reload via FakeStorage: allyGroup comes back from the datasheet, never stored.
    const storage = new FakeStorage();
    expect(saveArmiesToStorage(storage, [dup.army])).toBeNull();
    const storedRaw = storage.getItem('armies-v2') ?? '';
    expect(storedRaw).not.toContain('allyGroup');
    const loaded = await loadArmiesFromStorage(storage, real.loadRoster);
    expect(loaded.armies[0].alliedUnits.map((u) => [u.datasheetId, u.allyGroup])).toEqual([
      ['wall-of-martyrs-defence-line-legends', 'unaligned'],
      ['ambull-legends', 'unaligned'],
      ['ambull-legends', 'unaligned'],
    ]);

    // Export and import: keeps Allied Units and allyGroup.
    const exported = serializeArmy(dup.army);
    expect(exported).not.toContain('allyGroup');
    const imported = await importArmy(exported, real.loadRoster);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.army.alliedUnits.map((u) => [u.datasheetId, u.allyGroup])).toEqual([
      ['wall-of-martyrs-defence-line-legends', 'unaligned'],
      ['ambull-legends', 'unaligned'],
      ['ambull-legends', 'unaligned'],
    ]);

    // Size growth of Wall of Martyrs Defence Line (1 -> 2 models) under the Incursion cap is refused.
    const incursion = { ...withFaction, points: 1000, alliedUnits: [defenceLine] };
    const grown = applyTypeCountChange(defenceLine, 'wall-of-martyrs-defence-line-legends', 1);
    expect(grown).not.toBe(defenceLine);
    expect(getArmyChangeError(incursion, { ...incursion, alliedUnits: [grown] })).toBe(
      `An army of this size can have no more than ${SMALL} points of Unaligned Forces.`
    );
  });
});
