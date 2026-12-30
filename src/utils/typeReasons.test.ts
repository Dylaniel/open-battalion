import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { LimitModifier, ModelGroup, Unit, WargearOption } from '@/types/army';
import { getHeaderReasons, getItemReason, isUnavailableType } from './typeReasons';
import type { TypeItemView, TypeView } from './typeWargear';
import { applyTypeCountChange, applyTypeItemChange, getUnitTypeView } from './unitTypeWargear';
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
