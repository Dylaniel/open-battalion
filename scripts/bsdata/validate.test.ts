import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Unit } from '../../src/types/army';
import { itemKeyOf } from '../../src/utils/itemPrice';
import { slug } from './common';
import { loadSchemaCheck } from './schema';
import { fixtureUnit } from './schemaFixture';
import { isValidStats, itemKey, MAX_CHECKED_MIXES, parseUnitsJson, validateUnit } from './validate';

const errorsOf = (unit: Unit): string[] => {
  const errors: string[] = [];
  validateUnit(unit, errors, loadSchemaCheck());
  return errors;
};
const WHERE = 'Test Faction / Test Squad: ';

describe('validateUnit', () => {
  it('passes the valid fixture', () => {
    expect(errorsOf(fixtureUnit())).toEqual([]);
  });

  it('reports schema errors with faction, unit and path', () => {
    const unit = fixtureUnit();
    Object.assign(unit.modelGroups!.trooper, { category: 'boss' });
    expect(errorsOf(unit)).toEqual([
      WHERE + 'schema /modelGroups/trooper/category should be equal to one of the allowed values',
    ]);
  });

  it('keeps the checks a schema cannot express', () => {
    const unit = fixtureUnit();
    const group = unit.modelGroups!.trooper;
    group.minQuantity = 11;
    group.id = 'other';
    unit.pointTiers = [{ composition: { nobody: 1 }, points: 0 }];
    expect(errorsOf(unit)).toEqual([
      WHERE + 'modelGroup key/id mismatch on trooper',
      WHERE + 'modelGroup other min > max',
      WHERE + 'pointTier 0 has non-positive/NaN points',
      WHERE + 'pointTier references unknown group nobody',
      WHERE + 'pointTier 0 breaks the limits of other: 0 models, 11-10 allowed',
    ]);
  });

  it.each([NaN, Infinity, -Infinity])('reports a choice group max of %s', (max) => {
    const unit = fixtureUnit();
    unit.modelGroups!.trooper.wargearGroups![0].max = max;
    expect(errorsOf(unit)).toEqual([
      WHERE + `group gun max is ${max}, not null or a finite number`,
    ]);
  });

  it('accepts a choice group with no cap', () => {
    const unit = fixtureUnit();
    unit.modelGroups!.trooper.wargearGroups![0].max = null;
    expect(errorsOf(unit)).toEqual([]);
  });

  it('reports the schema error when a unit is too broken for the other checks', () => {
    const unit = fixtureUnit();
    Object.assign(unit.pointTiers![0], { composition: null });
    const errors = errorsOf(unit);
    expect(errors[0]).toBe(WHERE + 'schema /pointTiers/0/composition should be object');
    expect(errors[1]).toContain(WHERE + 'checks stopped: ');
  });

  it('reports a pick or weapon step that names something the datasheet lacks', () => {
    const unit = fixtureUnit();
    const group = unit.modelGroups!.trooper;
    group.availableOptions[0].effect = { weaponIds: ['no-gun'], removeAbilities: ['No rule'] };
    group.weaponStep = { groupIds: ['gun', 'no-group'], free: 1, points: 5 };
    expect(errorsOf(unit)).toEqual([
      WHERE + 'option gun-big-gun names unknown weapon no-gun',
      WHERE + 'option gun-big-gun removes unknown ability No rule',
      WHERE + 'modelGroup trooper weaponStep names unknown group no-group',
    ]);
  });

  it("refuses taking away an ability that isn't the datasheet's own", () => {
    const unit = fixtureUnit();
    unit.abilities = [];
    expect(errorsOf(unit)).toEqual([
      WHERE + 'option gun-big-gun removes unknown ability Test rule',
    ]);
    unit.modelGroups!.trooper.availableOptions[0].effect = {
      abilities: [{ name: 'Added rule', description: 'Invented.' }],
      removeAbilities: ['Added rule'],
    };
    expect(errorsOf(unit)).toEqual([
      WHERE + 'option gun-big-gun removes unknown ability Added rule',
    ]);
  });

  it("keys an item as the app's price lookup does", () => {
    for (const name of ['Big gun', '  Twin-linked  Gun (x2) ', "Smith's maul", 'Ünit 9', '']) {
      expect(itemKey(name)).toBe(itemKeyOf(name));
    }
  });

  it('reports a price under anything but an item key', () => {
    const unit = fixtureUnit();
    unit.wargearPoints = { 'Big gun': 5, 'test gun': 5 };
    expect(errorsOf(unit)).toEqual([
      WHERE + 'wargearPoints key Big gun is no item key of the unit',
    ]);
  });

  it('guards null, undefined, and non-object units instead of throwing TypeError', () => {
    const schemaCheck = loadSchemaCheck();
    for (const bad of [null, undefined, 'bad', 42, []]) {
      const errors: string[] = [];
      const count = validateUnit(bad as unknown as Unit, errors, schemaCheck);
      expect(count).toBeGreaterThan(0);
      expect(errors[0]).toContain('unknown / unknown: schema / should be object');
      expect(errors).toContain('unknown / unknown: unit is not an object');
    }
  });

  it('rejects choice group min > max even when option count covers min', () => {
    const unit = fixtureUnit();
    const group = unit.modelGroups!.trooper;
    group.wargearGroups![0].min = 2;
    group.wargearGroups![0].max = 1;
    // Two options with max undefined means capSum = 2, so only min > max catches this.
    group.availableOptions.push({
      id: 'gun-other',
      name: 'Other gun',
      description: 'Other',
      groupId: 'gun',
    });
    expect(errorsOf(unit)).toContain(WHERE + 'group gun min > max');
  });

  it('does not treat a negative add limitModifier as raising an option cap', () => {
    const unit = fixtureUnit();
    const group = unit.modelGroups!.trooper;
    group.wargearGroups![0].min = 1;
    group.wargearGroups![0].max = 2;
    group.availableOptions = [
      {
        id: 'gun-big-gun',
        name: 'Big gun',
        description: 'Big gun',
        groupId: 'gun',
        max: 0,
        limitModifiers: [{ field: 'max', op: 'add', value: -1 }],
      },
    ];
    expect(errorsOf(unit)).toContain(WHERE + 'group gun min 1 exceeds option caps 0');

    // A positive add still counts as raised to the group's max.
    group.availableOptions[0].limitModifiers = [{ field: 'max', op: 'add', value: 1 }];
    expect(errorsOf(unit)).not.toContain(WHERE + 'group gun min 1 exceeds option caps 0');
  });
});

describe('isValidStats', () => {
  it('accepts valid stats and rejects zero/negative toughness/wounds or dash/zero rolls', () => {
    const valid = fixtureUnit().stats;
    expect(isValidStats(valid)).toBe(true);
    expect(
      isValidStats({ ...valid, movement: 0, objectiveControl: 0, save: 3, leadership: 6 })
    ).toBe(true);

    expect(isValidStats({ ...valid, toughness: 0 })).toBe(false);
    expect(isValidStats({ ...valid, toughness: -1 })).toBe(false);
    expect(isValidStats({ ...valid, wounds: 0 })).toBe(false);
    expect(isValidStats({ ...valid, wounds: -2 })).toBe(false);
    expect(isValidStats({ ...valid, save: '-' })).toBe(false);
    expect(isValidStats({ ...valid, save: '0+' })).toBe(false);
    expect(isValidStats({ ...valid, leadership: '-' })).toBe(false);
    expect(isValidStats({ ...valid, movement: '20+' })).toBe(true);
    expect(isValidStats({ ...valid, movement: '0+' })).toBe(false);
    expect(isValidStats({ ...valid, movement: '20' })).toBe(false);
    expect(isValidStats({ ...valid, movement: -1 })).toBe(false);
    expect(isValidStats({ ...valid, objectiveControl: -1 })).toBe(false);
  });
});

describe('parseUnitsJson', () => {
  it('parses arrays (with optional BOM) and rejects non-array JSON clearly', () => {
    expect(parseUnitsJson('\uFEFF[]', 'empty.json')).toEqual([]);
    for (const raw of ['{}', 'null', '"str"', '123']) {
      expect(() => parseUnitsJson(raw, 'bad.json')).toThrow('Expected JSON array in bad.json');
    }
  });
});

describe('parse-bsdata --validate exit codes', () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) {
      const tmp = dirs.pop()!;
      const nm = path.join(tmp, 'node_modules');
      try {
        if (fs.lstatSync(nm).isSymbolicLink()) fs.unlinkSync(nm);
      } catch {
        // ignore ENOENT
      }
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  });

  function runValidateInScratch(factionJson: string) {
    const repo = path.resolve(__dirname, '../..');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'parse-bsdata-val-'));
    dirs.push(tmp);
    for (const rel of [
      'scripts',
      'src/types',
      'src/data/unit.schema.json',
      'src/utils/wargearLimits.ts',
      'package.json',
      'tsconfig.json',
    ]) {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.cpSync(path.join(repo, rel), path.join(tmp, rel), { recursive: true, dereference: true });
    }
    fs.mkdirSync(path.join(tmp, 'src/data/factions-v3'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src/data/factions-v3/test-faction.json'), factionJson);
    fs.symlinkSync(
      fs.realpathSync(path.join(repo, 'node_modules')),
      path.join(tmp, 'node_modules'),
      'junction'
    );
    return spawnSync(
      process.execPath,
      ['node_modules/tsx/dist/cli.mjs', 'scripts/parse-bsdata.ts', '--validate'],
      { cwd: tmp, encoding: 'utf8' }
    );
  }

  it('exits non-zero on schema errors, zero on non-schema errors, and non-zero on non-array JSON', () => {
    const badSchema = fixtureUnit();
    Object.assign(badSchema.modelGroups!.trooper, { category: 'boss' });
    const schemaRes = runValidateInScratch(JSON.stringify([badSchema]));
    expect(schemaRes.status).not.toBe(0);
    expect(schemaRes.stdout).toContain('SCHEMA / DATA ERRORS');
    expect(schemaRes.stdout).toContain('schema /modelGroups/trooper/category');

    const nonSchema = fixtureUnit();
    nonSchema.pointTiers = [{ composition: { trooper: 1 }, points: 0 }];
    const nonSchemaRes = runValidateInScratch(JSON.stringify([nonSchema]));
    expect(nonSchemaRes.status).toBe(0);
    expect(nonSchemaRes.stdout).toContain('pointTier 0 has non-positive/NaN points');

    const nonArrayRes = runValidateInScratch('{}');
    expect(nonArrayRes.status).not.toBe(0);
    expect(nonArrayRes.stderr).toContain('Expected JSON array');

    const nullUnitRes = runValidateInScratch('[null]');
    expect(nullUnitRes.status).not.toBe(0);
    expect(nullUnitRes.stdout).toContain('unit is not an object');
    expect(nullUnitRes.stderr).not.toContain('TypeError');
  }, 60_000);
});

describe("validateUnit: tiers and the unit's own limits (task 21.00)", () => {
  /** The fixture's squad at `models`, its maximum raised to them from 10 models up. */
  const at = (models: number, raisedTo: number) => {
    const unit = fixtureUnit();
    const group = unit.modelGroups!.trooper;
    group.minQuantity = 1;
    group.maxQuantity = 10;
    group.limitModifiers = [
      {
        field: 'max',
        op: 'set',
        value: raisedTo,
        when: { count: { kind: 'models' }, op: 'atLeast', value: 10 },
      },
    ];
    unit.pointTiers = [{ composition: { trooper: models }, points: 10 }];
    return errorsOf(unit).filter((e) => e.includes('breaks the limits'));
  };

  it('accepts a count the raised maximum allows', () => {
    expect(at(12, 12)).toEqual([]);
  });

  it('refuses a count over the effective maximum', () => {
    expect(at(12, 11)).toEqual([
      expect.stringContaining('pointTier 0 breaks the limits of trooper: 12 models, 1-11 allowed'),
    ]);
  });
});

describe('validateUnit: unitWargearGroups and unitWargearOptions (task 21.22)', () => {
  it('accepts valid unit-level groups and flags bad groupId, min > max, unreachable min, and bad wargearPoints key', () => {
    const valid = fixtureUnit();
    valid.unitWargearGroups = [
      { id: 'banner', name: 'Banner', min: 0, max: 1, defaultOptionIds: [] },
      {
        id: 'allegiance',
        name: 'Allegiance',
        min: 1,
        max: 1,
        defaultOptionIds: [],
        choiceKind: 'keyword',
      },
    ];
    valid.unitWargearOptions = [
      { id: 'banner', description: 'Wargear: Banner', name: 'Banner', groupId: 'banner' },
      {
        id: 'allegiance-alpha',
        description: 'Allegiance: Alpha',
        name: 'Alpha',
        groupId: 'allegiance',
        exclusiveWith: ['allegiance-beta'],
      },
      {
        id: 'allegiance-beta',
        description: 'Allegiance: Beta',
        name: 'Beta',
        groupId: 'allegiance',
        exclusiveWith: ['allegiance-alpha'],
      },
    ];
    valid.wargearPoints = { banner: 10 };
    expect(errorsOf(valid)).toEqual([]);

    const bad = fixtureUnit();
    bad.unitWargearGroups = [
      { id: 'g1', name: 'G1', min: 2, max: 1, defaultOptionIds: ['missing'] },
    ];
    bad.unitWargearOptions = [{ id: 'o1', description: 'O1', name: 'O1', groupId: 'no-group' }];
    bad.wargearPoints = { 'no-item': 5 };
    const errs = errorsOf(bad);
    expect(errs).toEqual(
      expect.arrayContaining([
        WHERE + 'wargearPoints key no-item is no item key of the unit',
        WHERE + 'option o1 has unresolved groupId',
        WHERE + 'group g1 min > max',
        WHERE + 'group g1 min 2 exceeds option caps 0',
        WHERE + 'group g1 default is not an option',
      ])
    );
  });
});

describe('validateUnit: choiceGroup parentOptionId (task 21.23)', () => {
  it('accepts valid parentOptionId and rejects missing, same-group, or cyclic parentOptionId', () => {
    const valid = fixtureUnit();
    const mg = valid.modelGroups!.trooper;
    mg.wargearGroups!.push({
      id: 'sub',
      name: 'Sub',
      min: 1,
      max: 1,
      defaultOptionIds: ['sub-a'],
      parentOptionId: 'gun-big-gun',
    });
    mg.availableOptions.push({ id: 'sub-a', description: 'Sub: A', name: 'A', groupId: 'sub' });
    expect(errorsOf(valid)).toEqual([]);

    const missing = fixtureUnit();
    missing.modelGroups!.trooper.wargearGroups![0].parentOptionId = 'no-such-option';
    expect(errorsOf(missing)).toEqual([
      WHERE + 'group gun parentOptionId no-such-option is not an option',
    ]);

    const sameGroup = fixtureUnit();
    sameGroup.modelGroups!.trooper.wargearGroups![0].parentOptionId = 'gun-big-gun';
    expect(errorsOf(sameGroup)).toEqual([
      WHERE + 'group gun parentOptionId gun-big-gun belongs to the same group',
    ]);

    const cyclic = fixtureUnit();
    const cmg = cyclic.modelGroups!.trooper;
    cmg.wargearGroups!.push({
      id: 'sub',
      name: 'Sub',
      min: 1,
      max: 1,
      defaultOptionIds: ['sub-a'],
      parentOptionId: 'gun-big-gun',
    });
    cmg.wargearGroups![0].parentOptionId = 'sub-a';
    cmg.availableOptions.push({ id: 'sub-a', description: 'Sub: A', name: 'A', groupId: 'sub' });
    expect(errorsOf(cyclic)).toEqual([
      WHERE + 'group gun parentOptionId forms a cycle',
      WHERE + 'group sub parentOptionId forms a cycle',
    ]);
  });
});

describe('validateUnit: starting picks and copies of fixed gear (task 21.24)', () => {
  it('rejects a start that is not the group’s own option, or sits beside a default', () => {
    const stranger = fixtureUnit();
    stranger.modelGroups!.trooper.wargearGroups![0].startOptionIds = ['nope'];
    expect(errorsOf(stranger)).toEqual([
      WHERE + 'group gun start nope is not an option of the group',
    ]);

    const defaulted = fixtureUnit();
    defaulted.modelGroups!.trooper.wargearGroups![0].defaultOptionIds = ['gun-big-gun'];
    expect(errorsOf(defaulted)).toEqual([
      WHERE + 'group gun has startOptionIds beside defaultOptionIds or replaces',
    ]);
  });

  it('rejects a start that is equipped as well', () => {
    const unit = fixtureUnit();
    const group = unit.modelGroups!.trooper;
    const option = group.availableOptions[0];
    group.wargearGroups![0].defaultOptionIds = [];
    delete group.wargearGroups![0].replaces;
    group.wargearGroups![0].startOptionIds = [option.id];
    expect(errorsOf(unit)).toEqual([]);
    const id = slug(option.name!);
    group.equippedWargear = [...group.equippedWargear, id];
    group.wargearNames = { ...group.wargearNames, [id]: option.name! };
    expect(errorsOf(unit)).toEqual([WHERE + 'group gun start ' + option.id + ' is also equipped']);
  });

  it('rejects a count of an item that is not equipped, and a count below 2', () => {
    const stranger = fixtureUnit();
    stranger.modelGroups!.trooper.equippedCounts = { nope: 2 };
    expect(errorsOf(stranger)).toEqual([WHERE + 'equippedCounts nope is not equipped']);

    const one = fixtureUnit();
    one.modelGroups!.trooper.equippedCounts = { 'test-gun': 1 };
    expect(errorsOf(one)).toHaveLength(1);
  });
});

describe('validateUnit: shared limits and priced mixes (task 21.11)', () => {
  const shared = (errors: string[]) => errors.filter((e) => /shared|mixes/.test(e));

  it('refuses unknown model groups, options and choice groups, and a duplicate id', () => {
    const unit = fixtureUnit();
    const limit = {
      id: 'x',
      name: 'Thing',
      count: [
        { kind: 'models' as const, modelGroupIds: ['nobody'] },
        { kind: 'option' as const, refs: [{ modelGroupId: 'trooper', optionId: 'none' }] },
      ],
      max: 1,
      limitModifiers: [
        {
          field: 'max' as const,
          op: 'add' as const,
          value: 1,
          perCount: {
            kind: 'group' as const,
            refs: [{ modelGroupId: 'trooper', groupId: 'no-group' }],
          },
        },
      ],
    };
    unit.sharedLimits = [limit, limit];
    const errors = shared(errorsOf(unit));
    expect(errors).toContainEqual(expect.stringContaining('unknown model group nobody'));
    expect(errors).toContainEqual(expect.stringContaining('unknown option trooper/none'));
    expect(errors).toContainEqual(expect.stringContaining('unknown choice group trooper/no-group'));
    expect(errors).toContainEqual(expect.stringContaining('sharedLimit x: duplicate id'));
  });

  it('refuses a tier over a shared maximum of models', () => {
    const unit = fixtureUnit();
    unit.sharedLimits = [
      { id: 'm', name: 'Trooper', count: [{ kind: 'models', modelGroupIds: ['trooper'] }], max: 1 },
    ];
    unit.modelGroups!.trooper.maxQuantity = 5;
    unit.pointTiers = [{ composition: { trooper: 2 }, points: 10 }];
    expect(shared(errorsOf(unit))).toEqual([
      expect.stringContaining('pointTier 0 breaks sharedLimit m: 2 models, at most 1'),
    ]);
  });

  /** Two loadouts of one trooper, priced by which models they are. */
  const priced = (): Unit => {
    const unit = fixtureUnit();
    const trooper = unit.modelGroups!.trooper;
    trooper.minQuantity = 0;
    trooper.maxQuantity = 1;
    unit.modelGroups = { trooper, other: { ...structuredClone(trooper), id: 'other' } };
    unit.pointTiers = [
      { composition: { trooper: 1 }, points: 10 },
      { composition: { other: 1 }, points: 12 },
      { composition: { trooper: 1, other: 1 }, points: 20 },
    ];
    return unit;
  };

  it('accepts a priced-by-mix unit with every mix, and refuses one left out', () => {
    expect(shared(errorsOf(priced()))).toEqual([]);
    const unit = priced();
    unit.pointTiers = unit.pointTiers!.slice(0, 2);
    expect(shared(errorsOf(unit))).toEqual([
      expect.stringContaining('1 legal mixes have no pointTier, first {"trooper":1,"other":1}'),
    ]);
  });

  it('asks no tier for a mix a shared limit forbids', () => {
    const unit = priced();
    unit.pointTiers = unit.pointTiers!.slice(0, 2);
    unit.sharedLimits = [
      {
        id: 'm',
        name: 'T',
        count: [{ kind: 'models', modelGroupIds: ['trooper', 'other'] }],
        max: 1,
      },
    ];
    expect(shared(errorsOf(unit))).toEqual([]);
  });

  it('announces a limit of models that depends on picks, and does not judge it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unit = priced();
    unit.sharedLimits = [
      {
        id: 'm',
        name: 'T',
        count: [{ kind: 'models', modelGroupIds: ['trooper', 'other'] }],
        max: 1,
        limitModifiers: [
          {
            field: 'max',
            op: 'set',
            value: 2,
            when: {
              count: { kind: 'option', refs: [{ modelGroupId: 'trooper', optionId: 'none' }] },
              op: 'atLeast',
              value: 1,
            },
          },
        ],
      },
    ];
    expect(shared(errorsOf(unit)).filter((e) => e.includes('breaks sharedLimit'))).toEqual([]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('sharedLimit m not checked against sizes: it depends on picks')
    );
    warn.mockRestore();
  });

  it('reports a unit with too many mixes to try', () => {
    const unit = priced();
    unit.modelGroups!.trooper.maxQuantity = MAX_CHECKED_MIXES;
    expect(shared(errorsOf(unit))).toEqual([expect.stringContaining('priced mixes not checked')]);
  });
});

describe('validateUnit: a unit priced by model type and a unit with two make-ups (task 21.97)', () => {
  const about = (unit: Unit): string[] =>
    errorsOf(unit).filter((e) => /pointsByType|modelSwap|mixes|sharedLimit/.test(e));

  /** A leader, 0-60 rankers in two loadouts and 0-60 recruits: far too many mixes to list. */
  const byType = (): Unit => {
    const unit = fixtureUnit();
    const trooper = { ...unit.modelGroups!.trooper, minQuantity: 0, maxQuantity: 60 };
    unit.modelGroups = {
      trooper: { ...trooper, typeId: 'ranker' },
      axe: { ...structuredClone(trooper), id: 'axe', typeId: 'ranker' },
      recruit: { ...structuredClone(trooper), id: 'recruit', typeId: 'recruit' },
    };
    unit.pointsByType = true;
    unit.pointTiers = [
      { composition: { trooper: 4 }, points: 10 },
      { composition: { trooper: 4, recruit: 6 }, points: 20 },
      // A second price at one size, which is what makes a unit's mixes be tried.
      { composition: { trooper: 9, recruit: 1 }, points: 25 },
      { composition: { axe: 9, recruit: 10 }, points: 30 },
    ];
    return unit;
  };

  it('does not enumerate the mixes of a unit priced by type', () => {
    expect(byType().pointTiers).toBeDefined();
    expect(about(byType())).toEqual([]);
    const unit = byType();
    delete unit.pointsByType;
    expect(about(unit)).toEqual([expect.stringContaining('priced mixes not checked')]);
  });

  it('asks that one tier of a unit priced by type holds the most of every type', () => {
    const unit = byType();
    unit.pointTiers![3].composition = { axe: 9, recruit: 5 };
    expect(about(unit)).toEqual([
      expect.stringContaining('pointsByType: no pointTier holds the most of every model type'),
    ]);
  });

  /** Nine troopers, or seven beside a gun. */
  const swap = (): Unit => {
    const unit = fixtureUnit();
    const trooper = { ...unit.modelGroups!.trooper, minQuantity: 0, maxQuantity: 9 };
    unit.modelGroups = { trooper, gun: { ...structuredClone(trooper), id: 'gun', maxQuantity: 1 } };
    unit.modelSwap = { out: { trooper: 2 }, in: { gun: 1 } };
    unit.pointTiers = [
      { composition: { trooper: 9, gun: 0 }, points: 10 },
      { composition: { trooper: 7, gun: 1 }, points: 10 },
    ];
    return unit;
  };

  it('accepts a swap between its two tiers', () => {
    expect(about(swap())).toEqual([]);
  });

  it('refuses a swap whose tiers do not differ by it, or that names an unknown group', () => {
    const unit = swap();
    unit.pointTiers![1].composition = { trooper: 8, gun: 1 };
    expect(about(unit)).toEqual([expect.stringContaining('modelSwap needs two pointTiers')]);
    const unknown = swap();
    unknown.modelSwap = { out: { trooper: 2 }, in: { nobody: 1 } };
    expect(about(unknown)).toContainEqual(expect.stringContaining('unknown model group nobody'));
    const one = swap();
    one.pointTiers = [one.pointTiers![0]];
    expect(about(one)).toContainEqual(expect.stringContaining('modelSwap needs two pointTiers'));
  });

  it('checks the tiers of a swap unit against shared minimums too', () => {
    const limit = (min: number): Unit['sharedLimits'] => [
      { id: 'pool', name: 'Pool', count: [{ kind: 'models', modelGroupIds: ['trooper', 'gun'] }], min },
    ];
    const unit = swap();
    unit.sharedLimits = limit(9);
    expect(about(unit)).toEqual([
      expect.stringContaining('pointTier 1 breaks sharedLimit pool: 8 models, at least 9'),
    ]);
    // Without a swap, a smaller size may be under a minimum: it warns, and never blocks a tier.
    delete unit.modelSwap;
    expect(about(unit)).toEqual([]);
  });
});
