import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Army, Unit } from '../types/army';
import { serializeArmy } from './armyIO';
import { ARMY_LIMIT_MESSAGE, MAX_ARMIES } from './armyLimits';
import {
  finalizePortedArmy,
  inferBattleSize,
  isTenthArmyJson,
  mapFactionToEleventh,
  matchUnitInRoster,
  planPortToEleventh,
  portArmyFromJson,
} from './portToEleventh';

const SM_11E_FILE = path.resolve(
  __dirname,
  '..',
  'data',
  'public',
  '11th',
  'factions',
  'space-marines.json'
);
const HAS_SM_11E = fs.existsSync(SM_11E_FILE);

const BASE_STATS: Unit['stats'] = {
  movement: '6"',
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: '6+',
  objectiveControl: 2,
};

const makeUnit = (overrides: Partial<Unit> = {}): Unit => ({
  id: 'u1',
  datasheetId: 'ds-1',
  roster: 'Space Marines',
  name: 'Intercessor Squad',
  faction: 'Space Marines',
  role: 'TROOPS',
  basePoints: 80,
  totalPoints: 80,
  stats: BASE_STATS,
  options: [],
  selectedOptions: [],
  weapons: [],
  abilities: [],
  keywords: ['INFANTRY'],
  ...overrides,
});

const makeTenthArmy = (overrides: Partial<Army> = {}): Army => ({
  id: 'army-10th-1',
  armyName: 'First Company',
  edition: '10th',
  faction: 'Space Marines',
  detachment: 'Gladius Task Force',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...overrides,
});

describe('mapFactionToEleventh', () => {
  it('maps Agents of the Imperium to Imperial Agents', () => {
    expect(mapFactionToEleventh('Agents of the Imperium')).toEqual({
      sourceFaction: 'Agents of the Imperium',
      targetFaction: 'Imperial Agents',
      mapped: true,
    });
  });

  it('normalizes curly vs straight apostrophes across 11th factions', () => {
    const ec = mapFactionToEleventh("Emperor's Children");
    expect(ec.mapped).toBe(true);
    expect(ec.targetFaction).toBe('Emperor\u2019s Children');

    const tau = mapFactionToEleventh("T'au Empire");
    expect(tau.mapped).toBe(true);
    expect(tau.targetFaction).toBe('T\u2019au Empire');
  });

  it('maps all Space Marine chapters both as subFaction and legacy faction', () => {
    for (const chapter of [
      'Black Templars',
      'Blood Angels',
      'Dark Angels',
      'Deathwatch',
      'Space Wolves',
    ]) {
      expect(mapFactionToEleventh('Space Marines', chapter)).toEqual({
        sourceFaction: 'Space Marines',
        sourceSubFaction: chapter,
        targetFaction: 'Space Marines',
        targetSubFaction: chapter,
        mapped: true,
      });
      expect(mapFactionToEleventh(chapter)).toEqual({
        sourceFaction: chapter,
        targetFaction: 'Space Marines',
        targetSubFaction: chapter,
        mapped: true,
      });
    }
  });

  it('handles unknown factions gracefully as unmapped', () => {
    const res = mapFactionToEleventh('Squat Guilds');
    expect(res.mapped).toBe(false);
    expect(res.targetFaction).toBe('');
    expect(res.reason).toContain('Squat Guilds');
  });

  it('keeps parent faction when sub-faction is unknown in 11th', () => {
    const res = mapFactionToEleventh('Space Marines', 'Ultramarines Homebrew');
    expect(res.mapped).toBe(true);
    expect(res.targetFaction).toBe('Space Marines');
    expect(res.targetSubFaction).toBeUndefined();
    expect(res.reason).toContain('Ultramarines Homebrew');
  });
});

describe('inferBattleSize', () => {
  it('infers incursion, strike-force, and custom from points limit', () => {
    expect(inferBattleSize(500)).toBe('incursion');
    expect(inferBattleSize(1000)).toBe('incursion');
    expect(inferBattleSize(1001)).toBe('strike-force');
    expect(inferBattleSize(2000)).toBe('strike-force');
    expect(inferBattleSize(2001)).toBe('custom');
    expect(inferBattleSize(3000)).toBe('custom');
    expect(inferBattleSize(Number.NaN)).toBe('strike-force');
  });
});

describe('matchUnitInRoster', () => {
  const roster = [
    makeUnit({ id: 'i1', name: 'Intercessor Squad' }),
    makeUnit({ id: 'e1', name: 'Eradicator Squad with heavy bolters' }),
    makeUnit({ id: 'e2', name: 'Eradicator Squad with melta rifles' }),
    makeUnit({ id: 'b1', name: 'Ballistus Dreadnoughts' }),
  ];

  it('classifies exact, renamed, split, and removed matches', () => {
    expect(matchUnitInRoster('Intercessor Squad', roster).matchKind).toBe('exact');
    expect(matchUnitInRoster('Intercessor Squad [Legends]', roster).matchKind).toBe('renamed');
    expect(matchUnitInRoster('Ballistus Dreadnought', roster).matchKind).toBe('renamed');
    const split = matchUnitInRoster('Eradicator Squad', roster);
    expect(split.matchKind).toBe('split');
    expect(split.candidates.map((u) => u.id)).toEqual(['e1', 'e2']);
    expect(matchUnitInRoster('Nonexistent Relic Tank', roster).matchKind).toBe('removed');
  });

  if (HAS_SM_11E) {
    it('detects real 11th Eradicator Squad split variants from public data', () => {
      const sm11 = JSON.parse(fs.readFileSync(SM_11E_FILE, 'utf8')) as Unit[];
      const split = matchUnitInRoster('Eradicator Squad', sm11);
      expect(split.matchKind).toBe('split');
      expect(split.candidates.length).toBeGreaterThanOrEqual(2);
      expect(split.candidates.every((u) => u.name.startsWith('Eradicator Squad'))).toBe(true);
    });
  }
});

describe('planPortToEleventh and finalizePortedArmy', () => {
  const captain11 = makeUnit({
    id: 'cap-11',
    datasheetId: 'cap-11',
    name: 'Captain',
    role: 'HQ',
    basePoints: 90,
    totalPoints: 90,
    keywords: ['CHARACTER', 'INFANTRY'],
  });
  const apothecary11 = makeUnit({
    id: 'apo-11',
    datasheetId: 'apo-11',
    name: 'Apothecary',
    role: 'HQ',
    isSupport: true,
    basePoints: 50,
    totalPoints: 50,
    keywords: ['CHARACTER', 'INFANTRY', 'SUPPORT'],
  });
  const intercessors11 = makeUnit({
    id: 'int-11',
    datasheetId: 'int-11',
    name: 'Intercessor Squad',
    role: 'TROOPS',
    basePoints: 85,
    totalPoints: 85,
    pointTiers: [{ composition: { marine: 5 }, points: 85 }],
    copyPointTiers: [
      { minCopy: 1, maxCopy: 1, pointTiers: [{ composition: { marine: 5 }, points: 85 }] },
      { minCopy: 2, pointTiers: [{ composition: { marine: 5 }, points: 105 }] },
    ],
    wargearPoints: { 'power fist': 10 },
    modelGroups: {
      marine: {
        id: 'marine',
        name: 'Intercessor',
        category: 'follower',
        stats: BASE_STATS,
        minQuantity: 5,
        maxQuantity: 10,
        equippedWargear: ['bolt-rifle'],
        availableOptions: [
          { id: 'pf-11', name: 'Power Fist', description: 'Power Fist', groupId: 'melee' },
        ],
        wargearGroups: [{ id: 'melee', name: 'Melee', min: 0, max: 1, defaultOptionIds: [] }],
      },
    },
  });
  const eradHeavy = makeUnit({
    id: 'erad-hb',
    datasheetId: 'erad-hb',
    name: 'Eradicator Squad with heavy bolters',
    role: 'HEAVY_SUPPORT',
    basePoints: 100,
    totalPoints: 100,
  });
  const eradMelta = makeUnit({
    id: 'erad-mr',
    datasheetId: 'erad-mr',
    name: 'Eradicator Squad with melta rifles',
    role: 'HEAVY_SUPPORT',
    basePoints: 120,
    totalPoints: 120,
  });
  const barredWarlord11 = makeUnit({
    id: 'ally-11',
    datasheetId: 'ally-11',
    name: 'Restricted Hero',
    role: 'HQ',
    cannotBeWarlord: true,
    basePoints: 110,
    totalPoints: 110,
    keywords: ['CHARACTER'],
  });
  const eleventhRoster: Unit[] = [
    captain11,
    apothecary11,
    intercessors11,
    eradHeavy,
    eradMelta,
    barredWarlord11,
  ];

  it('auto-matches detachment, preserves Warlord, clamps models, maps wargear, reprices scaling & paid gear, and flags Support without mutating source', () => {
    const source = makeTenthArmy({
      detachment: 'Gladius Task Force',
      points: 1000,
      characters: [
        makeUnit({
          id: 'c1',
          name: 'Captain',
          role: 'HQ',
          isWarlord: true,
          basePoints: 80,
          totalPoints: 80,
          keywords: ['CHARACTER'],
        }),
        makeUnit({
          id: 'a1',
          name: 'Apothecary',
          role: 'HQ',
          basePoints: 50,
          totalPoints: 50,
          keywords: ['CHARACTER'],
        }),
      ],
      battleline: [
        makeUnit({
          id: 'i1',
          name: 'Intercessor Squad',
          basePoints: 80,
          totalPoints: 80,
          composition: { marine: 12 },
          wargear: { marine: { 'pf-10': 1, 'gone-10': 1 } },
          modelGroups: {
            marine: {
              id: 'marine',
              name: 'Intercessor',
              category: 'follower',
              stats: BASE_STATS,
              minQuantity: 5,
              maxQuantity: 10,
              equippedWargear: ['bolt-rifle'],
              availableOptions: [
                { id: 'pf-10', name: 'Power Fist', description: 'Power Fist' },
                { id: 'gone-10', name: 'Lost Relic', description: 'Lost Relic' },
              ],
            },
          },
        }),
        makeUnit({
          id: 'i2',
          name: 'Intercessor Squad',
          basePoints: 80,
          totalPoints: 80,
          composition: { marine: 5 },
          modelGroups: {
            marine: {
              id: 'marine',
              name: 'Intercessor',
              category: 'follower',
              stats: BASE_STATS,
              minQuantity: 5,
              maxQuantity: 10,
              equippedWargear: ['bolt-rifle'],
              availableOptions: [],
            },
          },
        }),
      ],
      otherDatasheets: [
        makeUnit({ id: 'er1', name: 'Eradicator Squad', role: 'HEAVY_SUPPORT', basePoints: 95 }),
        makeUnit({ id: 'rm1', name: 'Removed Tank', role: 'HEAVY_SUPPORT', basePoints: 150 }),
      ],
    });
    const snapshot = JSON.stringify(source);

    const plan = planPortToEleventh(source, eleventhRoster);

    // Non-destructive: source 10th army untouched.
    expect(JSON.stringify(source)).toBe(snapshot);
    expect(plan.battleSize).toBe('incursion');
    expect(plan.suggestedDetachments).toEqual(['Gladius Task Force']);

    // Split + removed flagged in datasheet gaps.
    expect(plan.gaps.datasheet.some((g) => g.message.includes('Eradicator Squad'))).toBe(true);
    expect(plan.gaps.datasheet.some((g) => g.message.includes('Removed Tank'))).toBe(true);

    // Warlord kept on Captain.
    expect(plan.previewArmy.characters.find((u) => u.id === 'c1')?.isWarlord).toBe(true);

    // Models clamped (12 -> 10), unmatched wargear dropped, Power Fist mapped & charged (+10).
    const firstInt = plan.previewArmy.battleline.find((u) => u.id === 'i1');
    const secondInt = plan.previewArmy.battleline.find((u) => u.id === 'i2');
    expect(firstInt?.composition?.marine).toBe(10);
    expect(firstInt?.wargear?.marine?.['pf-11']).toBe(1);
    expect(firstInt?.totalPoints).toBe(95); // 85 tier + 10 paid Power Fist
    expect(secondInt?.totalPoints).toBe(105); // 2nd copy scaling tier
    expect(plan.gaps.wargear.some((g) => g.message.includes('Lost Relic'))).toBe(true);
    expect(plan.gaps.wargear.some((g) => g.message.includes('12 to 10'))).toBe(true);

    // Unattached Support unit flagged + optional Enhancements hint.
    expect(
      plan.gaps['eleventh-rules'].some((g) => g.message.includes('Apothecary is a Support unit'))
    ).toBe(true);
    expect(
      plan.gaps['eleventh-rules'].some((g) => g.message.includes('optional Enhancements'))
    ).toBe(true);

    // Refuses until split unit variant is chosen.
    const unresolved = finalizePortedArmy(plan, { detachments: ['Gladius Task Force'] }, 1);
    expect(unresolved.ok).toBe(false);
    if (!unresolved.ok) expect(unresolved.error).toContain('Eradicator Squad');

    // Succeeds once split variant chosen, minting a brand-new army id.
    const finalized = finalizePortedArmy(
      plan,
      {
        detachments: ['Gladius Task Force'],
        variantChoices: { er1: 'erad-mr' },
      },
      1
    );
    expect(finalized.ok).toBe(true);
    if (finalized.ok) {
      expect(finalized.army.edition).toBe('11th');
      expect(finalized.army.id).not.toBe(source.id);
      expect(finalized.army.otherDatasheets.map((u) => u.name)).toEqual([
        'Eradicator Squad with melta rifles',
      ]);
    }
    expect(JSON.stringify(source)).toBe(snapshot);
  });

  it('falls back to empty detachments when 10th detachment is missing and drops disallowed Warlord', () => {
    const source = makeTenthArmy({
      detachment: 'Old 10th Detachment',
      characters: [
        makeUnit({
          id: 'w1',
          name: 'Restricted Hero',
          role: 'HQ',
          isWarlord: true,
          keywords: ['CHARACTER'],
        }),
      ],
    });
    const plan = planPortToEleventh(source, eleventhRoster);
    expect(plan.suggestedDetachments).toEqual([]);
    expect(plan.gaps.detachment.some((g) => g.severity === 'action-needed')).toBe(true);
    expect(plan.previewArmy.characters[0].isWarlord).toBeUndefined();
    expect(plan.unitMappings[0].draft?.warlordDropped).toBe(true);
  });

  it('refuses MAX_ARMIES, empty detachment, detachment budget errors, and > 4,000 pts ceiling', () => {
    const small = makeTenthArmy({
      points: 1000,
      characters: [makeUnit({ id: 'c1', name: 'Captain', role: 'HQ', keywords: ['CHARACTER'] })],
    });
    const plan = planPortToEleventh(small, eleventhRoster);

    const full = finalizePortedArmy(plan, { detachments: ['Gladius Task Force'] }, MAX_ARMIES);
    expect(full).toEqual({ ok: false, error: ARMY_LIMIT_MESSAGE });

    const noDet = finalizePortedArmy(plan, { detachments: [] }, 0);
    expect(noDet.ok).toBe(false);

    const dupDet = finalizePortedArmy(
      plan,
      { detachments: ['Assault Brethren', 'Assault Brethren'], battleSize: 'strike-force' },
      0
    );
    expect(dupDet.ok).toBe(false);
    if (!dupDet.ok) expect(dupDet.error).toContain('more than once');

    const overDp = finalizePortedArmy(
      plan,
      { detachments: ['Gladius Task Force', 'Assault Brethren'], battleSize: 'incursion' },
      0
    );
    expect(overDp.ok).toBe(false);
    if (!overDp.ok) expect(overDp.error).toContain('DP budget');

    const hugeRoster = [
      makeUnit({
        id: 'titan-11',
        datasheetId: 'titan-11',
        name: 'Huge Titan',
        role: 'HEAVY_SUPPORT',
        basePoints: 4001,
        totalPoints: 4001,
      }),
    ];
    const hugeArmy = makeTenthArmy({
      points: 3000,
      otherDatasheets: [
        makeUnit({ id: 't1', name: 'Huge Titan', role: 'HEAVY_SUPPORT', basePoints: 2500 }),
      ],
    });
    const hugePlan = planPortToEleventh(hugeArmy, hugeRoster);
    const overCeiling = finalizePortedArmy(
      hugePlan,
      { detachments: ['Gladius Task Force'], battleSize: 'custom', points: 3000 },
      0
    );
    expect(overCeiling.ok).toBe(false);
    if (!overCeiling.ok) expect(overCeiling.error).toContain('4,000');
  });
});

describe('isTenthArmyJson and portArmyFromJson', () => {
  it('accepts valid 10th JSON and refuses invalid JSON or 11th JSON', async () => {
    const tenth = makeTenthArmy({
      armyName: 'JSON Tenth',
      detachment: 'Gladius Task Force',
      points: 1000,
    });
    const eleventh = makeTenthArmy({
      armyName: 'JSON Eleventh',
      edition: '11th',
      detachment: 'Gladius Task Force',
      detachments: ['Gladius Task Force'],
      battleSize: 'incursion',
      points: 1000,
    });
    const tenthJson = serializeArmy(tenth);
    const eleventhJson = serializeArmy(eleventh);

    expect(isTenthArmyJson(tenthJson)).toBe(true);
    expect(isTenthArmyJson(eleventhJson)).toBe(false);
    expect(isTenthArmyJson('{not json')).toBe(false);

    const okRes = await portArmyFromJson(tenthJson, async () => []);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.army.edition).toBe('10th');
      expect(okRes.army.armyName).toBe('JSON Tenth');
    }

    const badJson = await portArmyFromJson('{bad', async () => []);
    expect(badJson.ok).toBe(false);

    const wrongEd = await portArmyFromJson(eleventhJson, async () => []);
    expect(wrongEd.ok).toBe(false);
    if (!wrongEd.ok) expect(wrongEd.error).toContain('11th');
  });
});
