/**
 * The cost of a header "-" on a squad with many different weapons (task 21.93), held by counting
 * instead of timing: loadouts no limit can tell apart (`alikeOptions`, `typeRemoval.ts`) are
 * judged once, and their rank is read without building their state. Invented units only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ModelGroup, Unit, WargearOption } from '@/types/army';
import * as findings from './typeFindings';
import { leavingModels, trimExcess } from './typeRemoval';
import { buildItems } from './typeItems';
import { getModelTypes } from './modelTypes';
import { applyTypeCountChange } from './unitTypeWargear';
import * as selection from './wargearSelection';

vi.mock('./typeFindings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./typeFindings')>();
  return { ...actual, collectFindings: vi.fn(actual.collectFindings) };
});
vi.mock('./wargearSelection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./wargearSelection')>();
  return { ...actual, effectiveWargear: vi.fn(actual.effectiveWargear) };
});

const stats = {
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: '6+',
  objectiveControl: 2,
};

const WEAPONS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

const option = (id: string, extra: Partial<WargearOption> = {}): WargearOption => ({
  id,
  name: `Weapon ${id}`,
  description: `Weapon ${id}`,
  groupId: 'arms',
  ...extra,
});

/** Eight models, each with up to three picks out of `options`, and `start` for a new one. */
const squad = (options: WargearOption[], extra: Partial<Unit>, start?: string): Unit => {
  const member: ModelGroup = {
    id: 'troopers',
    name: 'troopers',
    category: 'follower',
    stats,
    minQuantity: 2,
    maxQuantity: 8,
    equippedWargear: [],
    availableOptions: options,
    wargearGroups: [
      {
        id: 'arms',
        name: 'arms',
        min: 0,
        max: 3,
        defaultOptionIds: [],
        ...(start === undefined ? {} : { startOptionIds: [start] }),
      },
    ],
  };
  return {
    id: 'invented',
    name: 'Invented',
    faction: 'Space Marines',
    role: 'TROOPS',
    basePoints: 10,
    stats,
    options: [],
    weapons: [],
    abilities: [],
    pointTiers: [2, 3, 4, 5, 6, 7, 8].map((n) => ({
      composition: { troopers: n },
      points: 10 * n,
    })),
    modelGroups: { troopers: member },
    composition: { troopers: 8 },
    ...extra,
  };
};

/** One unit-level pick per model at most, held by all eight: no single model can leave alone. */
const badges: Partial<Unit> = {
  unitWargearOptions: [
    { id: 'badge', name: 'badge', description: 'badge', groupId: 'badges' },
  ] as Unit['unitWargearOptions'],
  unitWargearGroups: [
    {
      id: 'badges',
      name: 'badges',
      min: 0,
      max: 0,
      defaultOptionIds: [],
      limitModifiers: [{ field: 'max', op: 'add', value: 1, perCount: { kind: 'models' } }],
    },
  ],
  unitWargear: { badge: 8 },
};

const stored = (ids: string[], n: number): Record<string, number> =>
  Object.fromEntries(ids.map((id) => [id, n]));

const leavingOf = (unit: Unit) => {
  const [type] = getModelTypes(unit);
  return leavingModels(unit, type, buildItems(unit, type), {
    composition: unit.composition!,
    wargear: unit.wargear,
  });
};

describe('the cost of a "-" with many different weapons (task 21.93)', () => {
  beforeEach(() => {
    vi.mocked(findings.collectFindings).mockClear();
    vi.mocked(selection.effectiveWargear).mockClear();
  });

  it('judges and reads loadouts no limit tells apart once, not one by one', () => {
    const unit = squad(
      WEAPONS.map((id) => option(id)),
      {
        ...badges,
        wargear: { troopers: stored(WEAPONS, 2) },
      }
    );
    const loadouts = leavingOf(unit).length;
    expect(loadouts).toBeGreaterThan(250);
    vi.mocked(findings.collectFindings).mockClear();
    vi.mocked(selection.effectiveWargear).mockClear();

    const next = applyTypeCountChange(unit, getModelTypes(unit)[0].id, -1);

    expect(next.composition).toEqual({ troopers: 7 });
    expect(next.unitWargear).toEqual({ badge: 7 });
    // Four kinds of loadout here (none to three weapons), and the trim of one model.
    expect(vi.mocked(findings.collectFindings).mock.calls.length).toBeLessThan(40);
    expect(vi.mocked(selection.effectiveWargear).mock.calls.length).toBeLessThan(80);
  });

  it('judges a weapon a limit names apart from the others', () => {
    // At most two of `x` while eight models stand, one with fewer: its model has to leave.
    const unit = squad(
      ['a', 'b', 'x'].map((id) => option(id)),
      {
        sharedLimits: [
          {
            id: 'few-x',
            name: 'x',
            count: [{ kind: 'option', refs: [{ modelGroupId: 'troopers', optionId: 'x' }] }],
            max: 2,
            limitModifiers: [
              {
                field: 'max',
                op: 'set',
                value: 1,
                when: { count: { kind: 'models' }, op: 'lessThan', value: 8 },
              },
            ],
          },
        ],
        wargear: { troopers: { a: 8, b: 6, x: 2 } },
      }
    );
    const next = applyTypeCountChange(unit, getModelTypes(unit)[0].id, -1);
    expect(next.composition).toEqual({ troopers: 7 });
    expect(next.wargear?.troopers.x).toBe(1);
  });

  it('lists each state once where a starting pick goes besides the picks taken', () => {
    const unit = squad(
      ['a', 'b', 'c'].map((id) => option(id)),
      {
        wargear: { troopers: { a: 8, b: 3, c: 2 } },
      },
      'a'
    );
    const states = leavingOf(unit).map((leaving) => leaving.state().wargear!.troopers);
    const distinct = new Set(states.map((s) => JSON.stringify([s.a, s.b ?? 0, s.c ?? 0])));
    expect(distinct.size).toBe(states.length);
    // Every model left can hold one starting pick at most as a new one does.
    expect(states.every((s) => s.a <= 7)).toBe(true);
  });

  it('tries one of the alike picks when something has to come off', () => {
    // Thirty picks where eight models have room for twenty-four.
    const unit = squad(
      WEAPONS.map((id) => option(id)),
      { wargear: { troopers: stored(WEAPONS, 3) } }
    );

    const trimmed = trimExcess(unit, [], {
      composition: unit.composition!,
      wargear: unit.wargear,
    });

    // The last in data order first, as when every one of them is tried.
    expect(trimmed.taken).toBe(6);
    expect(trimmed.state.wargear?.troopers).toEqual(stored(WEAPONS.slice(0, 8), 3));
    expect(vi.mocked(findings.collectFindings).mock.calls.length).toBeLessThan(12);
  });

  /** A squad no single model can leave, and the header "-" on it. */
  const asking = () => {
    const unit = squad(
      ['a', 'b', 'x'].map((id) => option(id)),
      { ...badges, wargear: { troopers: { a: 8, b: 6, x: 2 } } }
    );
    const id = getModelTypes(unit)[0].id;
    return { unit, minus: (of: Unit) => applyTypeCountChange(of, id, -1) };
  };
  const calls = (): number => vi.mocked(findings.collectFindings).mock.calls.length;

  it('searches once for a click the handler computes twice', () => {
    const { unit, minus } = asking();
    const first = minus(unit);
    const asked = calls();

    expect(minus(unit)).toEqual(first);
    expect(calls()).toBe(asked);
  });

  it('never answers for picks or a datasheet that changed, even in place', () => {
    const { unit, minus } = asking();
    const changes: (() => void)[] = [
      () => (unit.wargear!.troopers.b = 5),
      () => (unit.unitWargear!.badge = 7),
      () => (unit.composition!.troopers = 6),
      () => (unit.pointTiers![3].points = 999),
      // `x` gets a limit of its own: its model is now the one that has to leave.
      () =>
        (unit.sharedLimits = [
          {
            id: 'few-x',
            name: 'x',
            count: [{ kind: 'option', refs: [{ modelGroupId: 'troopers', optionId: 'x' }] }],
            max: 2,
            limitModifiers: [
              {
                field: 'max',
                op: 'set',
                value: 1,
                when: { count: { kind: 'models' }, op: 'lessThan', value: 6 },
              },
            ],
          },
        ]),
    ];
    minus(unit);
    changes.forEach((change) => {
      change();
      const asked = calls();
      const answer = minus(unit);
      expect(calls()).toBeGreaterThan(asked);
      // What a unit never asked about before gives.
      expect(answer).toEqual(minus(structuredClone(unit)));
    });
    expect(minus(unit).wargear?.troopers.x).toBe(1);
  });

  it('keeps its answer out of the reach of the unit it gave it to', () => {
    const { unit, minus } = asking();
    const first = minus(unit);
    const copy = structuredClone(first);
    first.composition!.troopers = 0;
    first.wargear!.troopers.a = 99;

    expect(minus(unit)).toEqual(copy);
  });
});
