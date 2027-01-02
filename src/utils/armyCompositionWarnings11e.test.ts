import { describe, expect, it } from 'vitest';
import type { Army, DetachmentMeta, Unit } from '../types/army';
import { getArmyCompositionWarnings } from './armyCompositionWarnings';
import { get11thCompositionWarnings } from './armyCompositionWarnings11e';

const STATS = {
  movement: 6,
  toughness: 4,
  save: 3,
  wounds: 2,
  leadership: 7,
  objectiveControl: 1,
};

const makeUnit = (id: string, overrides: Partial<Unit> = {}): Unit => ({
  id,
  datasheetId: overrides.datasheetId ?? id,
  name: overrides.name ?? `Unit ${id}`,
  faction: 'Space Marines',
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
  id: 'a-11',
  armyName: 'Eleventh',
  edition: '11th',
  faction: 'Space Marines',
  detachment: 'Det A',
  detachments: ['Det A'],
  battleSize: 'incursion',
  points: 1000,
  characters: [makeUnit('warlord', { role: 'HQ', isWarlord: true })],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...overrides,
});

const META: DetachmentMeta[] = [
  {
    id: 'a',
    name: 'Det A',
    dpCost: 2,
    forceDispositions: [],
    uniqueTags: ['CORE'],
    enhancements: [],
  },
  {
    id: 'b',
    name: 'Det B',
    dpCost: 1,
    forceDispositions: [],
    uniqueTags: ['CORE'],
    enhancements: [],
  },
  { id: 'c', name: 'Det C', dpCost: 3, forceDispositions: [], uniqueTags: [], enhancements: [] },
];

describe('get11thCompositionWarnings', () => {
  it('never emits 10th no-battleline warning', () => {
    const warnings = get11thCompositionWarnings(makeArmy({ battleline: [] }), META);
    expect(warnings).toEqual([]);
  });

  it('warns on missing characters and missing warlord designation', () => {
    expect(
      get11thCompositionWarnings(makeArmy({ characters: [] }), META).map((w) => w.kind)
    ).toEqual(['no-characters']);
    expect(
      get11thCompositionWarnings(
        makeArmy({ characters: [makeUnit('c1', { role: 'HQ' })] }),
        META
      ).map((w) => w.kind)
    ).toEqual(['no-warlord-designated']);
  });

  it('warns on mismatched factionKeywords when populated', () => {
    const foreign = makeUnit('xenos', { factionKeywords: ['ORKS'] });
    const matching = makeUnit('marine', { factionKeywords: ['SPACE MARINES'] });
    const warnings = get11thCompositionWarnings(
      makeArmy({ otherDatasheets: [foreign, matching] }),
      META
    );
    expect(warnings.filter((w) => w.kind === 'faction-keyword')).toHaveLength(1);
    expect(warnings[0].message).toContain('Unit xenos');
  });

  it('warns on duplicate detachments, UNIQUE collisions, and DP overage respecting Incursion 3DP exception', () => {
    // Single 3DP detachment at Incursion is allowed.
    expect(
      get11thCompositionWarnings(makeArmy({ detachment: 'Det C', detachments: ['Det C'] }), META)
    ).toEqual([]);

    // Det A (2DP) + Det B (1DP) at Incursion -> UNIQUE: CORE + 3/2 DP overage.
    const conflict = get11thCompositionWarnings(
      makeArmy({ detachments: ['Det A', 'Det B'] }),
      META
    );
    expect(conflict.map((w) => w.kind)).toContain('detachment-unique');
    expect(conflict.map((w) => w.kind)).toContain('detachment-dp-limit');

    // Duplicate detachment (case-insensitive).
    const dup = get11thCompositionWarnings(makeArmy({ detachments: ['Det A', 'det a'] }), META);
    expect(dup.map((w) => w.kind)).toContain('detachment-duplicate');
  });

  it('warns on copy limits for Incursion/Strike Force and disables limits on Custom > 2,000', () => {
    const copies = ['1', '2', '3'].map((id) =>
      makeUnit(id, { datasheetId: 'elite', name: 'Terminators' })
    );
    const incursionWarnings = get11thCompositionWarnings(
      makeArmy({ otherDatasheets: copies }),
      META
    );
    expect(incursionWarnings.filter((w) => w.kind === 'datasheet-limit')).toHaveLength(1);

    const strikeForceWarnings = get11thCompositionWarnings(
      makeArmy({ battleSize: 'strike-force', points: 2000, otherDatasheets: copies }),
      META
    );
    expect(strikeForceWarnings.filter((w) => w.kind === 'datasheet-limit')).toEqual([]);

    const customWarnings = get11thCompositionWarnings(
      makeArmy({
        battleSize: 'custom',
        points: 2500,
        otherDatasheets: [...copies, makeUnit('4', { datasheetId: 'elite', name: 'Terminators' })],
      }),
      META
    );
    expect(customWarnings.filter((w) => w.kind === 'datasheet-limit')).toEqual([]);
  });

  it('warns on enhancement caps (with Upgrade exemption) and rule violations', () => {
    const hero = makeUnit('hero', {
      role: 'HQ',
      isWarlord: true,
      isEpicHero: true,
      enhancement: { detachment: 'Det A', id: 'e1', name: 'Relic', points: 10 },
    });
    const troop = makeUnit('troop', {
      enhancement: { detachment: 'Det A', id: 'e1', name: 'Relic', points: 10 },
    });
    const upgrades = ['u1', 'u2', 'u3', 'u4'].map((id) =>
      makeUnit(id, {
        enhancement: { detachment: 'Det A', id: 'up', name: 'Upgrade X', points: 5, upgrade: true },
      })
    );
    const warnings = get11thCompositionWarnings(
      makeArmy({ characters: [hero], otherDatasheets: [troop, ...upgrades] }),
      META
    );
    const kinds = warnings.map((w) => w.kind);
    expect(kinds).toContain('enhancement-rule');
    expect(kinds).toContain('enhancement-limit');
  });
});

describe('getArmyCompositionWarnings decoupling (parking-lot fix)', () => {
  it('does not apply 10th copy limits, warlord rules, or no-battleline to an 11th army', () => {
    const copies = ['1', '2', '3', '4'].map((id) => makeUnit(id, { name: 'Intercessor Squad' }));
    const eleventh = makeArmy({ otherDatasheets: copies, battleline: [] });
    const warnings = getArmyCompositionWarnings(eleventh);
    expect(warnings).toEqual([]);
  });
});

describe('11th attachment and ally warnings (task 28.53)', () => {
  it('warns on unattached Support, illegal/dangling attachments, >1 Leader/Support, and >1 group enhancement', () => {
    const bg = makeUnit('bg-1', {
      datasheetId: 'intercessor-squad',
      name: 'Intercessors',
      role: 'TROOPS',
      enhancement: { detachment: 'Det A', id: 'up1', name: 'Gear', points: 5, upgrade: true },
    });
    const unattachedSupport = makeUnit('sup-solo', {
      name: 'Solo Apothecary',
      role: 'HQ',
      isSupport: true,
    });
    const l1 = makeUnit('l1', {
      name: 'Captain',
      role: 'HQ',
      isLeader: true,
      attachedToUnitId: 'bg-1',
      leaderTargets: [{ name: 'Intercessors', targetId: 'intercessor-squad', targetFaction: null }],
      enhancement: { detachment: 'Det A', id: 'e1', name: 'Blade', points: 20 },
    });
    const l2 = makeUnit('l2', {
      name: 'Lieutenant',
      role: 'HQ',
      isLeader: true,
      attachedToUnitId: 'bg-1',
      leaderTargets: [{ name: 'Intercessors', targetId: 'intercessor-squad', targetFaction: null }],
    });
    const wrongTarget = makeUnit('l3', {
      name: 'Wrong Leader',
      role: 'HQ',
      isLeader: true,
      attachedToUnitId: 'bg-1',
      leaderTargets: [{ name: 'Other', targetId: 'other-squad', targetFaction: null }],
    });
    const dangling = makeUnit('l4', {
      name: 'Ghost Leader',
      role: 'HQ',
      isLeader: true,
      attachedToUnitId: 'missing-bg',
    });

    const warnings = get11thCompositionWarnings(
      makeArmy({
        characters: [unattachedSupport, l1, l2, wrongTarget, dangling],
        battleline: [bg],
      }),
      META
    );
    const msgs = warnings.filter((w) => w.kind === 'attachment-rule').map((w) => w.message);
    expect(msgs.some((m) => m.includes('Solo Apothecary') && m.includes('must be attached'))).toBe(
      true
    );
    expect(msgs.some((m) => m.includes('Ghost Leader') && m.includes('no longer available'))).toBe(
      true
    );
    expect(msgs.some((m) => m.includes('Wrong Leader') && m.includes('cannot attach'))).toBe(true);
    expect(msgs.some((m) => m.includes('3 Leaders attached'))).toBe(true);
    expect(msgs.some((m) => m.includes('2 enhancements'))).toBe(true);
  });

  it('warns when an allied unit violates cannotBeWarlord or cannotTakeEnhancements', () => {
    const ally = makeUnit('ally-1', {
      name: 'Callidus Assassin',
      role: 'HQ',
      isWarlord: true,
      cannotBeWarlord: true,
      cannotTakeEnhancements: true,
      enhancement: { detachment: 'Det A', id: 'e1', name: 'Relic', points: 10 },
    });
    const warnings = get11thCompositionWarnings(makeArmy({ characters: [ally] }), META);
    const allyWarnings = warnings.filter((w) => w.kind === 'ally-rule');
    expect(allyWarnings).toHaveLength(2);
    expect(allyWarnings.some((w) => w.message.includes('cannot be your Warlord'))).toBe(true);
    expect(allyWarnings.some((w) => w.message.includes('cannot take enhancements'))).toBe(true);
  });

  it('skips alliedUnits entries by reference without hiding same-id units in main slots', () => {
    const alliedCopy = makeUnit('dup-id', {
      name: 'Foreign Ally',
      factionKeywords: ['Orks'],
    });
    const mainSlotCopy = makeUnit('dup-id', {
      name: 'Foreign Main',
      factionKeywords: ['Orks'],
    });
    const warnings = get11thCompositionWarnings(
      makeArmy({
        alliedUnits: [alliedCopy],
        otherDatasheets: [mainSlotCopy],
      }),
      META,
      ['Adeptus Astartes']
    );
    const kwWarnings = warnings.filter((w) => w.kind === 'faction-keyword');
    expect(kwWarnings).toHaveLength(1);
    expect(kwWarnings[0].datasheetName).toBe('Foreign Main');
  });
});
