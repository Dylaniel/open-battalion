import { describe, expect, it } from 'vitest';

import type { ModelGroup, SharedLimit, WargearChoiceGroup } from '../../src/types/army';
import { attr, listOf, newDiagnostics } from './common';
import type { IndexedNode, SourceIndex, XmlNode } from './common';
import {
  applyGearPatches,
  applyGearRenames,
  applyHandLimits,
  applyNotOffered,
  applyOptionMax,
  GEAR_FIXES,
  gearFixKey,
  openLockedWhereClosed,
  unusedGearFixes,
} from './gearFixes';
import type { GearFix } from './gearFixes';
import { buildWargear } from './wargear';

/* Invented data in BSData's shape. */

const many = (wrapper: string, item: string, list: XmlNode[]): XmlNode => ({ [wrapper]: { [item]: list } });

const limit = (type: 'min' | 'max', value: number, id = 'c-' + type): XmlNode => ({
  '@_id': id,
  '@_type': type,
  '@_value': String(value),
  '@_field': 'selections',
  '@_scope': 'parent',
});

const gun = (id: string, name: string, constraints: XmlNode[] = []): XmlNode => ({
  '@_id': id,
  '@_name': name,
  '@_type': 'upgrade',
  ...many('constraints', 'constraint', constraints),
  ...many('profiles', 'profile', [{ '@_id': 'p-' + id, '@_name': name, '@_typeName': 'Ranged Weapons' }]),
});

const linkTo = (id: string, name: string, targetId: string, constraints: XmlNode[] = []): XmlNode => ({
  '@_id': id,
  '@_name': name,
  '@_type': 'selectionEntry',
  '@_targetId': targetId,
  ...many('constraints', 'constraint', constraints),
});

const indexOf = (nodes: XmlNode[]): SourceIndex => ({
  byId: new Map<string, IndexedNode>(nodes.map((node) => [String(node['@_id']), { node, file: 'x' }])),
  catalogues: new Map(),
  ptsTypeId: 'pts',
});

const fixOf = (rest: Partial<GearFix>): GearFix => ({ datasheetId: 'sheet', unit: 'Test unit', why: 'test', ...rest });

const constraintsOn = (node: XmlNode): [string | undefined, string | undefined][] =>
  listOf(node, 'constraints', 'constraint').map((c) => [attr(c, 'type'), attr(c, 'value')]);

describe('applyGearPatches', () => {
  const group: XmlNode = {
    '@_id': 'g',
    '@_name': 'Group',
    ...many('constraints', 'constraint', [limit('max', 1)]),
    ...many('modifiers', 'modifier', [{ '@_type': 'set', '@_field': 'c-max', '@_value': '0' }]),
    ...many('selectionEntries', 'selectionEntry', [{ '@_id': 'held' }]),
  };
  const shared: XmlNode = { '@_id': 'lib', '@_name': 'Library', ...many('constraints', 'constraint', [limit('max', 1)]) };
  const sheet: XmlNode = {
    '@_id': 'sheet',
    ...many('selectionEntryGroups', 'selectionEntryGroup', [group]),
    ...many('selectionEntries', 'selectionEntry', [{ '@_id': 'trade' }]),
    ...many('entryLinks', 'entryLink', [linkTo('to-lib', 'Library', 'lib')]),
  };
  const patchedGroup = (node: XmlNode): XmlNode => listOf(node, 'selectionEntryGroups', 'selectionEntryGroup')[0];

  it('changes a node of the datasheet in a copy, leaving the source untouched', () => {
    const used = new Set<string>();
    const fix = fixOf({
      patches: [
        { id: 'g', op: 'bounds', min: 2, max: 2 },
        { id: 'g', op: 'default', entryId: 'held' },
      ],
    });
    const out = applyGearPatches(indexOf([]), sheet, fix, used);
    expect(constraintsOn(patchedGroup(out.sheet))).toEqual([
      ['max', '2'],
      ['min', '2'],
    ]);
    expect(attr(patchedGroup(out.sheet), 'defaultSelectionEntryId')).toBe('held');
    expect(constraintsOn(group)).toEqual([['max', '1']]);
    expect(unusedGearFixes([fix], used)).toEqual([]);
  });

  it('drops the named children of a node, and fails on one it does not hold', () => {
    const fix = fixOf({ patches: [{ id: 'g', op: 'append', entries: [{ '@_id': 'e' }] }, { id: 'g', op: 'drop', childIds: ['e'] }] });
    const node = patchedGroup(applyGearPatches(indexOf([]), sheet, fix, new Set()).sheet);
    expect(listOf(node, 'selectionEntries', 'selectionEntry').map((e) => attr(e, 'id'))).not.toContain('e');
    const stale = fixOf({ patches: [{ id: 'g', op: 'drop', childIds: ['nothing'] }] });
    expect(() => applyGearPatches(indexOf([]), sheet, stale, new Set())).toThrow(/holds no entry nothing/);
  });

  it('drops the modifiers, appends links and groups, and closes a node while an entry is taken', () => {
    const fix = fixOf({
      patches: [
        { id: 'g', op: 'dropModifiers' },
        { id: 'g', op: 'append', links: [linkTo('l', 'Test gun', 't')], entries: [{ '@_id': 'e' }], groups: [{ '@_id': 'n' }] },
        { id: 'g', op: 'closedWhile', childId: 'trade', scope: 'sheet' },
      ],
    });
    const node = patchedGroup(applyGearPatches(indexOf([{ '@_id': 't' }]), sheet, fix, new Set()).sheet);
    const modifiers = listOf(node, 'modifiers', 'modifier');
    expect(modifiers).toHaveLength(1);
    expect(attr(modifiers[0], 'field')).toBe('c-max');
    expect(listOf(node, 'selectionEntries', 'selectionEntry').map((e) => attr(e, 'id'))).toContain('e');
    expect(listOf(modifiers[0], 'conditions', 'condition').map((c) => attr(c, 'childId'))).toEqual(['trade']);
    expect(listOf(node, 'entryLinks', 'entryLink')).toHaveLength(1);
    expect(listOf(node, 'selectionEntryGroups', 'selectionEntryGroup')).toHaveLength(1);
  });

  it('changes a shared node for this datasheet only', () => {
    const index = indexOf([shared]);
    const out = applyGearPatches(index, sheet, fixOf({ patches: [{ id: 'lib', op: 'bounds', max: 2 }] }), new Set());
    expect(constraintsOn(out.index.byId.get('lib')!.node)).toEqual([['max', '2']]);
    expect(constraintsOn(index.byId.get('lib')!.node)).toEqual([['max', '1']]);
  });

  it('reports a patch, an id and a datasheet the run never found', () => {
    const fix = fixOf({ patches: [{ id: 'gone', op: 'dropModifiers' }], locked: ['stale'] });
    const used = new Set<string>();
    applyGearPatches(indexOf([]), sheet, fix, used);
    expect(unusedGearFixes([fix], used)).toEqual(['Test unit: patch 0 on gone', 'Test unit: locked stale']);
    expect(unusedGearFixes([fix], new Set())).toEqual(['Test unit: datasheet sheet']);
  });

  const apply = (patch: NonNullable<GearFix['patches']>[number], index = indexOf([shared])) =>
    applyGearPatches(index, sheet, fixOf({ patches: [patch] }), new Set());

  it('fails on a default the node does not hold itself', () => {
    expect(() => apply({ id: 'g', op: 'default', entryId: 'trade' })).toThrow('Test unit: g holds no entry trade');
  });

  it('fails on a closing entry, or a scope, the datasheet does not reach', () => {
    expect(() => apply({ id: 'g', op: 'closedWhile', childId: 'nothing', scope: 'sheet' })).toThrow(
      'Test unit: g closes on an entry its scope does not reach: nothing'
    );
    expect(() => apply({ id: 'g', op: 'closedWhile', childId: 'trade', scope: 'g' })).toThrow(/does not reach: trade/);
    expect(() => apply({ id: 'g', op: 'closedWhile', childId: 'trade', scope: 'nowhere' })).toThrow(
      'Test unit: g has a scope the datasheet does not hold: nowhere'
    );
  });

  it('reports a patch on a node no link of the datasheet leads to, and leaves the node alone', () => {
    const nested: XmlNode = { '@_id': 'nested', ...many('constraints', 'constraint', [limit('max', 1)]) };
    const holder: XmlNode = { ...shared, ...many('selectionEntries', 'selectionEntry', [nested]) };
    // `other` is in the index only; `nested` is inside a linked node, which readers take as written.
    for (const id of ['other', 'nested']) {
      const index = indexOf([holder, nested, { ...nested, '@_id': 'other' }]);
      const fix = fixOf({ patches: [{ id, op: 'bounds', max: 2 }] });
      const used = new Set<string>();
      const out = applyGearPatches(index, sheet, fix, used);
      expect(constraintsOn(out.index.byId.get(id)!.node)).toEqual([['max', '1']]);
      expect(unusedGearFixes([fix], used)).toEqual(['Test unit: patch 0 on ' + id]);
    }
  });

  it('fails on an appended link to nothing, or an appended default its group lacks', () => {
    expect(() => apply({ id: 'g', op: 'append', links: [linkTo('l', 'Test gun', 'lost')] })).toThrow(
      'Test unit: g links to missing lost'
    );
    const inner = many('entryLinks', 'entryLink', [linkTo('l', 'Test gun', 'lost')]);
    expect(() => apply({ id: 'g', op: 'append', entries: [{ '@_id': 'e', ...inner }] })).toThrow(/missing lost/);
    expect(() => apply({ id: 'g', op: 'append', groups: [{ '@_id': 'n', '@_defaultSelectionEntryId': 'lost' }] })).toThrow(
      'Test unit: g holds no entry lost'
    );
  });

  it('fails loudly when appending a target id or child id the node already holds', () => {
    expect(() => apply({ id: 'sheet', op: 'append', links: [linkTo('new-link', 'Library', 'lib')] })).toThrow(
      'Test unit: sheet already holds link to lib'
    );
    expect(() => apply({ id: 'sheet', op: 'append', links: [linkTo('to-lib', 'Other', 't')] }, indexOf([shared, { '@_id': 't' }]))).toThrow(
      'Test unit: sheet already holds link to-lib'
    );
    expect(() => apply({ id: 'g', op: 'append', entries: [{ '@_id': 'held' }] })).toThrow(
      'Test unit: g already holds entry held'
    );
    expect(() => apply({ id: 'sheet', op: 'append', groups: [{ '@_id': 'g' }] })).toThrow(
      'Test unit: sheet already holds group g'
    );
  });
});

describe('gear fixes read by buildWargear', () => {
  const shared = [gun('pistol', 'Test pistol'), gun('claw', 'Test claws', [limit('max', 1)]), gun('bolter', 'Test bolter', [limit('max', 1)])];
  const model: XmlNode = {
    '@_id': 'm',
    '@_name': 'Model',
    '@_type': 'model',
    ...many('entryLinks', 'entryLink', [
      linkTo('lp', 'Test pistol', 'pistol', [limit('min', 1), limit('max', 1)]),
      linkTo('lc', 'Test claws', 'claw', [limit('max', 1)]),
      linkTo('lb', 'Test bolter', 'bolter', [limit('max', 1)]),
    ]),
  };
  const run = (fix: GearFix, directOptions: string[] = []) => {
    const diagnostics = newDiagnostics();
    const result = buildWargear(
      indexOf(shared),
      model,
      diagnostics,
      'Test unit',
      'sheet',
      [],
      [],
      directOptions,
      undefined,
      [],
      [],
      [],
      [fix]
    );
    return { result, used: diagnostics.gearFixes };
  };

  it('adds carried items to the named model, counting repeated names', () => {
    const fix = fixOf({ carried: [{ modelId: 'm', items: ['Test hull', 'Test gun', 'Test gun'] }] });
    const { result, used } = run(fix);
    expect(result.equipped).toContain('test-hull');
    expect(result.equipped).toContain('test-gun');
    expect(result.counts['test-gun']).toBe(2);
    expect(used).toContain(gearFixKey(fix, 'carried', 'm'));
  });

  it('locks a choice of one: a minimum of 1, taken and carried', () => {
    const { result, used } = run(fixOf({ locked: ['lc'] }), ['lc']);
    expect(result.groups[0]).toMatchObject({ min: 1, max: 1, defaultOptionIds: ['test-claws'], replaces: ['test-claws'] });
    expect(result.equipped).toContain('test-claws');
    expect(result.locked).toEqual([result.groups[0].id]);
    expect(used).toContain('sheet/locked/lc');
  });

  it('reports a locked item the model has but does not offer', () => {
    // The pistol is required, so no option is made of it.
    const fix = fixOf({ locked: ['lp'] });
    const { used } = run(fix);
    expect(unusedGearFixes([fix], new Set(Array.from(used).concat('sheet')))).toEqual(['Test unit: locked lp']);
  });

  it('leaves another datasheet alone', () => {
    const { result } = run(fixOf({ datasheetId: 'other', carried: [{ modelId: 'm', items: ['Test hull'] }] }));
    expect(result.equipped).toEqual(['test-pistol']);
  });
});

describe('what a fix does to built groups', () => {
  it('takes the minimum off a locked group wherever its cap is 0', () => {
    const when = { count: { kind: 'option' as const, refs: [] }, op: 'atLeast' as const, value: 1 };
    const group: WargearChoiceGroup = {
      id: 'g',
      name: 'G',
      min: 1,
      max: 1,
      defaultOptionIds: [],
      limitModifiers: [{ field: 'max', op: 'set', value: 0, when }],
    };
    openLockedWhereClosed(group);
    expect(group.limitModifiers).toEqual([
      { field: 'max', op: 'set', value: 0, when },
      { field: 'min', op: 'set', value: 0, when },
    ]);
  });

  it('renames an option and keeps its id', () => {
    const fix = fixOf({ renames: [{ modelGroupId: 'm', optionId: 'w-a', name: 'A & B' }] });
    const groups = {
      m: { availableOptions: [{ id: 'w-a', name: 'A', description: 'W: A', exclusiveWith: [] }] },
    } as unknown as Record<string, ModelGroup>;
    const used = new Set<string>(['sheet']);
    applyGearRenames(groups, fix, used);
    expect(groups.m.availableOptions[0]).toMatchObject({ id: 'w-a', name: 'A & B', description: 'W: A & B' });
    expect(unusedGearFixes([fix], used)).toEqual([]);
  });

  it('reports a rename whose model group lacks the option, though another group has it', () => {
    const renames = ['m', 'gone'].map((modelGroupId) => ({ modelGroupId, optionId: 'w-a', name: 'B' }));
    const groups = {
      m: { availableOptions: [{ id: 'w-a', name: 'A', description: 'W: A', exclusiveWith: [] }] },
    } as unknown as Record<string, ModelGroup>;
    const used = new Set<string>(['sheet']);
    applyGearRenames(groups, fixOf({ renames }), used);
    expect(unusedGearFixes([fixOf({ renames })], used)).toEqual(['Test unit: rename gone/w-a']);
  });

  it('renames the carried item of a renamed default with it, so the two stay one item', () => {
    const fix = fixOf({ renames: [{ modelGroupId: 'm', optionId: 'w-a', name: 'A & B' }] });
    const groups = {
      m: {
        availableOptions: [{ id: 'w-a', name: 'A', description: 'W: A', exclusiveWith: [] }],
        wargearGroups: [{ id: 'w', defaultOptionIds: ['w-a'], replaces: ['a'] }],
        wargearNames: { a: 'A', other: 'Other' },
      },
    } as unknown as Record<string, ModelGroup>;
    applyGearRenames(groups, fix, new Set());
    expect(groups.m.wargearNames).toEqual({ a: 'A & B', other: 'Other' });
  });

  it('renames carried items by id without changing the id, scoped or across all groups', () => {
    const fix = fixOf({
      itemRenames: [
        { modelGroupId: 'a', id: 'old-item', name: 'New Label' },
        { id: 'shared-item', name: 'Renamed Shared' },
      ],
    });
    const groups = {
      a: { equippedWargear: ['old-item', 'shared-item'], wargearNames: { 'old-item': 'Old', 'shared-item': 'Shared' } },
      b: { equippedWargear: ['old-item', 'shared-item'], wargearNames: { 'old-item': 'Old', 'shared-item': 'Shared' } },
    } as unknown as Record<string, ModelGroup>;
    const used = new Set<string>(['sheet']);
    applyGearRenames(groups, fix, used);
    expect(groups.a.equippedWargear).toEqual(['old-item', 'shared-item']);
    expect(groups.a.wargearNames).toEqual({ 'old-item': 'New Label', 'shared-item': 'Renamed Shared' });
    expect(groups.b.wargearNames).toEqual({ 'old-item': 'Old', 'shared-item': 'Renamed Shared' });
    expect(unusedGearFixes([fix], used)).toEqual([]);
  });

  it('reports an unused itemRename in unusedGearFixes', () => {
    const fix = fixOf({ itemRenames: [{ modelGroupId: 'a', id: 'missing-item', name: 'New' }] });
    const groups = {
      a: { equippedWargear: ['other'], wargearNames: { other: 'Other' } },
    } as unknown as Record<string, ModelGroup>;
    const used = new Set<string>(['sheet']);
    applyGearRenames(groups, fix, used);
    expect(unusedGearFixes([fix], used)).toEqual(['Test unit: itemRename a/missing-item']);
  });
});

describe('what print does not give (notOffered)', () => {
  const unitOf = (extra: object = {}) =>
    ({
      modelGroups: {
        a: { availableOptions: [{ id: 'x', max: 1 }, { id: 'y' }] },
        b: { availableOptions: [{ id: 'x', ...extra }] },
      },
      weapons: [{ id: 'pod' }, { id: 'gun' }],
    }) as unknown as Parameters<typeof applyNotOffered>[0];
  const fix = fixOf({ notOffered: { options: ['x'], weapons: ['pod'] } });

  it('caps the option at 0 on every model group, keeping its id, and drops the weapon', () => {
    const unit = unitOf();
    const used = new Set<string>(['sheet']);
    applyNotOffered(unit, fix, used);
    expect(Object.values(unit.modelGroups ?? {}).map((g) => g.availableOptions)).toEqual([
      [{ id: 'x', max: 0 }, { id: 'y' }],
      [{ id: 'x', max: 0 }],
    ]);
    expect(unit.weapons.map((w) => w.id)).toEqual(['gun']);
    expect(unusedGearFixes([fix], used)).toEqual([]);
  });

  it('reports an option or weapon the datasheet does not have, so the parse fails', () => {
    const stale = fixOf({ notOffered: { options: ['gone'], weapons: ['lost'] } });
    const used = new Set<string>(['sheet']);
    applyNotOffered(unitOf(), stale, used);
    expect(unusedGearFixes([stale], used)).toEqual(['Test unit: notOffered gone', 'Test unit: weapon lost']);
  });

  it('refuses an option whose cap a rule changes: it would not stay at 0', () => {
    const limitModifiers = [{ field: 'max', op: 'set', value: 1 }];
    expect(() => applyNotOffered(unitOf({ limitModifiers }), fix, new Set())).toThrow(/a cap a rule changes/);
  });

  it('scopes notOffered to one modelGroupId when specified, leaving the other group alone', () => {
    const unit = unitOf();
    const scoped = fixOf({ notOffered: { options: [{ modelGroupId: 'a', optionId: 'x' }] } });
    const used = new Set<string>(['sheet']);
    applyNotOffered(unit, scoped, used);
    expect(unit.modelGroups?.a.availableOptions[0].max).toBe(0);
    expect(unit.modelGroups?.b.availableOptions[0].max).toBeUndefined();
    expect(unusedGearFixes([scoped], used)).toEqual([]);
  });

  it('reports a scoped notOffered option missing from the named group', () => {
    const stale = fixOf({ notOffered: { options: [{ modelGroupId: 'b', optionId: 'y' }] } });
    const used = new Set<string>(['sheet']);
    applyNotOffered(unitOf(), stale, used);
    expect(unusedGearFixes([stale], used)).toEqual(['Test unit: notOffered b/y']);
  });
});

describe('hand option maxima (optionMax)', () => {
  const unitOf = (extra: object = {}, bExtra: object = {}) =>
    ({
      modelGroups: {
        a: { availableOptions: [{ id: 'x', max: 2, ...extra }, { id: 'y' }] },
        b: { availableOptions: [{ id: 'x', ...bExtra }] },
      },
    }) as unknown as Parameters<typeof applyOptionMax>[0];

  it('lowers the option max across all matching groups or a single scoped group', () => {
    const unit = unitOf();
    const allFix = fixOf({ optionMax: [{ optionId: 'x', max: 1 }] });
    const used = new Set<string>(['sheet']);
    applyOptionMax(unit, allFix, used);
    expect(unit.modelGroups?.a.availableOptions[0].max).toBe(1);
    expect(unit.modelGroups?.b.availableOptions[0].max).toBe(1);
    expect(unusedGearFixes([allFix], used)).toEqual([]);

    const unit2 = unitOf();
    const scopedFix = fixOf({ optionMax: [{ modelGroupId: 'a', optionId: 'x', max: 1 }] });
    const used2 = new Set<string>(['sheet']);
    applyOptionMax(unit2, scopedFix, used2);
    expect(unit2.modelGroups?.a.availableOptions[0].max).toBe(1);
    expect(unit2.modelGroups?.b.availableOptions[0].max).toBeUndefined();
    expect(unusedGearFixes([scopedFix], used2)).toEqual([]);
  });

  it('throws when the option is missing, already at or below max, or has a max modifier', () => {
    expect(() => applyOptionMax(unitOf(), fixOf({ optionMax: [{ optionId: 'gone', max: 1 }] }), new Set())).toThrow(
      /matches no option/
    );
    expect(() => applyOptionMax(unitOf(), fixOf({ optionMax: [{ modelGroupId: 'b', optionId: 'y', max: 1 }] }), new Set())).toThrow(
      /matches no option/
    );
    expect(() => applyOptionMax(unitOf({}, { max: 1 }), fixOf({ optionMax: [{ optionId: 'x', max: 1 }] }), new Set())).toThrow(
      /already has max 1/
    );
    expect(() =>
      applyOptionMax(unitOf({ limitModifiers: [{ field: 'max', op: 'set', value: 1 }] }), fixOf({ optionMax: [{ optionId: 'x', max: 1 }] }), new Set())
    ).toThrow(/has a max modifier/);
  });

  it('reports an unused optionMax row in unusedGearFixes', () => {
    const fix = fixOf({ optionMax: [{ modelGroupId: 'a', optionId: 'x', max: 1 }] });
    expect(unusedGearFixes([fix], new Set(['sheet']))).toEqual(['Test unit: optionMax a/x']);
  });
});

describe('hand shared limits (applyHandLimits)', () => {
  const unitOf = (sharedLimits?: SharedLimit[]) =>
    ({
      modelGroups: {
        a: { availableOptions: [{ id: 'opt-1' }, { id: 'opt-2' }], wargearGroups: [{ id: 'grp-1' }] },
        b: { availableOptions: [{ id: 'opt-3' }], wargearGroups: [] },
      },
      ...(sharedLimits === undefined ? {} : { sharedLimits }),
    }) as unknown as Parameters<typeof applyHandLimits>[0];

  const baseLimit: SharedLimit = {
    id: 'pair',
    name: 'Test pair',
    count: [{ kind: 'option', refs: [{ modelGroupId: 'a', optionId: 'opt-1' }, { modelGroupId: 'a', optionId: 'opt-2' }] }],
    max: 1,
  };

  it('appends a new shared limit and marks it used', () => {
    const unit = unitOf();
    const fix = fixOf({ sharedLimits: [baseLimit] });
    const used = new Set<string>(['sheet']);
    applyHandLimits(unit, fix, used);
    expect(unit.sharedLimits).toEqual([baseLimit]);
    expect(unusedGearFixes([fix], used)).toEqual([]);
  });

  it('replaces an existing parsed limit when replaces: true', () => {
    const unit = unitOf([{ ...baseLimit, max: 2 }]);
    const fix = fixOf({ sharedLimits: [{ ...baseLimit, replaces: true, max: 1 }] });
    const used = new Set<string>(['sheet']);
    applyHandLimits(unit, fix, used);
    expect(unit.sharedLimits).toEqual([baseLimit]);
    expect(unusedGearFixes([fix], used)).toEqual([]);
  });

  it('throws on duplicate id, duplicate counted places, missing replaces target, or missing target refs', () => {
    expect(() => applyHandLimits(unitOf([baseLimit]), fixOf({ sharedLimits: [baseLimit] }), new Set())).toThrow(
      /conflicts with parsed limit pair/
    );
    expect(() =>
      applyHandLimits(
        unitOf([{ ...baseLimit, id: 'other', count: [{ kind: 'option', refs: [{ modelGroupId: 'a', optionId: 'opt-2' }, { modelGroupId: 'a', optionId: 'opt-1' }] }] }]),
        fixOf({ sharedLimits: [baseLimit] }),
        new Set()
      )
    ).toThrow(/conflicts with parsed limit other/);
    expect(() =>
      applyHandLimits(unitOf(), fixOf({ sharedLimits: [{ ...baseLimit, replaces: true }] }), new Set())
    ).toThrow(/replaces no parsed limit/);
    expect(() =>
      applyHandLimits(
        unitOf(),
        fixOf({ sharedLimits: [{ id: 'bad', name: 'Bad', count: [{ kind: 'models', modelGroupIds: ['missing'] }], max: 1 }] }),
        new Set()
      )
    ).toThrow(/missing model group missing/);
    expect(() =>
      applyHandLimits(
        unitOf(),
        fixOf({ sharedLimits: [{ id: 'bad', name: 'Bad', count: [{ kind: 'option', refs: [{ modelGroupId: 'a', optionId: 'nope' }] }], max: 1 }] }),
        new Set()
      )
    ).toThrow(/missing option a\/nope/);
    expect(() =>
      applyHandLimits(
        unitOf(),
        fixOf({ sharedLimits: [{ id: 'bad', name: 'Bad', count: [{ kind: 'group', refs: [{ modelGroupId: 'a', groupId: 'nope' }] }], max: 1 }] }),
        new Set()
      )
    ).toThrow(/missing group a\/nope/);
  });

  it('reports an unused sharedLimit row in unusedGearFixes', () => {
    const fix = fixOf({ sharedLimits: [baseLimit] });
    expect(unusedGearFixes([fix], new Set(['sheet']))).toEqual(['Test unit: sharedLimit pair']);
  });
});

describe('the table', () => {
  it('has one entry per datasheet, each saying why', () => {
    const ids = GEAR_FIXES.map((fix) => fix.datasheetId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(GEAR_FIXES.filter((fix) => fix.why === '' || fix.unit === '')).toEqual([]);
  });
});

describe("the Command Squad's claws veteran", () => {
  const fix = GEAR_FIXES.find((entry) => entry.unit === 'Command Squad [Legends]') as GearFix;
  const shared = [
    ...['pistol', 'flamer', 'rifle', 'fist'].map((id) => gun(id, 'Test ' + id)),
    gun('8bd8-a0de-a0b9-a72e', 'Twin lightning claws'),
  ];
  // The two weapon groups BSData closes while the claws are taken.
  const slot = (id: string, start: string, other: string): XmlNode => ({
    '@_id': id,
    '@_name': id,
    '@_defaultSelectionEntryId': start,
    ...many('constraints', 'constraint', [limit('min', 1), limit('max', 1)]),
    ...many('modifiers', 'modifier', [{ '@_type': 'set', '@_field': 'c-max', '@_value': '0' }]),
    ...many('entryLinks', 'entryLink', [linkTo(id + '-link', 'Test ' + start, start), linkTo(id + '-other', 'Test ' + other, other)]),
  });
  const veteran: XmlNode = {
    '@_id': '7fda-f23f-c551-4bfd',
    '@_name': 'Company Veterans',
    '@_type': 'model',
    ...many('constraints', 'constraint', [limit('min', 2), limit('max', 2)]),
    ...many('selectionEntryGroups', 'selectionEntryGroup', [
      slot('2ec4-e203-332b-f30a', 'pistol', 'flamer'),
      slot('4c04-51ad-3658-7582', 'rifle', 'fist'),
    ]),
    ...many('entryLinks', 'entryLink', [linkTo('7285-2871-2264-e8f1', 'Twin lightning claws', '8bd8-a0de-a0b9-a72e')]),
  };
  const champion: XmlNode = {
    '@_id': '2c78-106f-a2c9-23c9',
    '@_name': 'Company Champion',
    '@_type': 'model',
    ...many('constraints', 'constraint', [limit('min', 1), limit('max', 1)]),
  };
  const sheet: XmlNode = {
    '@_id': fix.datasheetId,
    ...many('selectionEntryGroups', 'selectionEntryGroup', [
      { '@_id': '3b0b-ae33-ba2e-a2e8', ...many('selectionEntries', 'selectionEntry', [veteran, champion]) },
    ]),
  };
  const index = indexOf(shared.concat({ '@_id': '829e-39a5-30b7-e772', '@_name': 'Command Squad' }));

  it('is a second loadout of the two veterans, with claws and a close combat weapon and no choice', () => {
    const used = new Set<string>();
    const [wrapper] = listOf(applyGearPatches(index, sheet, fix, used).sheet, 'selectionEntryGroups', 'selectionEntryGroup');
    expect(constraintsOn(wrapper)).toEqual([['min', '5'], ['max', '5']]);
    const [ordinary, champ, clawed] = listOf(wrapper, 'selectionEntries', 'selectionEntry');
    expect(constraintsOn(ordinary)).toEqual([['min', '0'], ['max', '2']]);
    expect(constraintsOn(clawed)).toEqual([['max', '2']]);

    const diagnostics = newDiagnostics();
    const build = (node: XmlNode) =>
      buildWargear(index, node, diagnostics, 'Test unit', fix.datasheetId, [], [], [], undefined, [], [], [], [fix]);
    expect(build(clawed)).toMatchObject({ equipped: ['twin-lightning-claws', 'close-combat-weapon'], options: [], groups: [] });
    expect(build(champ)).toMatchObject({ equipped: ['astartes-shield'], options: [], groups: [] });
    const plain = build(ordinary);
    expect(plain.equipped).toEqual(['test-pistol', 'test-rifle', 'close-combat-weapon']);
    expect(plain.options.map((o) => o.name)).toEqual(['Test pistol', 'Test flamer', 'Test rifle', 'Test fist']);
    expect(plain.groups.map((g) => [g.replaces, g.limitModifiers])).toEqual([
      [['test-pistol'], undefined],
      [['test-rifle'], undefined],
    ]);
    expect(unusedGearFixes([fix], new Set(Array.from(used).concat(Array.from(diagnostics.gearFixes))))).toEqual([]);
  });
});

describe("the Death Korps Grenadiers' number (task 21.97)", () => {
  const fix = GEAR_FIXES.find((f) => f.datasheetId === '8a25-2a0c-87d2-3ea6')!;

  it('is nine, or seven beside the Heavy Weapons Team, in place of the parsed pool', () => {
    const [shared] = fix.sharedLimits!;
    expect(shared).toMatchObject({ id: 'unit-composition', replaces: true, min: 9, max: 9 });
    expect(shared.count).toEqual([
      { kind: 'models', modelGroupIds: expect.arrayContaining(['grenadier', 'grenadier-w-flamer']) },
    ]);
    const when = { count: { kind: 'models', modelGroupIds: ['heavy-weapons-team'] }, op: 'atLeast', value: 1 };
    expect(shared.limitModifiers).toEqual([
      { field: 'min', op: 'set', value: 7, when },
      { field: 'max', op: 'set', value: 7, when },
    ]);
  });
});

describe('Custodian Guard shieldless vexilla and fixed shields/fields (task 27.10)', () => {
  it('adds the shieldless vexilla with W3/OC3 and caps both vexilla groups at 1', () => {
    const fix = GEAR_FIXES.find((f) => f.datasheetId === '91b3-2e1c-e642-d213')!;
    expect(fix.patches).toHaveLength(1);
    expect(fix.patches?.[0]).toMatchObject({ id: 'a293-9470-77c1-c8da', op: 'append' });
    expect(fix.sharedLimits).toEqual([
      {
        id: 'vexilla',
        name: 'Custodian Guard (Vexilla, Praesidium Shield & Misericordia) and 1 more',
        count: [
          {
            kind: 'models',
            modelGroupIds: [
              'custodian-guard-vexilla-praesidium-shield-misericordia',
              'custodian-guard-vexilla-misericordia',
            ],
          },
        ],
        max: 1,
      },
    ]);
  });

  it('carries all five fixed shields/fields via gearFixes', () => {
    const expected: [string, string, string][] = [
      ['24d5-9987-4d2-b42b', 'ee2d-f163-bc31-a90f', 'Endurant shield'],
      ['b793-b77e-9e49-d397', 'd8dd-5401-5ac7-5922', 'Refractor Field'],
      ['b793-b77e-9e49-d397', '4b4d-ba83-4eba-ba61', 'Storm Shield'],
      ['5452-c4a7-59fb-f05c', 'efed-ef67-bd12-2330', 'Serpent Shield'],
      ['78ae-14b4-56d0-cc9d', '2c78-106f-a2c9-23c9', 'Astartes Shield'],
    ];
    for (const [datasheetId, modelId, item] of expected) {
      const fix = GEAR_FIXES.find((f) => f.datasheetId === datasheetId);
      expect(fix?.carried).toContainEqual({ modelId, items: [item] });
    }
  });

  it('rejects intra-array duplicates in patch.op === append', () => {
    const group: XmlNode = { '@_id': 'g', '@_name': 'Group' };
    const sheet: XmlNode = { '@_id': 'sheet', ...many('selectionEntryGroups', 'selectionEntryGroup', [group]) };

    expect(() =>
      applyGearPatches(
        indexOf([{ '@_id': 't1' }]),
        sheet,
        fixOf({ patches: [{ id: 'g', op: 'append', links: [linkTo('l1', 'Gun', 't1'), linkTo('l2', 'Gun', 't1')] }] }),
        new Set()
      )
    ).toThrow(/already holds link to t1/);

    expect(() =>
      applyGearPatches(
        indexOf([{ '@_id': 't1' }, { '@_id': 't2' }]),
        sheet,
        fixOf({ patches: [{ id: 'g', op: 'append', links: [linkTo('l1', 'A', 't1'), linkTo('l1', 'B', 't2')] }] }),
        new Set()
      )
    ).toThrow(/already holds link l1/);

    expect(() =>
      applyGearPatches(
        indexOf([]),
        sheet,
        fixOf({ patches: [{ id: 'g', op: 'append', entries: [{ '@_id': 'e1' }, { '@_id': 'e1' }] }] }),
        new Set()
      )
    ).toThrow(/already holds entry e1/);

    expect(() =>
      applyGearPatches(
        indexOf([]),
        sheet,
        fixOf({ patches: [{ id: 'g', op: 'append', groups: [{ '@_id': 'sub' }, { '@_id': 'sub' }] }] }),
        new Set()
      )
    ).toThrow(/already holds group sub/);

    expect(() =>
      applyGearPatches(
        indexOf([]),
        sheet,
        fixOf({ patches: [{ id: 'g', op: 'append', links: [{ '@_name': 'x' }, { '@_name': 'x' }] }] }),
        new Set()
      )
    ).toThrow(/already holds duplicate link/);

    expect(() =>
      applyGearPatches(
        indexOf([]),
        sheet,
        fixOf({
          patches: [
            {
              id: 'g',
              op: 'append',
              links: [
                { '@_name': 'x', '@_type': 'entry' },
                { '@_type': 'entry', '@_name': 'x' },
              ],
            },
          ],
        }),
        new Set()
      )
    ).toThrow(/already holds duplicate link/);

    const existingKeyless: XmlNode = {
      '@_id': 'g',
      '@_name': 'Group',
      entryLinks: { entryLink: [{ '@_name': 'x' }] },
    };
    expect(() =>
      applyGearPatches(
        indexOf([]),
        { '@_id': 'sheet', ...many('selectionEntryGroups', 'selectionEntryGroup', [existingKeyless]) },
        fixOf({ patches: [{ id: 'g', op: 'append', links: [{ '@_name': 'x' }] }] }),
        new Set()
      )
    ).toThrow(/already holds duplicate link/);
  });

  it('renames model group headings without changing group ids and reports unused groupRenames', () => {
    const groups: Record<string, ModelGroup> = {
      'old-id': {
        id: 'old-id',
        name: 'Old heading',
        category: 'follower',
        stats: { movement: 6, toughness: 4, save: '3+', wounds: 1, leadership: '6+', objectiveControl: 1 },
        minQuantity: 0,
        maxQuantity: 1,
        availableOptions: [],
        equippedWargear: [],
      },
    };
    const fix = fixOf({
      groupRenames: [
        { modelGroupId: 'old-id', name: 'New heading' },
        { modelGroupId: 'missing-id', name: 'Unused' },
      ],
    });
    const used = new Set([fix.datasheetId]);
    applyGearRenames(groups, fix, used);
    expect(groups['old-id'].id).toBe('old-id');
    expect(groups['old-id'].name).toBe('New heading');
    expect(unusedGearFixes([fix], used)).toEqual(['Test unit: groupRename missing-id']);
  });
});
