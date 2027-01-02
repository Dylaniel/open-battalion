import { describe, expect, it } from 'vitest';
import type { Army, CopyPointBracket, ModelGroup, Unit } from '../types/army';
import { getEdition } from '../editions/registry';
import { addUnit, deleteUnit, duplicateUnit } from './armyActions';
import {
  calculateScaledArmyPoints,
  calculateUnitPointsForCopy,
  getArmyPickerPrice,
  getCopyPointBracket,
  getDatasheetCopyKey,
  getNextCopyBracket,
  getUnitCopyOrdinals,
  repriceArmyUnits,
} from './armyPricing';
import { copyArmyUnit, createArmyUnit } from './unitUtils';

const STATS = {
  movement: 6,
  toughness: 4,
  save: 3,
  wounds: 2,
  leadership: 7,
  objectiveControl: 2,
};

const makeModelGroup = (id: string, minQuantity: number, maxQuantity: number): ModelGroup => ({
  id,
  name: 'Trooper',
  category: 'follower',
  stats: STATS,
  minQuantity,
  maxQuantity,
  equippedWargear: ['rifle'],
  wargearNames: { rifle: 'Rifle' },
  availableOptions: [
    { id: 'opt-rifle', name: 'Rifle', description: 'Rifle', groupId: 'gun' },
    { id: 'opt-plasma', name: 'Plasma Gun', description: 'Plasma Gun', groupId: 'gun' },
  ],
  wargearGroups: [
    {
      id: 'gun',
      name: 'Gun',
      min: 1,
      max: 1,
      defaultOptionIds: ['opt-rifle'],
      replaces: ['rifle'],
    },
  ],
});

const makeScalingUnit = (
  id: string,
  copyPointTiers: CopyPointBracket[],
  overrides: Partial<Unit> = {}
): Unit => ({
  id,
  name: `Unit ${id}`,
  faction: 'Space Marines',
  role: 'ELITES',
  basePoints: 0,
  stats: STATS,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: { trooper: makeModelGroup('trooper', 5, 10) },
  pointTiers: copyPointTiers[0]?.pointTiers ?? [],
  copyPointTiers,
  ...overrides,
});

const makeArmy = (overrides: Partial<Army> = {}): Army => ({
  id: 'army-1',
  armyName: 'Test Army',
  edition: '11th',
  faction: 'Space Marines',
  detachment: '',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...overrides,
});

// All three MFM copy bracket patterns, each with multi-tier squad sizes (5 vs 10 models).
const patternOneAndTwoPlus: CopyPointBracket[] = [
  {
    minCopy: 1,
    maxCopy: 1,
    pointTiers: [
      { composition: { trooper: 5 }, points: 100 },
      { composition: { trooper: 10 }, points: 190 },
    ],
  },
  {
    minCopy: 2,
    pointTiers: [
      { composition: { trooper: 5 }, points: 130 },
      { composition: { trooper: 10 }, points: 250 },
    ],
  },
];

const patternOneTwoAndThreePlus: CopyPointBracket[] = [
  {
    minCopy: 1,
    maxCopy: 2,
    pointTiers: [
      { composition: { trooper: 5 }, points: 80 },
      { composition: { trooper: 10 }, points: 150 },
    ],
  },
  {
    minCopy: 3,
    pointTiers: [
      { composition: { trooper: 5 }, points: 110 },
      { composition: { trooper: 10 }, points: 210 },
    ],
  },
];

const patternOneThreeAndFourPlus: CopyPointBracket[] = [
  {
    minCopy: 1,
    maxCopy: 3,
    pointTiers: [
      { composition: { trooper: 5 }, points: 60 },
      { composition: { trooper: 10 }, points: 115 },
    ],
  },
  {
    minCopy: 4,
    pointTiers: [
      { composition: { trooper: 5 }, points: 90 },
      { composition: { trooper: 10 }, points: 175 },
    ],
  },
];

describe('getDatasheetCopyKey', () => {
  it('prefers datasheetId over instance id', () => {
    expect(getDatasheetCopyKey({ id: 'inst-1', datasheetId: 'intercessors' })).toBe('intercessors');
    expect(getDatasheetCopyKey({ id: 'intercessors' })).toBe('intercessors');
  });
});

describe('getCopyPointBracket', () => {
  it('returns undefined when copyPointTiers is absent or empty', () => {
    const plain = makeScalingUnit('plain', []);
    const without = makeScalingUnit('without', []);
    delete without.copyPointTiers;

    expect(getCopyPointBracket(plain, 1)).toBeUndefined();
    expect(getCopyPointBracket(without, 1)).toBeUndefined();
  });

  it('matches pattern 1st / 2nd+ across copies 1-4', () => {
    const sheet = makeScalingUnit('a', patternOneAndTwoPlus);
    expect(getCopyPointBracket(sheet, 1)?.minCopy).toBe(1);
    expect(getCopyPointBracket(sheet, 2)?.minCopy).toBe(2);
    expect(getCopyPointBracket(sheet, 3)?.minCopy).toBe(2);
    expect(getCopyPointBracket(sheet, 4)?.minCopy).toBe(2);
  });

  it('matches pattern 1st-2nd / 3rd+ across copies 1-4', () => {
    const sheet = makeScalingUnit('b', patternOneTwoAndThreePlus);
    expect(getCopyPointBracket(sheet, 1)?.minCopy).toBe(1);
    expect(getCopyPointBracket(sheet, 2)?.minCopy).toBe(1);
    expect(getCopyPointBracket(sheet, 3)?.minCopy).toBe(3);
    expect(getCopyPointBracket(sheet, 4)?.minCopy).toBe(3);
  });

  it('matches pattern 1st-3rd / 4th+ across copies 1-4', () => {
    const sheet = makeScalingUnit('c', patternOneThreeAndFourPlus);
    expect(getCopyPointBracket(sheet, 1)?.minCopy).toBe(1);
    expect(getCopyPointBracket(sheet, 2)?.minCopy).toBe(1);
    expect(getCopyPointBracket(sheet, 3)?.minCopy).toBe(1);
    expect(getCopyPointBracket(sheet, 4)?.minCopy).toBe(4);
  });

  it('falls back to the largest minCopy bracket only when exceeding all bounded brackets', () => {
    const bounded = makeScalingUnit('bounded', [
      { minCopy: 1, maxCopy: 2, pointTiers: [{ composition: { trooper: 5 }, points: 50 }] },
      { minCopy: 3, maxCopy: 4, pointTiers: [{ composition: { trooper: 5 }, points: 75 }] },
    ]);
    expect(getCopyPointBracket(bounded, 5)?.minCopy).toBe(3);
    expect(getCopyPointBracket(bounded, 0)).toBeUndefined();
    expect(getCopyPointBracket(bounded, Number.NaN)).toBeUndefined();

    const withGap = makeScalingUnit('gap', [
      { minCopy: 1, maxCopy: 1, pointTiers: [{ composition: { trooper: 5 }, points: 50 }] },
      { minCopy: 3, maxCopy: 4, pointTiers: [{ composition: { trooper: 5 }, points: 75 }] },
    ]);
    expect(getCopyPointBracket(withGap, 2)).toBeUndefined();
  });
});

describe('getUnitCopyOrdinals and roster order', () => {
  it('assigns 1-based ordinals strictly in CATEGORIES order without auto-optimizing', () => {
    const sheet = makeScalingUnit('flex', patternOneAndTwoPlus);
    const small = { ...createArmyUnit(sheet), id: 'small', composition: { trooper: 5 } };
    const large = { ...createArmyUnit(sheet), id: 'large', composition: { trooper: 10 } };
    const stub: Unit = {
      ...createArmyUnit(sheet),
      id: 'stub',
      missingDatasheet: true,
      totalPoints: 0,
    };

    // Put the SMALL squad earlier (battleline) and LARGE squad later (otherDatasheets).
    // Auto-optimization would price the large squad as copy #1; roster order prices small as #1.
    const army = makeArmy({
      characters: [stub],
      battleline: [small],
      otherDatasheets: [large],
    });

    const { copyIndexById, copyCountByKey } = getUnitCopyOrdinals(army);
    expect(copyIndexById.has('stub')).toBe(false);
    expect(copyIndexById.get('small')).toBe(1);
    expect(copyIndexById.get('large')).toBe(2);
    expect(copyCountByKey.get('flex')).toBe(2);

    // Total = 0 (stub) + 100 (small as #1) + 250 (large as #2) = 350.
    // Auto-optimized would have been 190 + 130 = 320.
    expect(calculateScaledArmyPoints(army)).toBe(350);
    expect(getEdition('11th').calculateArmyPoints(army)).toBe(350);
  });
});

describe('calculateUnitPointsForCopy', () => {
  it('returns 0 for missingDatasheet stubs', () => {
    const stub: Unit = {
      ...makeScalingUnit('stub', patternOneAndTwoPlus),
      missingDatasheet: true,
      totalPoints: 999,
    };
    expect(calculateUnitPointsForCopy(stub, 2)).toBe(0);
  });

  it('adds paid wargearPoints and selectedOptions on top of the matched copy bracket', () => {
    const sheet = makeScalingUnit('paid', patternOneAndTwoPlus, {
      wargearPoints: { 'plasma gun': 15 },
      options: [{ id: 'extra-flag', name: 'Banner', points: 20 }],
    });
    const unit: Unit = {
      ...createArmyUnit(sheet),
      composition: { trooper: 10 },
      wargear: { trooper: { 'opt-plasma': 2 } },
      selectedOptions: ['extra-flag'],
    };

    // Copy #1 (10 models): 190 + 2*15 (plasma) + 20 (banner) = 240
    expect(calculateUnitPointsForCopy(unit, 1)).toBe(240);
    // Copy #2 (10 models): 250 + 2*15 (plasma) + 20 (banner) = 300
    expect(calculateUnitPointsForCopy(unit, 2)).toBe(300);
    // Explicit selectedOptionIds override unit.selectedOptions
    expect(calculateUnitPointsForCopy(unit, 2, [])).toBe(280);
  });

  it('falls back to unit.pointTiers when no bracket matches', () => {
    const gapped = makeScalingUnit('gap', [
      { minCopy: 1, maxCopy: 1, pointTiers: [{ composition: { trooper: 5 }, points: 100 }] },
      { minCopy: 3, pointTiers: [{ composition: { trooper: 5 }, points: 140 }] },
    ]);
    expect(calculateUnitPointsForCopy(createArmyUnit(gapped), 2)).toBe(100);
  });
});

describe('getNextCopyBracket and getArmyPickerPrice', () => {
  it('returns the next copy ordinal and bracket across copies 1-4', () => {
    const sheet = makeScalingUnit('m3', patternOneThreeAndFourPlus, {
      wargearPoints: { 'plasma gun': 10 },
    });
    let army = makeArmy({ battleSize: 'custom', points: 2500 });

    const expected = [
      { nextCopy: 1, minCopy: 1, price: 60 },
      { nextCopy: 2, minCopy: 1, price: 60 },
      { nextCopy: 3, minCopy: 1, price: 60 },
      { nextCopy: 4, minCopy: 4, price: 90 },
    ];

    for (const step of expected) {
      const next = getNextCopyBracket(sheet, army);
      expect(next.nextCopy).toBe(step.nextCopy);
      expect(next.bracket?.minCopy).toBe(step.minCopy);
      expect(getArmyPickerPrice(sheet, army)).toBe(step.price);

      const added = addUnit(army, 'Other Datasheets', createArmyUnit(sheet));
      expect(added.error).toBeNull();
      army = added.army;
    }

    // Starting picks with paid wargear are included in getArmyPickerPrice.
    const withStartWargear = makeScalingUnit('paid-start', patternOneAndTwoPlus, {
      wargearPoints: { 'plasma gun': 15 },
      modelGroups: {
        trooper: {
          ...makeModelGroup('trooper', 5, 10),
          equippedWargear: [],
          wargearGroups: [
            {
              id: 'gun',
              name: 'Gun',
              min: 0,
              max: 1,
              defaultOptionIds: [],
              startOptionIds: ['opt-plasma'],
            },
          ],
        },
      },
    });
    expect(getArmyPickerPrice(withStartWargear, makeArmy())).toBe(100 + 5 * 15);
    const afterOne = addUnit(makeArmy(), 'Other Datasheets', createArmyUnit(withStartWargear)).army;
    expect(getArmyPickerPrice(withStartWargear, afterOne)).toBe(130 + 5 * 15);
  });
});

describe('repriceArmyUnits and armyActions integration', () => {
  it('preserves object identity when prices are unchanged and for 10th-edition armies', () => {
    const tenthUnit: Unit = {
      id: 't1',
      datasheetId: 'intercessors',
      name: 'Intercessors',
      faction: 'Space Marines',
      role: 'TROOPS',
      basePoints: 80,
      totalPoints: 80,
      stats: STATS,
      options: [],
      weapons: [],
      abilities: [],
    };
    const tenthArmy = makeArmy({ edition: '10th', battleline: [tenthUnit] });
    const repricedTenth = repriceArmyUnits(tenthArmy);
    expect(repricedTenth).toBe(tenthArmy);
    expect(repricedTenth.battleline).toBe(tenthArmy.battleline);
    expect(repricedTenth.battleline[0]).toBe(tenthUnit);

    const sheet = makeScalingUnit('s1', patternOneAndTwoPlus);
    const u1 = { ...createArmyUnit(sheet), id: 'u1', totalPoints: 100 };
    const u2 = { ...createArmyUnit(sheet), id: 'u2', totalPoints: 130 };
    const eleventhArmy = makeArmy({ otherDatasheets: [u1, u2] });
    const repriced = repriceArmyUnits(eleventhArmy);
    expect(repriced).toBe(eleventhArmy);
    expect(repriced.otherDatasheets[0]).toBe(u1);
    expect(repriced.otherDatasheets[1]).toBe(u2);
  });

  it('reprices remaining copies down after deleting copy #1', () => {
    const sheet = makeScalingUnit('step', patternOneTwoAndThreePlus);
    let army = makeArmy();
    army = addUnit(army, 'Other Datasheets', createArmyUnit(sheet)).army;
    army = duplicateUnit(army, 'Other Datasheets', copyArmyUnit(army.otherDatasheets[0])).army;
    army = duplicateUnit(army, 'Other Datasheets', copyArmyUnit(army.otherDatasheets[0])).army;

    expect(army.otherDatasheets.map((u) => u.totalPoints)).toEqual([80, 80, 110]);
    expect(calculateScaledArmyPoints(army)).toBe(270);

    // Deleting copy #1 shifts original copy #2 and #3 to ordinals #1 and #2.
    const firstId = army.otherDatasheets[0].id;
    const afterDelete = deleteUnit(army, firstId);
    expect(afterDelete.error).toBeNull();
    expect(afterDelete.army.otherDatasheets.map((u) => u.totalPoints)).toEqual([80, 80]);
    expect(calculateScaledArmyPoints(afterDelete.army)).toBe(160);
  });

  it('refuses addUnit and duplicateUnit when the duplicate surcharge breaches 4,000 pts', () => {
    // Copy #1 = 1900, copy #2 = 2200 -> total 4100 > 4000 ceiling!
    // (Without copyPointTiers surcharge, two copies would be 3800 <= 4000.)
    const costly = makeScalingUnit('titan-ish', [
      { minCopy: 1, maxCopy: 1, pointTiers: [{ composition: { trooper: 5 }, points: 1900 }] },
      { minCopy: 2, pointTiers: [{ composition: { trooper: 5 }, points: 2200 }] },
    ]);

    const first = addUnit(makeArmy(), 'Other Datasheets', createArmyUnit(costly));
    expect(first.error).toBeNull();
    expect(first.army.otherDatasheets[0].totalPoints).toBe(1900);

    const refusedAdd = addUnit(first.army, 'Other Datasheets', createArmyUnit(costly));
    expect(refusedAdd.army).toBe(first.army);
    expect(refusedAdd.error).toContain('4,100 points');
    expect(refusedAdd.error).toContain('4,000 points');

    const refusedDup = duplicateUnit(
      first.army,
      'Other Datasheets',
      copyArmyUnit(first.army.otherDatasheets[0])
    );
    expect(refusedDup.army).toBe(first.army);
    expect(refusedDup.error).toContain('4,100 points');
    expect(refusedDup.error).toContain('4,000 points');
  });

  it('skips missingDatasheet stubs from ordinals and keeps them at 0 pts during reprice', () => {
    const sheet = makeScalingUnit('s2', patternOneAndTwoPlus);
    const stub: Unit = {
      ...createArmyUnit(sheet),
      id: 'missing-1',
      missingDatasheet: true,
      totalPoints: 0,
    };
    const real = { ...createArmyUnit(sheet), id: 'real-1', totalPoints: 999 };
    const army = makeArmy({ otherDatasheets: [stub, real] });
    const repriced = repriceArmyUnits(army);

    expect(repriced.otherDatasheets[0]).toBe(stub);
    expect(repriced.otherDatasheets[0].totalPoints).toBe(0);
    // Because the stub was skipped, real-1 is copy #1 (100 pts), not copy #2 (130 pts).
    expect(repriced.otherDatasheets[1].totalPoints).toBe(100);
    expect(calculateScaledArmyPoints(repriced)).toBe(100);
  });

  it('adds valid enhancement points in calculateUnitPointsForCopy and repriceArmyUnits without copyPointTiers', () => {
    const plain: Unit = {
      id: 'c1',
      datasheetId: 'captain',
      name: 'Captain',
      faction: 'Space Marines',
      role: 'HQ',
      basePoints: 100,
      totalPoints: 100,
      stats: STATS,
      options: [],
      weapons: [],
      abilities: [],
      enhancement: { detachment: 'Det', id: 'e1', name: 'Relic', points: 25 },
    };
    const army = makeArmy({ characters: [plain] });
    const repriced = repriceArmyUnits(army);
    expect(repriced.characters[0].totalPoints).toBe(125);
    expect(calculateScaledArmyPoints(army)).toBe(125);
    expect(calculateUnitPointsForCopy({ ...plain, missingDatasheet: true }, 1)).toBe(0);
    expect(
      calculateUnitPointsForCopy(
        { ...plain, enhancement: { detachment: 'Det', id: 'e1', name: 'Bad', points: Number.NaN } },
        1
      )
    ).toBe(100);
  });
});
