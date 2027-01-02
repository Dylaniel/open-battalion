import { describe, expect, it } from 'vitest';
import type { Army, Unit } from '../types/army';
import {
  attachUnit,
  canAttachUnit,
  detachOrphansOnDelete,
  getAttachedGroupEnhancements,
  getAttachedUnits,
  getAttachmentRole,
  getEffectiveLeaderTargets,
  isEligibleBodyguard,
  isLeaderUnit,
  isSupportUnit,
} from './unitAttachment';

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
  armyName: 'Test 11th',
  edition: '11th',
  faction: 'Space Marines',
  detachment: 'Gladius',
  detachments: ['Gladius'],
  battleSize: 'strike-force',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...overrides,
});

describe('unitAttachment (task 28.53)', () => {
  const intercessors = makeUnit('bg-1', {
    datasheetId: 'intercessor-squad',
    name: 'Intercessor Squad',
    role: 'TROOPS',
  });
  const kommandos = makeUnit('bg-2', {
    datasheetId: 'kommandos',
    name: 'Kommandos',
    role: 'ELITES',
  });
  const captain = makeUnit('ldr-1', {
    datasheetId: 'captain',
    name: 'Captain',
    role: 'HQ',
    isLeader: true,
    leaderTargets: [
      { name: 'Intercessor Squad', targetId: 'intercessor-squad', targetFaction: 'space-marines' },
    ],
  });
  const apothecary = makeUnit('sup-1', {
    datasheetId: 'apothecary',
    name: 'Apothecary',
    role: 'HQ',
    isSupport: true,
    supportTargets: [
      { name: 'Intercessor Squad', targetId: 'intercessor-squad', targetFaction: 'space-marines' },
    ],
  });

  it('detects Leader and Support roles and deduplicates effective leader targets', () => {
    expect(isLeaderUnit(captain)).toBe(true);
    expect(isSupportUnit(captain)).toBe(false);
    expect(getAttachmentRole(captain)).toBe('leader');

    expect(isLeaderUnit(apothecary)).toBe(false);
    expect(isSupportUnit(apothecary)).toBe(true);
    expect(getAttachmentRole(apothecary)).toBe('support');

    expect(getAttachmentRole(intercessors)).toBeNull();

    const grantedLeader = makeUnit('ldr-g', {
      leaderTargets: [
        { name: 'Intercessor Squad', targetId: 'intercessor-squad', targetFaction: null },
      ],
      enhancement: {
        detachment: 'Taktikal Brigade',
        id: 'kill-kommanda',
        name: 'Kill Kommanda',
        points: 15,
        grantsLeader: ['intercessor-squad', 'Kommandos', 'kommandos'],
      },
    });
    expect(getEffectiveLeaderTargets(grantedLeader)).toEqual(['intercessor-squad', 'Kommandos']);
    expect(isEligibleBodyguard(grantedLeader, kommandos)).toBe(true);
    expect(isEligibleBodyguard(captain, kommandos)).toBe(false);
  });

  it('checks Bodyguard eligibility by targetId or normalized name and rejects stubs/self/non-bodyguards', () => {
    const byNameOnly = makeUnit('ldr-name', {
      isLeader: true,
      leaderTargets: [{ name: '  intercessor squad ', targetId: null, targetFaction: null }],
    });
    expect(isEligibleBodyguard(byNameOnly, intercessors)).toBe(true);
    expect(isEligibleBodyguard(captain, captain)).toBe(false);
    expect(isEligibleBodyguard(captain, { ...intercessors, missingDatasheet: true })).toBe(false);
    expect(isEligibleBodyguard({ ...captain, missingDatasheet: true }, intercessors)).toBe(false);
    expect(isEligibleBodyguard(captain, apothecary)).toBe(false);
  });

  it('allows 1 Leader and 1 Support on one Bodyguard, refuses a second of either role', () => {
    const secondLeader = makeUnit('ldr-2', {
      datasheetId: 'lieutenant',
      name: 'Lieutenant',
      role: 'HQ',
      isLeader: true,
      leaderTargets: [
        {
          name: 'Intercessor Squad',
          targetId: 'intercessor-squad',
          targetFaction: 'space-marines',
        },
      ],
    });
    const secondSupport = makeUnit('sup-2', {
      datasheetId: 'ancient',
      name: 'Ancient',
      role: 'HQ',
      isSupport: true,
      supportTargets: [
        {
          name: 'Intercessor Squad',
          targetId: 'intercessor-squad',
          targetFaction: 'space-marines',
        },
      ],
    });

    let army = makeArmy({
      characters: [captain, secondLeader, apothecary, secondSupport],
      battleline: [intercessors],
    });

    const attachLeader = attachUnit(army, captain.id, intercessors.id);
    expect(attachLeader.error).toBeNull();
    army = attachLeader.army;

    const attachSupport = attachUnit(army, apothecary.id, intercessors.id);
    expect(attachSupport.error).toBeNull();
    army = attachSupport.army;

    const attached = getAttachedUnits(army, intercessors.id);
    expect(attached.leader?.id).toBe(captain.id);
    expect(attached.support?.id).toBe(apothecary.id);
    expect(attached.all).toHaveLength(2);

    const refuseSecondLeader = canAttachUnit(army, secondLeader.id, intercessors.id);
    expect(refuseSecondLeader.allowed).toBe(false);
    expect(refuseSecondLeader.reason).toContain('already has a Leader');

    const refuseSecondSupport = canAttachUnit(army, secondSupport.id, intercessors.id);
    expect(refuseSecondSupport.allowed).toBe(false);
    expect(refuseSecondSupport.reason).toContain('already has a Support unit');

    const detached = attachUnit(army, captain.id, null);
    expect(detached.error).toBeNull();
    expect(getAttachedUnits(detached.army, intercessors.id).leader).toBeNull();
    expect(getAttachedUnits(detached.army, intercessors.id).support?.id).toBe(apothecary.id);
  });

  it('refuses combining two units that would put >1 enhancement in the same attached group', () => {
    const enhLeader = {
      ...captain,
      enhancement: { detachment: 'Gladius', id: 'e1', name: 'Relic Blade', points: 20 },
    };
    const enhBodyguard = {
      ...intercessors,
      enhancement: {
        detachment: 'Gladius',
        id: 'up1',
        name: 'Veteran Gear',
        points: 10,
        upgrade: true,
      },
    };
    const army = makeArmy({
      characters: [enhLeader, apothecary],
      battleline: [enhBodyguard],
    });

    expect(getAttachedGroupEnhancements(army, enhBodyguard.id)).toHaveLength(1);
    const refused = canAttachUnit(army, enhLeader.id, enhBodyguard.id);
    expect(refused.allowed).toBe(false);
    expect(refused.reason).toContain('at most 1 enhancement');

    // Attaching an unenhanced Support unit is still allowed.
    expect(canAttachUnit(army, apothecary.id, enhBodyguard.id).allowed).toBe(true);
  });

  it('clears dangling references via detachOrphansOnDelete without mutating untouched armies', () => {
    const attachedLeader = { ...captain, attachedToUnitId: intercessors.id };
    const attachedSupport = { ...apothecary, attachedToUnitId: intercessors.id };
    const army = makeArmy({
      characters: [attachedLeader, attachedSupport],
      battleline: [intercessors],
    });

    expect(detachOrphansOnDelete(army, 'non-existent')).toBe(army);

    const cleaned = detachOrphansOnDelete(army, intercessors.id);
    expect(cleaned.characters[0].attachedToUnitId).toBeUndefined();
    expect(cleaned.characters[1].attachedToUnitId).toBeUndefined();
  });
});
