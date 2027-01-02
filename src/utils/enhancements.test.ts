import { describe, expect, it } from 'vitest';
import type { Army, DetachmentMeta, Unit } from '../types/army';
import { addUnit } from './armyActions';
import { getCopyLimitError } from './armyLimits';
import {
  assignEnhancement,
  canAssignEnhancement,
  countEnhancementsForCap,
  getAvailableEnhancements,
  isCharacterUnit,
  isEpicHeroUnit,
} from './enhancements';
import type { AvailableEnhancement } from './enhancements';
import { rosterKey } from './rosterLoader';
import {
  buildRosterIndex,
  hydrateArmyWithRosters,
  toStoredArmy,
  toStoredUnit,
} from './storedArmyHydration';
import { fakeEleventhEdition } from './testEditions';

const STATS = {
  movement: 6,
  toughness: 4,
  save: 3,
  wounds: 4,
  leadership: 6,
  objectiveControl: 1,
};

const ENH_A: AvailableEnhancement = {
  detachment: 'Strike Detachment',
  id: 'enh-a',
  name: 'Blade of Light',
  points: 25,
};

const ENH_B: AvailableEnhancement = {
  detachment: 'Strike Detachment',
  id: 'enh-b',
  name: 'Aegis Mantle',
  points: 15,
  eligibleUnitIds: ['captain'],
};

const ENH_UPGRADE: AvailableEnhancement = {
  detachment: 'Strike Detachment',
  id: 'enh-upg',
  name: 'Veteran Banner',
  points: 10,
  upgrade: true,
  grantsLeader: ['intercessor-squad'],
};

const ENH_OTHER: AvailableEnhancement = {
  detachment: 'Reserve Detachment',
  id: 'enh-r',
  name: 'Reserve Seal',
  points: 20,
};

const META: DetachmentMeta[] = [
  {
    id: 'det-strike',
    name: 'Strike Detachment',
    dpCost: 1,
    forceDispositions: [],
    uniqueTags: [],
    enhancements: [
      { id: 'enh-a', name: 'Blade of Light', points: 25 },
      { id: 'enh-b', name: 'Aegis Mantle', points: 15, eligibleUnitIds: ['captain'] },
      {
        id: 'enh-upg',
        name: 'Veteran Banner',
        points: 10,
        upgrade: true,
        grantsLeader: ['intercessor-squad'],
      },
    ],
  },
  {
    id: 'det-reserve',
    name: 'Reserve Detachment',
    dpCost: 1,
    forceDispositions: [],
    uniqueTags: [],
    enhancements: [{ id: 'enh-r', name: 'Reserve Seal', points: 20 }],
  },
];

const makeUnit = (id: string, overrides: Partial<Unit> = {}): Unit => ({
  id,
  datasheetId: id,
  name: `Unit ${id}`,
  faction: 'Space Marines',
  roster: 'Space Marines',
  role: 'ELITES',
  basePoints: 100,
  totalPoints: 100,
  stats: STATS,
  options: [],
  weapons: [],
  abilities: [],
  quantity: 1,
  ...overrides,
});

const makeArmy = (overrides: Partial<Army> = {}): Army => ({
  id: 'army-11',
  armyName: 'Test 11th',
  edition: '11th',
  faction: 'Space Marines',
  detachment: 'Strike Detachment',
  detachments: ['Strike Detachment'],
  battleSize: 'incursion',
  points: 1000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...overrides,
});

describe('enhancement predicates and listing', () => {
  it('identifies characters by section membership or CHARACTER keyword (case-insensitive)', () => {
    const inSection = makeUnit('c1', { role: 'HQ' });
    const byKeyword = makeUnit('c2', { keywords: ['Infantry', 'character'] });
    const troop = makeUnit('t1', { keywords: ['Infantry'] });
    const army = makeArmy({ characters: [inSection], otherDatasheets: [byKeyword, troop] });

    expect(isCharacterUnit(inSection, army)).toBe(true);
    expect(isCharacterUnit(byKeyword, army)).toBe(true);
    expect(isCharacterUnit(troop, army)).toBe(false);
  });

  it('identifies Epic Heroes by isEpicHero flag or EPIC HERO keyword', () => {
    expect(isEpicHeroUnit(makeUnit('e1', { isEpicHero: true }))).toBe(true);
    expect(isEpicHeroUnit(makeUnit('e2', { keywords: ['epic hero'] }))).toBe(true);
    expect(isEpicHeroUnit(makeUnit('e3', { keywords: ['CHARACTER'] }))).toBe(false);
  });

  it('lists available enhancements only from selected detachments', () => {
    const restore = fakeEleventhEdition({
      detachmentMeta: { 'Space Marines': META },
    });
    try {
      const one = getAvailableEnhancements(makeArmy());
      expect(one.map((e) => e.id)).toEqual(['enh-a', 'enh-b', 'enh-upg']);

      const two = getAvailableEnhancements(
        makeArmy({ detachments: ['Strike Detachment', 'Reserve Detachment'] })
      );
      expect(two.map((e) => e.id)).toEqual(['enh-a', 'enh-b', 'enh-upg', 'enh-r']);
      expect(two[3].detachment).toBe('Reserve Detachment');
    } finally {
      restore();
    }
  });
});

describe('countEnhancementsForCap', () => {
  it('exempts the 2nd and 3rd copies of the same (Upgrade) enhancement', () => {
    const u1 = makeUnit('u1', { enhancement: { ...ENH_UPGRADE } });
    const u2 = makeUnit('u2', { enhancement: { ...ENH_UPGRADE } });
    const u3 = makeUnit('u3', { enhancement: { ...ENH_UPGRADE } });
    const u4 = makeUnit('u4', { enhancement: { ...ENH_A } });
    const army = makeArmy({ characters: [u4], otherDatasheets: [u1, u2, u3] });

    // u1 (1st upgrade) = 1, u2 & u3 (2nd/3rd upgrade) = 0, u4 (regular) = 1 -> 2 total.
    expect(countEnhancementsForCap(army)).toBe(2);
  });

  it('counts a 4th copy of an (Upgrade) if loaded on an invalid army', () => {
    const units = ['u1', 'u2', 'u3', 'u4'].map((id) =>
      makeUnit(id, { enhancement: { ...ENH_UPGRADE } })
    );
    expect(countEnhancementsForCap(makeArmy({ otherDatasheets: units }))).toBe(2);
  });
});

describe('canAssignEnhancement and assignEnhancement', () => {
  it('refuses stubs, Epic Heroes, non-Characters for non-Upgrade, ineligible IDs, and duplicates', () => {
    const stub = makeUnit('stub', { missingDatasheet: true, role: 'HQ' });
    const hero = makeUnit('hero', { role: 'HQ', isEpicHero: true });
    const troop = makeUnit('troop', { role: 'TROOPS' });
    const cap = makeUnit('captain', { role: 'HQ' });
    const chap = makeUnit('chaplain', { role: 'HQ', enhancement: { ...ENH_A } });
    const army = makeArmy({
      battleSize: 'strike-force',
      points: 2000,
      characters: [stub, hero, cap, chap],
      battleline: [troop],
    });

    expect(canAssignEnhancement(army, stub, ENH_A).allowed).toBe(false);
    expect(canAssignEnhancement(army, hero, ENH_A).allowed).toBe(false);
    expect(canAssignEnhancement(army, hero, ENH_UPGRADE).allowed).toBe(false);
    expect(canAssignEnhancement(army, troop, ENH_A).allowed).toBe(false);
    // Non-Character CAN take an (Upgrade) enhancement.
    expect(canAssignEnhancement(army, troop, ENH_UPGRADE)).toEqual({ allowed: true, reason: null });
    // eligibleUnitIds gate.
    expect(canAssignEnhancement(army, cap, ENH_B).allowed).toBe(true);
    expect(canAssignEnhancement(army, chap, ENH_B).allowed).toBe(false);
    // Duplicate non-Upgrade.
    expect(canAssignEnhancement(army, cap, ENH_A).allowed).toBe(false);
    // Already has another enhancement.
    expect(canAssignEnhancement(army, chap, ENH_UPGRADE).allowed).toBe(false);
    // Re-checking current unit's own enhancement does not conflict with itself.
    expect(canAssignEnhancement(army, chap, ENH_A)).toEqual({ allowed: true, reason: null });
  });

  it('enforces >3 copy limit on (Upgrade) and Battle Size cap with 2nd/3rd exemption', () => {
    const t1 = makeUnit('t1', { enhancement: { ...ENH_UPGRADE } });
    const t2 = makeUnit('t2', { enhancement: { ...ENH_UPGRADE } });
    const t3 = makeUnit('t3', { enhancement: { ...ENH_UPGRADE } });
    const t4 = makeUnit('t4');
    const c1 = makeUnit('c1', { role: 'HQ', enhancement: { ...ENH_A } });
    const c2 = makeUnit('c2', { role: 'HQ' });

    // Incursion cap is 2: 3 copies of Upgrade count as 1 + ENH_A counts as 1 = 2 (at cap).
    const atCap = makeArmy({
      battleSize: 'incursion',
      points: 1000,
      characters: [c1, c2],
      otherDatasheets: [t1, t2, t3, t4],
    });
    expect(countEnhancementsForCap(atCap)).toBe(2);
    // 4th copy of Upgrade refused.
    expect(canAssignEnhancement(atCap, t4, ENH_UPGRADE).allowed).toBe(false);
    // Another regular enhancement hits Incursion cap of 2.
    expect(canAssignEnhancement(atCap, c2, ENH_OTHER).reason).toContain(
      'Enhancement limit reached'
    );
    // On Custom > 2,000, enhancement cap is lifted.
    const customArmy = { ...atCap, battleSize: 'custom' as const, points: 2500 };
    expect(canAssignEnhancement(customArmy, c2, ENH_OTHER)).toEqual({
      allowed: true,
      reason: null,
    });
  });

  it('assigns, reprices, removes, and refuses growth past 4,000 points', () => {
    const c1 = makeUnit('c1', { role: 'HQ', basePoints: 3980, totalPoints: 3980 });
    const army = makeArmy({
      battleSize: 'custom',
      points: 3000,
      characters: [c1],
    });

    // 3980 + 25 = 4005 > 4000 ceiling -> refused.
    const refused = assignEnhancement(army, 'c1', ENH_A);
    expect(refused.army).toBe(army);
    expect(refused.error).toContain('4,000 points');

    // 3980 + 10 = 3990 <= 4000 -> allowed and repriced.
    const assigned = assignEnhancement(army, 'c1', ENH_UPGRADE);
    expect(assigned.error).toBeNull();
    expect(assigned.army.characters[0].totalPoints).toBe(3990);
    expect(assigned.army.characters[0].enhancement?.name).toBe('Veteran Banner');

    // Remove reprices back to 3980.
    const removed = assignEnhancement(assigned.army, 'c1', null);
    expect(removed.error).toBeNull();
    expect(removed.army.characters[0].enhancement).toBeUndefined();
    expect(removed.army.characters[0].totalPoints).toBe(3980);
  });

  it('refuses cannotTakeEnhancements allies and >1 enhancement in the same attached group', () => {
    const ally = makeUnit('ally-1', { role: 'HQ', cannotTakeEnhancements: true });
    const bg = makeUnit('bg-1', {
      role: 'TROOPS',
      enhancement: { ...ENH_UPGRADE },
    });
    const leader = makeUnit('ldr-1', {
      role: 'HQ',
      isLeader: true,
      attachedToUnitId: 'bg-1',
    });
    const support = makeUnit('sup-1', {
      role: 'HQ',
      isSupport: true,
    });
    const leaderWithEnh = makeUnit('ldr-2', {
      role: 'HQ',
      isLeader: true,
      enhancement: { ...ENH_A },
    });
    const bg2 = makeUnit('bg-2', { role: 'TROOPS' });
    const attachedSupport = { ...support, attachedToUnitId: 'bg-2' };

    const army = makeArmy({
      characters: [ally, leader, leaderWithEnh, attachedSupport],
      battleline: [bg, bg2],
    });

    const allyRefused = canAssignEnhancement(army, ally, ENH_A);
    expect(allyRefused.allowed).toBe(false);
    expect(allyRefused.reason).toContain('cannot take enhancements');

    const leaderRefused = canAssignEnhancement(army, leader, ENH_A);
    expect(leaderRefused.allowed).toBe(false);
    expect(leaderRefused.reason).toContain('at most 1 enhancement');

    const bgRefused = canAssignEnhancement(
      { ...army, characters: [{ ...leaderWithEnh, attachedToUnitId: 'bg-2' }] },
      bg2,
      ENH_UPGRADE
    );
    expect(bgRefused.allowed).toBe(false);
    expect(bgRefused.reason).toContain('at most 1 enhancement');
  });
});

describe('11th Battle Size copy limits in armyLimits', () => {
  it('refuses copies beyond Incursion (2/4/1) and Strike Force (3/6/1) and allows Custom > 2,000', () => {
    const unitA = makeUnit('elite', { name: 'Sternguard', role: 'ELITES' });
    const hero = makeUnit('hero', { name: 'Marneus', role: 'HQ', isEpicHero: true });
    const base = makeArmy({ battleSize: 'incursion', points: 1000 });

    const one = addUnit(base, 'Other Datasheets', { ...unitA, id: 'e1' });
    const two = addUnit(one.army, 'Other Datasheets', { ...unitA, id: 'e2' });
    const three = addUnit(two.army, 'Other Datasheets', { ...unitA, id: 'e3' });
    expect(two.error).toBeNull();
    expect(three.error).toContain('no more than 2');

    const oneHero = addUnit(base, 'Characters', { ...hero, id: 'h1' });
    const twoHero = addUnit(oneHero.army, 'Characters', { ...hero, id: 'h2' });
    expect(twoHero.error).toContain('only one Marneus');

    const custom = { ...two.army, battleSize: 'custom' as const, points: 2500 };
    expect(
      getCopyLimitError(custom, {
        ...custom,
        otherDatasheets: [...custom.otherDatasheets, { ...unitA, id: 'e3' }],
      })
    ).toBeNull();
  });
});

describe('enhancement storage round-trip and hydration', () => {
  it('strips derived fields in toStoredUnit and re-resolves or drops in hydrateArmyWithRosters', () => {
    const restore = fakeEleventhEdition({
      detachmentMeta: { 'Space Marines': META },
    });
    try {
      const cap = makeUnit('captain', {
        role: 'HQ',
        enhancement: {
          detachment: 'Strike Detachment',
          id: 'enh-upg',
          name: 'Veteran Banner',
          points: 10,
          upgrade: true,
          grantsLeader: ['intercessor-squad'],
        },
      });
      const storedUnit = toStoredUnit(cap, 'Space Marines');
      expect(storedUnit.enhancement).toEqual({
        detachment: 'Strike Detachment',
        id: 'enh-upg',
        name: 'Veteran Banner',
      });

      const storedArmy = toStoredArmy(makeArmy({ characters: [cap] }));
      const rosterIndex = buildRosterIndex([makeUnit('captain', { role: 'HQ' })]);
      const indexes = new Map([[rosterKey('11th', 'Space Marines'), rosterIndex]]);

      const hydrated = hydrateArmyWithRosters(storedArmy, indexes);
      expect(hydrated.army.characters[0].enhancement).toEqual({
        detachment: 'Strike Detachment',
        id: 'enh-upg',
        name: 'Veteran Banner',
        points: 10,
        upgrade: true,
        grantsLeader: ['intercessor-squad'],
      });
      expect(hydrated.army.characters[0].totalPoints).toBe(110);

      // Missing detachment drops enhancement silently back to undefined.
      const dropped = hydrateArmyWithRosters(
        { ...storedArmy, detachment: 'Other', detachments: ['Other'] },
        indexes
      );
      expect(dropped.army.characters[0].enhancement).toBeUndefined();
      expect(dropped.army.characters[0].totalPoints).toBe(100);

      // Missing-datasheet stub preserves its stored enhancement reference unchanged.
      const stubbed = hydrateArmyWithRosters(
        storedArmy,
        new Map([[rosterKey('11th', 'Space Marines'), null]])
      );
      expect(stubbed.army.characters[0].missingDatasheet).toBe(true);
      expect(stubbed.army.characters[0].totalPoints).toBe(0);
      expect(toStoredUnit(stubbed.army.characters[0], 'Space Marines').enhancement).toEqual({
        detachment: 'Strike Detachment',
        id: 'enh-upg',
        name: 'Veteran Banner',
      });
    } finally {
      restore();
    }
  });
});
