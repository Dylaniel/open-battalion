import { describe, expect, it } from 'vitest';
import type { AlliedOption, Unit } from '../types/army';
import {
  getAlliedUnitPrice,
  isAlliedEnhancementAllowed,
  isAlliedUnitAllowed,
  isAlliedWarlordAllowed,
  isEleventhAlliedUnit,
  MFM_ALLY_RULES,
} from './alliedUnits';
import { isOfferedUnder } from './armyCategories';

const STATS = {
  movement: 6,
  toughness: 4,
  save: 3,
  wounds: 4,
  leadership: 6,
  objectiveControl: 1,
};

const makeUnit = (overrides: Partial<Unit> = {}): Unit => ({
  id: 'u1',
  datasheetId: 'callidus-assassin',
  name: 'Callidus Assassin',
  faction: 'Imperial Agents',
  role: 'HQ',
  basePoints: 90,
  stats: STATS,
  options: [],
  weapons: [],
  abilities: [],
  ...overrides,
});

describe('alliedUnits (task 28.53)', () => {
  it('uses alliedPoints when taken as an ally and falls back to picker price otherwise', () => {
    const callidus = makeUnit({
      alliedRule: MFM_ALLY_RULES.AGENTS_OF_THE_IMPERIUM,
      alliedPoints: 100,
    });
    expect(isEleventhAlliedUnit(callidus)).toBe(true);
    expect(getAlliedUnitPrice(callidus, true)).toBe(100);
    expect(getAlliedUnitPrice(callidus, false)).toBe(90);

    const invalidPts = makeUnit({ alliedPoints: Number.NaN });
    expect(getAlliedUnitPrice(invalidPts, true)).toBe(90);
  });

  it('checks cannotBeWarlord and cannotTakeEnhancements flags', () => {
    const restricted = makeUnit({
      cannotBeWarlord: true,
      cannotTakeEnhancements: true,
    });
    expect(isAlliedWarlordAllowed(restricted)).toBe(false);
    expect(isAlliedEnhancementAllowed(restricted)).toBe(false);

    const allowed = makeUnit({
      alliedRule: MFM_ALLY_RULES.AELDARI_YNNARI,
      cannotBeWarlord: false,
      cannotTakeEnhancements: false,
    });
    expect(isAlliedWarlordAllowed(allowed)).toBe(true);
    expect(isAlliedEnhancementAllowed(allowed)).toBe(true);
  });

  it('evaluates MFM ally options and detachment requirements', () => {
    const options: AlliedOption[] = [
      {
        id: MFM_ALLY_RULES.AGENTS_OF_THE_IMPERIUM,
        name: 'Agents of the Imperium',
        sourceFactions: ['imperial-agents'],
        detachments: [],
        units: [{ targetFaction: 'imperial-agents', targetId: 'callidus-assassin' }],
        cannotBeWarlord: true,
        cannotTakeEnhancements: true,
        exclusive: false,
      },
      {
        id: MFM_ALLY_RULES.DEATHWATCH_SUPPORT,
        name: 'Deathwatch',
        sourceFactions: ['black-templars'],
        detachments: ['4fde4216-b0dd-4665-8556-2d394d293ed6'],
        units: [{ targetFaction: 'deathwatch', targetId: 'watch-master' }],
        cannotBeWarlord: true,
        cannotTakeEnhancements: false,
        exclusive: false,
      },
    ];

    const callidus = makeUnit({
      alliedRule: MFM_ALLY_RULES.AGENTS_OF_THE_IMPERIUM,
      alliedPoints: 100,
    });
    const watchMaster = makeUnit({
      datasheetId: 'watch-master',
      name: 'Watch Master',
      alliedRule: MFM_ALLY_RULES.DEATHWATCH_SUPPORT,
    });

    expect(isAlliedUnitAllowed(callidus, 'Blood Angels', options, [])).toBe(true);
    expect(isAlliedUnitAllowed(watchMaster, 'Blood Angels', options, [])).toBe(false);
    expect(
      isAlliedUnitAllowed(watchMaster, 'Blood Angels', options, [
        '4fde4216-b0dd-4665-8556-2d394d293ed6',
      ])
    ).toBe(true);

    // Fallback MFM rule checks when no options array is supplied.
    const bloodletters = makeUnit({
      datasheetId: 'bloodletters',
      alliedRule: MFM_ALLY_RULES.WORLD_EATERS_BLOOD_LEGIONS,
    });
    expect(isAlliedUnitAllowed(bloodletters, 'World Eaters')).toBe(true);
    expect(isAlliedUnitAllowed(bloodletters, 'Aeldari')).toBe(false);

    const harlequins = makeUnit({
      datasheetId: 'troupe-master',
      alliedRule: MFM_ALLY_RULES.AELDARI_HARLEQUINS,
    });
    expect(isAlliedUnitAllowed(harlequins, 'Aeldari')).toBe(true);
    expect(isAlliedUnitAllowed(harlequins, 'World Eaters')).toBe(false);
  });

  it('offers 11th allied units under Allied Units category only', () => {
    const callidus = makeUnit({
      alliedRule: MFM_ALLY_RULES.AGENTS_OF_THE_IMPERIUM,
      alliedPoints: 100,
    });
    expect(isOfferedUnder(callidus, 'Allied Units')).toBe(true);
    expect(isOfferedUnder(callidus, 'Characters')).toBe(false);
    expect(isOfferedUnder(callidus, 'Other Datasheets')).toBe(false);
  });
});
