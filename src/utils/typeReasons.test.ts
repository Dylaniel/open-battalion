import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { LimitModifier, ModelGroup, Unit, WargearOption } from '@/types/army';
import { formatCountName } from './typeLabels';
import {
  getGroupOptionReason,
  getHeaderReasons,
  getItemReason,
  isUnavailableType,
} from './typeReasons';
import type { TypeItemView, TypeView } from './typeWargear';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
} from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';
import { swapUnit } from './testMakeupUnits';
import { HAS_REAL_DATA, loadRealFactionSync, REAL_DATA_DIR } from './testRealData';

const real = (list: unknown, id: string): Unit =>
  createArmyUnit((list as Unit[]).find((u) => u.id === id) as Unit);
const view = (unit: Unit, typeId: string): TypeView =>
  getUnitTypeView(unit).find((v) => v.id === typeId) as TypeView;
const item = (v: TypeView, key: string): TypeItemView =>
  v.items.find((i) => i.key === key) as TypeItemView;
const VET = 'sternguard-veteran';

const click = (unit: Unit, ...steps: Array<[string, string]>): Unit =>
  steps.reduce(
    (u, [kind, arg]) =>
      kind === 'inc'
        ? applyTypeCountChange(u, arg, 1)
        : kind === 'dec'
          ? applyTypeCountChange(u, arg, -1)
          : applyTypeItemChange(u, VET, arg, kind === 'add' ? 'add' : 'remove'),
    unit
  );

describe.runIf(HAS_REAL_DATA)('header reasons', { timeout: 30_000 }, () => {
  let start: Unit;
  beforeAll(() => {
    start = real(loadRealFactionSync('space-marines'), 'sternguard-veteran-squad');
  });

  it('Sternguard at the fewest models: "-" says so, "+" has no reason', () => {
    const reasons = getHeaderReasons(start, getUnitTypeView(start))[VET];
    expect(reasons).toEqual({ decrease: 'At the fewest models' });
  });

  it('Sternguard at 9 veterans (10 models): "+" says the unit is at its most', () => {
    const full = click(start, ['inc', VET], ['inc', VET], ['inc', VET], ['inc', VET], ['inc', VET]);
    expect(view(full, VET).models).toBe(9);
    expect(getHeaderReasons(full, getUnitTypeView(full))[VET]).toEqual({
      increase: 'At the most models for this unit',
    });
  });

  it('Sternguard with two specials: "-" is enabled and has no reason', () => {
    let unit = click(start, ['inc', VET], ['inc', VET], ['inc', VET], ['inc', VET], ['inc', VET]);
    unit = click(unit, ['add', 'pyrecannon'], ['add', 'sternguard heavy bolter']);
    const v = view(unit, VET);
    expect(v.canDecrease).toBe(true);
    const reasons = getHeaderReasons(unit, getUnitTypeView(unit))[VET];
    expect(reasons.decrease).toBeUndefined();
    expect(reasons.increase).toBe('At the most models for this unit');
  });

  it('an enabled button has no reason', () => {
    const mid = click(start, ['inc', VET], ['inc', VET]);
    expect(getHeaderReasons(mid, getUnitTypeView(mid))[VET]).toBeUndefined();
  });

  it('every disabled header button of every real unit has a reason, an enabled one has none', () => {
    for (const file of readdirSync(REAL_DATA_DIR)) {
      const units = JSON.parse(readFileSync(path.join(REAL_DATA_DIR, file), 'utf8')) as Unit[];
      for (const raw of units) {
        if (raw.modelGroups === undefined) continue;
        const unit = createArmyUnit(raw);
        const views = getUnitTypeView(unit);
        const reasons = getHeaderReasons(unit, views);
        for (const v of views) {
          expect(reasons[v.id]?.increase !== undefined, `${unit.id} ${v.id} +`).toBe(
            !v.canIncrease
          );
          expect(reasons[v.id]?.decrease !== undefined, `${unit.id} ${v.id} -`).toBe(
            !v.canDecrease
          );
        }
      }
    }
  });
});

describe.runIf(HAS_REAL_DATA)('item reasons', { timeout: 30_000 }, () => {
  let start: Unit;
  beforeAll(() => {
    start = real(loadRealFactionSync('space-marines'), 'sternguard-veteran-squad');
  });

  it('an option "+" at its limit says so (Heavy bolter once a special is taken)', () => {
    // At 5 models the unit allows one special weapon.
    const picked = click(start, ['add', 'pyrecannon']);
    const heavy = item(view(picked, VET), 'sternguard heavy bolter');
    expect(heavy.canAdd).toBe(false);
    expect(getItemReason(heavy, 'add')).toBe('At its limit');
    expect(getItemReason(heavy, 'remove')).toBeUndefined(); // at 0: no reason needed
    const taken = item(view(picked, VET), 'pyrecannon');
    expect(getItemReason(taken, 'remove')).toBeUndefined(); // enabled
  });

  it('Battle Sisters: the other specials say "At its limit" after a Meltagun and a Heavy bolter', () => {
    const sisters = real(loadRealFactionSync('adepta-sororitas'), 'battle-sisters-squad');
    const typeId = 'battle-sister';
    const next = (u: Unit, key: string): Unit => applyTypeItemChange(u, typeId, key, 'add');
    const unit = next(next(sisters, 'meltagun'), 'heavy bolter');
    const v = view(unit, typeId);
    const limited = v.items.filter(
      (i) => (i.itemClass === 'option' || i.itemClass === 'label') && !i.canAdd
    );
    expect(limited.length).toBeGreaterThan(0);
    limited.forEach((i) => expect(getItemReason(i, 'add')).toBe('At its limit'));
  });

  it('fixed and default items have none here (their reasons are in the row)', () => {
    const v = view(start, VET);
    for (const i of v.items.filter((x) => x.itemClass === 'fixed' || x.itemClass === 'default')) {
      expect(getItemReason(i, 'add')).toBeUndefined();
      expect(getItemReason(i, 'remove')).toBeUndefined();
    }
  });

  it('a "-" that is disabled while the item is held gets a reason', () => {
    const held = { count: 2, canRemove: false, canAdd: true, itemClass: 'option' } as TypeItemView;
    expect(getItemReason(held, 'remove')).toBe("Can't remove with the current choices");
  });
});

const statline = {
  movement: 1,
  toughness: 1,
  save: '1+',
  wounds: 1,
  leadership: '1+',
  objectiveControl: 1,
};

/** A made-up unit of one size. */
const madeUp = (groups: ModelGroup[], composition: Record<string, number>): Unit => ({
  id: 'made-up-reasons',
  name: 'Made Up',
  faction: 'Test',
  role: 'ELITES',
  basePoints: 100,
  stats: statline,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: Object.fromEntries(groups.map((g) => [g.id, g])),
  pointTiers: [{ composition, points: 100 }],
});

const member = (id: string, max: number, extra: Partial<ModelGroup> = {}): ModelGroup => ({
  id,
  name: id,
  typeId: 'squad',
  typeName: 'Squad',
  category: 'follower',
  stats: statline,
  minQuantity: 0,
  maxQuantity: max,
  availableOptions: [],
  equippedWargear: [],
  ...extra,
});

const carrying = (id: string, max: number): ModelGroup =>
  member(id, max, { equippedWargear: [id], wargearNames: { [id]: id } });

const gear = (groupId: string, id: string): WargearOption => ({
  id,
  name: id,
  description: id,
  groupId,
});

/** No `id` while two or more models hold the option `of`. */
const barredBy = (of: string): LimitModifier => ({
  field: 'max',
  op: 'set',
  value: 0,
  when: {
    count: { kind: 'option', refs: [{ modelGroupId: 'gunner', optionId: of }] },
    op: 'atLeast',
    value: 2,
  },
});

describe('a "+" refused only because every model holds another item', () => {
  const squad = (): Unit =>
    createArmyUnit(
      madeUp([member('plain', 3), carrying('revolver', 3), carrying('launcher', 1)], { plain: 3 })
    );
  const armed = (): Unit => {
    let unit = squad();
    for (let n = 0; n < 3; n += 1) unit = applyTypeItemChange(unit, 'squad', 'revolver', 'add');
    return unit;
  };

  it('names the item to take off first', () => {
    const launcher = item(view(armed(), 'squad'), 'launcher');
    expect(launcher).toMatchObject({ count: 0, canAdd: false });
    expect(getItemReason(launcher, 'add')).toBe('Press "-" on revolver first');
    const freed = applyTypeItemChange(armed(), 'squad', 'revolver', 'remove');
    expect(item(view(freed, 'squad'), 'launcher').canAdd).toBe(true);
  });

  it('says nothing new while a model is free', () => {
    expect(item(view(squad(), 'squad'), 'launcher').heldBy).toBeUndefined();
  });

  it('says so in plain words when one item off is not enough', () => {
    let unit = createArmyUnit(
      madeUp(
        [
          member('gunner', 2, {
            minQuantity: 2,
            wargearGroups: [
              { id: 'pair', name: 'Pair', min: 0, max: 2, defaultOptionIds: [] },
              {
                id: 'big',
                name: 'Big',
                min: 0,
                max: 1,
                defaultOptionIds: [],
                limitModifiers: [barredBy('x'), barredBy('y')],
              },
            ],
            availableOptions: [gear('pair', 'x'), gear('pair', 'y'), gear('big', 'z')],
          }),
        ],
        { gunner: 2 }
      )
    );
    for (const key of ['x', 'x', 'y', 'y']) unit = applyTypeItemChange(unit, 'squad', key, 'add');
    const z = item(view(unit, 'squad'), 'z');
    expect(z).toMatchObject({ count: 0, canAdd: false, heldBy: {} });
    expect(getItemReason(z, 'add')).toBe('Every model it could go on holds another item');
  });
});

describe('a traded default has an item’s reasons', () => {
  const pair = (): Unit =>
    createArmyUnit(
      madeUp(
        [
          member('suit', 2, {
            minQuantity: 2,
            wargearGroups: [
              { id: 'arms', name: 'Arms', min: 2, max: 2, defaultOptionIds: ['left', 'right'] },
            ],
            availableOptions: [gear('arms', 'left'), gear('arms', 'right')],
          }),
        ],
        { suit: 2 }
      )
    );

  it('at its start, a "-" says to add the other weapon', () => {
    const left = item(view(pair(), 'squad'), 'left');
    expect(left).toMatchObject({ canRemove: false, traded: { insteadAdd: 'right' } });
    expect(getItemReason(left, 'add')).toBeUndefined();
    expect(getItemReason(left, 'remove')).toBe('Add 1 right instead');
  });

  it('at its most, "+" says it is at its limit, and the other at none needs no "-" reason', () => {
    let unit = pair();
    for (let n = 0; n < 2; n += 1) unit = applyTypeItemChange(unit, 'squad', 'left', 'add');
    const left = item(view(unit, 'squad'), 'left');
    const right = item(view(unit, 'squad'), 'right');
    expect(left).toMatchObject({ count: 4, canAdd: false, canRemove: true });
    expect(getItemReason(left, 'add')).toBe('At its limit');
    expect(right).toMatchObject({ count: 0, canRemove: false, canAdd: true });
    expect(getItemReason(right, 'remove')).toBeUndefined();
  });
});

describe('a type that cannot be had', () => {
  it('is unavailable: no models, and "+" would pass the most models of the unit', () => {
    const sheet = swapUnit();
    delete sheet.modelSwap;
    const composition = createArmyUnit(swapUnit()).composition;
    const views = getUnitTypeView({ ...createArmyUnit(sheet), composition });
    const team = views.find((v) => v.name === 'Test Gun Team');
    expect(team).toMatchObject({ models: 0, canIncrease: false });
    expect(views.filter(isUnavailableType)).toEqual([team]);
  });
});

describe.runIf(HAS_REAL_DATA)('unavailable types', { timeout: 30_000 }, () => {
  it('Death Korps Grenadier Squad: the Heavy Weapons Team has no models at first and can get one', () => {
    const unit = real(
      loadRealFactionSync('astra-militarum'),
      'death-korps-grenadier-squad-legends'
    );
    const team = getUnitTypeView(createArmyUnit(unit)).find((v) => v.name === 'Heavy Weapons Team');
    expect(team).toMatchObject({ models: 0, canIncrease: true });
    expect(isUnavailableType(team!)).toBe(false);
  });

  it('a type with models, or whose "+" works, is not unavailable', () => {
    const unit = real(loadRealFactionSync('space-marines'), 'sternguard-veteran-squad');
    expect(getUnitTypeView(unit).filter(isUnavailableType)).toEqual([]);
  });

  it('crusader-squad, jakhals and the Death Korps Heavy Weapons Team are reachable at default', () => {
    const all = readdirSync(REAL_DATA_DIR).flatMap(
      (f) => JSON.parse(readFileSync(path.join(REAL_DATA_DIR, f), 'utf8')) as Unit[]
    );
    const fixedNow: Array<[string, string]> = [
      ['crusader-squad', 'Neophyte'],
      ['jakhals', 'Dishonoured'],
      // Its "+" swaps two Grenadiers for the Team (task 21.97).
      ['death-korps-grenadier-squad-legends', 'Heavy Weapons Team'],
    ];
    for (const [id, name] of fixedNow) {
      const raw = all.find((u) => u.id === id) as Unit;
      const dead = getUnitTypeView(createArmyUnit(raw)).filter(isUnavailableType);
      expect(
        dead.some((v) => v.name === name),
        `${id}: ${dead.map((v) => v.name).join(', ')}`
      ).toBe(false);
    }
  });
});

describe('formatCountName', () => {
  it('formats singular, regular plural, -man plural, and fallback × notation', () => {
    expect(formatCountName(1, 'Grenadier')).toBe('1 Grenadier');
    expect(formatCountName(-2, 'Grenadier')).toBe('2 Grenadiers');
    expect(formatCountName(2, 'Atalan Wolfquad')).toBe('2 Atalan Wolfquads');
    expect(formatCountName(2, 'Guardsman')).toBe('2 Guardsmen');
    expect(formatCountName(2, 'Skitarii')).toBe('2 Skitariis');
    expect(formatCountName(2, 'Heavy Boy')).toBe('2× Heavy Boy');
    expect(formatCountName(3, 'Astartes')).toBe('3× Astartes');
  });
});

describe.runIf(HAS_REAL_DATA)('batch 26 task 27.40 actionable reasons', { timeout: 30_000 }, () => {
  it('Note 1: Sicarian Infiltrators over-limit Princeps at unit floor tells user what to do', () => {
    const base = real(loadRealFactionSync('adeptus-mechanicus'), 'sicarian-infiltrators');
    const unit: Unit = {
      ...base,
      composition: {
        'sicarian-infiltrator-power-weapon-stubcarbine': 3,
        'sicarian-infiltrator-taser-goad-flechette-blaster': 0,
        'sicarian-infiltrator-princeps-power-weapon-stub-carbine': 1,
        'sicarian-infiltrator-princeps-taser-goad-flechette-blaster': 1,
      },
    };
    const reasons = getHeaderReasons(unit, getUnitTypeView(unit));
    expect(reasons['sicarian-infiltrator-princeps'].decrease).toBe(
      'Add another model or remove a weapon first'
    );
  });

  it('Note 2a: Hernkyn Yaegirs specialists name Bolt revolver to remove first', () => {
    const base = real(loadRealFactionSync('leagues-of-votann'), 'hernkyn-yaegirs');
    const unit: Unit = {
      ...base,
      composition: {
        'hernkyn-yaegir-w-bolt-shotgun': 0,
        'hernkyn-yaegir-w-apm-launcher': 1,
        'hernkyn-yaegir-w-magna-coil-rifle': 1,
        'hernkyn-yaegir-w-revolver-and-knife': 7,
        'yaegir-theyn': 1,
      },
      wargear: { 'yaegir-theyn': { 'weapon-bolt-revolver-and-plasma-knife': 1 } },
    };
    const yaegir = view(unit, 'hernkyn-yaegir');
    expect(getItemReason(item(yaegir, 'apm launcher'), 'remove')).toBe(
      'Press "-" on Bolt revolver first'
    );
    expect(getItemReason(item(yaegir, 'magna coil rifle'), 'remove')).toBe(
      'Press "-" on Bolt revolver first'
    );
  });

  it('Note 2b: Crisis Battlesuits [Legends] Shas’ui burst cannon says to add another weapon first', () => {
    const unit = real(loadRealFactionSync('t-au-empire'), 'crisis-battlesuits-legends');
    const burst = item(view(unit, 'crisis-shasui'), 'burst cannon');
    expect(burst.count).toBe(2);
    expect(burst.canRemove).toBe(false);
    expect(getItemReason(burst, 'remove')).toBe('Add another weapon first');
  });

  it('Note 2c: Crisis Fireknife Battlesuits Shas’vre counter group disabled "-" gives actionable reason', () => {
    const unit = real(loadRealFactionSync('t-au-empire'), 'crisis-fireknife-battlesuits');
    const weapons = view(unit, 'crisis-fireknife-shasvre').groups!.find((g) => g.id === 'weapons')!;
    const missile = weapons.options.find((o) => o.id === 'weapons-missile-pod')!;
    const plasma = weapons.options.find((o) => o.id === 'weapons-plasma-rifle')!;
    expect(getGroupOptionReason(weapons, missile, 'remove')).toBe('Add 1 Plasma rifle instead');
    expect(getGroupOptionReason(weapons, plasma, 'remove')).toBe('Add 1 Missile pod instead');
    expect(
      getGroupOptionReason(
        { ...weapons, options: [{ ...missile, canAdd: false, removeInsteadAdd: undefined }] },
        { ...missile, canAdd: false, removeInsteadAdd: undefined },
        'remove'
      )
    ).toBe('At the minimum required');
  });

  it('Note 2d: Command Squad [Legends] second claws names Plasma pistol to remove first', () => {
    let unit = real(loadRealFactionSync('space-marines'), 'command-squad-legends');
    unit = applyTypeItemChange(unit, 'company-veterans', 'plasma pistol', 'add');
    unit = applyTypeItemChange(unit, 'company-veterans', 'twin lightning claws', 'add');
    const claws = item(view(unit, 'company-veterans'), 'twin lightning claws');
    expect(claws.count).toBe(1);
    expect(claws.canAdd).toBe(false);
    expect(getItemReason(claws, 'add')).toBe('Press "-" on Plasma pistol first');
  });

  it('Note 2e: Deathwatch Veterans saved at 10 models without Sergeant tells user to remove another model first', () => {
    const base = real(loadRealFactionSync('deathwatch'), 'deathwatch-veterans');
    const unit: Unit = {
      ...base,
      composition: {
        ...base.composition,
        'veteran-w-boltgun-and-power-weapon': 10,
        'sgt-w-boltgun-and-power-weapon': 0,
      },
    };
    const reasons = getHeaderReasons(unit, getUnitTypeView(unit));
    expect(reasons.sgt.increase).toBe('Remove another model first');
  });

  it('Note 4: Corsair Skyreavers Fusion gun names the weapon holding the shared limit', () => {
    let unit = real(loadRealFactionSync('aeldari'), 'corsair-skyreavers');
    unit = applyTypeItemChange(unit, 'skyreaver', 'corsair blaster', 'add');
    unit = applyTypeItemChange(unit, 'skyreaver', 'flamer', 'add');
    const fusion = item(view(unit, 'skyreaver'), 'fusion gun');
    expect(fusion.count).toBe(0);
    expect(fusion.canAdd).toBe(false);
    expect(getItemReason(fusion, 'add')).toBe('Press "-" on Close Combat Weapon first');
  });

  it('Note 5: Krieg Command Squad chainsword veteran pistol swap tells user to select Laspistol first', () => {
    const base = real(loadRealFactionSync('astra-militarum'), 'krieg-command-squad');
    const withPlasma = applyTypeWargearChange(
      base,
      'veteran-guardsman-w-chainsword',
      'laspistol-plasma-pistol',
      'select'
    );
    const laspistolGroup = view(withPlasma, 'veteran-guardsman-w-chainsword').groups!.find(
      (g) => g.id === 'laspistol'
    )!;
    const bolt = laspistolGroup.options.find((o) => o.id === 'laspistol-bolt-pistol')!;
    expect(getGroupOptionReason(laspistolGroup, bolt, 'select')).toBe('Select Laspistol first');

    const withBolt = applyTypeWargearChange(
      base,
      'veteran-guardsman-w-chainsword',
      'laspistol-bolt-pistol',
      'select'
    );
    const boltGroup = view(withBolt, 'veteran-guardsman-w-chainsword').groups!.find(
      (g) => g.id === 'laspistol'
    )!;
    const plasma = boltGroup.options.find((o) => o.id === 'laspistol-plasma-pistol')!;
    expect(getGroupOptionReason(boltGroup, plasma, 'select')).toBe('Select Laspistol first');
  });

  it('Note 8: Atalan Jackals with 8 Jackals and 2 Wolfquads names Atalan Wolfquad on disabled "-"', () => {
    let unit = real(loadRealFactionSync('genestealer-cults'), 'atalan-jackals');
    for (let i = 0; i < 4; i += 1) unit = applyTypeCountChange(unit, 'atalan-jackal', 1);
    unit = applyTypeCountChange(unit, 'atalan-wolfquad', 1);
    const reasons = getHeaderReasons(unit, getUnitTypeView(unit));
    expect(reasons['atalan-jackal'].decrease).toBe('Remove 1 Atalan Wolfquad first');
  });

  it('Finding 2: Wulfen Dreadnought and Warhound Titan never emit misleading Add-instead reasons', () => {
    const wulfen = real(loadRealFactionSync('space-wolves'), 'wulfen-dreadnought');
    const wulfenGroup = view(wulfen, 'wulfen-dreadnought').groups!.find((g) => g.id === 'wargear')!;
    const claw = wulfenGroup.options.find((o) => o.id === 'wargear-great-wolf-claw')!;
    expect(claw.count).toBe(1);
    expect(claw.canRemove).toBe(false);
    expect(claw.removeInsteadAdd).toBeUndefined();
    expect(getGroupOptionReason(wulfenGroup, claw, 'remove')).toBe('At the minimum required');

    const warhound = real(loadRealFactionSync('space-marines'), 'warhound-titan');
    const warhoundGroup = view(warhound, 'warhound-titan').groups!.find((g) => g.id === 'weapons')!;
    const vulcan = warhoundGroup.options.find(
      (o) => o.id === 'weapons-warhound-vulcan-mega-bolter'
    )!;
    expect(vulcan.count).toBe(1);
    expect(vulcan.canRemove).toBe(false);
    expect(vulcan.removeInsteadAdd).toBe('Warhound plasma blastgun');
    expect(getGroupOptionReason(warhoundGroup, vulcan, 'remove')).toBe(
      'Add 1 Warhound plasma blastgun instead'
    );
  });

  it('QA D1: disabled select options only emit Select X first when selecting X unlocks them', () => {
    // Death Guard Helbrute: Missile launcher in Replace multi-melta is blocked by shared limit 1/1
    // from Replace helbrute fist; Twin heavy bolter does not unlock it.
    const helbrute = applyTypeWargearChange(
      real(loadRealFactionSync('death-guard'), 'helbrute'),
      'helbrute',
      'replace-helbrute-fist-missile-launcher',
      'select'
    );
    const meltaGroup = view(helbrute, 'helbrute').groups!.find(
      (g) => g.id === 'replace-multi-melta'
    )!;
    const missile = meltaGroup.options.find(
      (o) => o.id === 'replace-multi-melta-missile-launcher'
    )!;
    expect(missile.canAdd).toBe(false);
    expect(missile.selectFirst).toBeUndefined();
    expect(getGroupOptionReason(meltaGroup, missile, 'select')).toBe('At its limit');

    // Chaos Terminator Squad: fill unit & chainfists to the shared limit so the champion's
    // Chainfist is blocked; Accursed weapon does not unlock it.
    let termies = real(loadRealFactionSync('chaos-space-marines'), 'chaos-terminator-squad');
    for (let i = 0; i < 10; i += 1) {
      const inc = getUnitTypeView(termies).find((v) => v.canIncrease);
      if (!inc) break;
      termies = applyTypeCountChange(termies, inc.id, 1);
    }
    for (let i = 0; i < 4; i += 1) {
      termies = applyTypeItemChange(termies, 'chaos-terminator', 'chainfist', 'add');
    }
    const champGroup = view(termies, 'terminator-champion').groups!.find(
      (g) => g.id === 'accursed-weapon'
    )!;
    const chainfist = champGroup.options.find((o) => o.id === 'accursed-weapon-chainfist')!;
    expect(chainfist.canAdd).toBe(false);
    expect(chainfist.selectFirst).toBeUndefined();
    expect(getGroupOptionReason(champGroup, chainfist, 'select')).toBe('At its limit');
  });
});

describe('count-0 blocked item reason (11.22)', () => {
  it('says every model holds another item when count is 0 and no model is free', () => {
    const walkers = createArmyUnit(
      madeUp(
        [
          member('walker', 2, {
            minQuantity: 2,
            maxQuantity: 2,
            wargearGroups: [
              { id: 'gun', name: 'Gun', min: 1, max: 1, defaultOptionIds: ['laser'] },
            ],
            availableOptions: [
              { ...gear('gun', 'laser'), exclusiveWith: ['cannon', 'flamer'] },
              { ...gear('gun', 'cannon'), exclusiveWith: ['laser', 'flamer'] },
              { ...gear('gun', 'flamer'), exclusiveWith: ['laser', 'cannon'] },
            ],
          }),
        ],
        { walker: 2 }
      )
    );
    const flamer = item(view(walkers, 'squad'), 'flamer');
    expect(flamer.count).toBe(0);
    expect(flamer.canAdd).toBe(true);
    let armed = applyTypeItemChange(walkers, 'squad', 'cannon', 'add');
    armed = applyTypeItemChange(armed, 'squad', 'cannon', 'add');
    const blocked = item(view(armed, 'squad'), 'flamer');
    expect(blocked.count).toBe(0);
    expect(blocked.canAdd).toBe(false);
    expect(getItemReason(blocked, 'add')).not.toBe('At its limit');
  });
});
