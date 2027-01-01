import { describe, expect, it } from 'vitest';

import type { GamePhase, Unit } from '../../src/types/army';
import {
  buildPublicExport,
  MAX_PROBLEMS,
  newReport,
  PublicExportError,
  serializePublic,
  toPublicUnit,
} from './publicExport';
import type { SchemaCheck } from './schema';

const passSchema: SchemaCheck = () => [];

const fullPrivateUnit = (): Unit => ({
  id: 'captain-test',
  name: 'Captain Test',
  faction: 'Space Marines',
  role: 'HQ',
  basePoints: 95,
  stats: {
    movement: 6,
    toughness: 4,
    save: '3+',
    wounds: 5,
    leadership: '6+',
    objectiveControl: 1,
    invulnerableSave: '4+',
    invulnerableSaveCondition: 'SECRET INVULN CONDITION',
  },
  options: [{ id: 'relic', name: 'Relic', points: 10 }],
  weapons: [
    {
      id: 'bolt-pistol',
      name: 'Bolt pistol',
      type: 'Pistol',
      range: 12,
      attacks: 1,
      ballisticSkill: 2,
      strength: 4,
      armourPenetration: 0,
      damage: 1,
      abilities: ['Pistol', 'Precision'],
      detachmentBonuses: [
        {
          validationKeys: ['gladius'],
          name: 'Weapon Bonus',
          description: 'SECRET WEAPON BONUS PROSE',
          phase: ['Any'] as unknown as GamePhase[],
        },
      ],
    },
  ],
  abilities: [
    'Leader',
    {
      name: 'Rites of Battle',
      description: 'SECRET ABILITY PROSE WITH NO PHASE',
    },
    {
      name: 'Finest Hour',
      description: 'At the start of the Fight phase, this model can use this ability.',
    },
    {
      name: 'Explicit Override',
      description: 'In your Movement phase, do something.',
      phase: ['Shooting', 'Command', 'Shooting'],
    },
    {
      name: 'Explicit Any',
      description: 'In your Shooting phase, something.',
      phase: ['Any'] as unknown as GamePhase[],
    },
    {
      name: 'Empty Explicit Falls Back',
      description: 'In your Charge phase, roll an extra D6.',
      phase: [],
    },
  ],
  detachmentBonuses: [
    {
      validationKeys: ['task-force'],
      name: 'Unit Bonus Plain',
      description: 'SECRET BONUS PROSE',
      phase: [],
    },
    {
      validationKeys: ['task-force-2'],
      name: 'Unit Bonus Inferred',
      description: 'In your Movement phase, add 2 to Move.',
      phase: [],
    },
  ],
  crucible: true,
  inPlayOnly: true,
  wargearPoints: { 'power fist': 5 },
  pointsByType: true,
  modelSwap: { out: { leader: 1 }, in: { troops: 1 } },
  unitWargearGroups: [
    {
      id: 'allegiance',
      name: 'Allegiance',
      min: 1,
      max: 1,
      defaultOptionIds: ['allegiance-alpha'],
      choiceKind: 'keyword',
    },
  ],
  unitWargearOptions: [
    {
      id: 'allegiance-alpha',
      name: 'Alpha',
      description: 'Allegiance: Alpha',
      groupId: 'allegiance',
      effect: {
        abilities: [
          {
            name: 'Unit Pick Ability',
            description: 'SECRET UNIT PICK PROSE',
          },
        ],
      },
    },
  ],
  modelGroups: {
    leader: {
      id: 'leader',
      name: 'Captain',
      category: 'leader',
      typeId: 'captain',
      typeName: 'Captain',
      stats: {
        movement: 6,
        toughness: 4,
        save: '3+',
        wounds: 5,
        leadership: '6+',
        objectiveControl: 1,
        invulnerableSave: '4+',
        invulnerableSaveCondition: 'SECRET MODEL CONDITION',
      },
      minQuantity: 1,
      maxQuantity: 1,
      equippedWargear: ['bolt-pistol'],
      equippedCounts: { 'bolt-pistol': 2 },
      wargearNames: { 'bolt-pistol': 'Bolt pistol' },
      availableOptions: [
        {
          id: 'opt-fist',
          name: 'Power fist',
          description: 'Melee: Power fist',
          groupId: 'melee',
          max: 1,
          unitMax: 1,
          armyMax: 3,
          exclusiveWith: ['opt-sword'],
          limitModifiers: [
            {
              field: 'unitMax',
              op: 'set',
              value: 2,
              when: { count: { kind: 'models' }, op: 'atLeast', value: 2 },
            },
          ],
          effect: {
            abilities: [
              { name: 'Pick Plain', description: 'SECRET PICK PLAIN PROSE' },
              {
                name: 'Pick Phased',
                description: 'In your Fight phase, add 1 to Attacks.',
              },
            ],
            removeAbilities: ['Leader'],
            set: {
              save: '2+',
              invulnerableSave: '3+',
              invulnerableSaveCondition: 'SECRET PICK CONDITION',
            },
            add: { wounds: 1 },
            weaponIds: ['bolt-pistol'],
            keywords: { add: ['Character'], remove: ['Vehicle'] },
          },
        },
      ],
      wargearGroups: [
        {
          id: 'melee',
          name: 'Melee',
          min: 0,
          max: 1,
          defaultOptionIds: [],
          startOptionIds: ['opt-fist'],
        },
      ],
      weaponStep: { groupIds: ['melee'], free: 1, points: 5 },
      itemEffects: [{ name: 'Test Item', set: { wounds: 7 }, optionIds: ['opt-fist'] }],
      limitModifiers: [{ field: 'max', op: 'set', value: 1 }],
    },
  },
  pointTiers: [{ composition: { leader: 1 }, points: 95 }],
});

const maskProseAndCollapseAbilities = (unit: unknown): unknown => {
  const copy = JSON.parse(JSON.stringify(unit)) as Record<string, unknown>;
  const stripCondition = (obj: unknown) => {
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      delete (obj as Record<string, unknown>).invulnerableSaveCondition;
    }
  };
  stripCondition(copy.stats);
  if (Array.isArray(copy.abilities)) {
    copy.abilities = copy.abilities.map((a) =>
      typeof a === 'string' ? a : (a as { name: string }).name
    );
  }
  if (Array.isArray(copy.detachmentBonuses)) {
    copy.detachmentBonuses = copy.detachmentBonuses.map((b) => {
      const { description: _d, phase: _p, ...rest } = b as Record<string, unknown>;
      return rest;
    });
  }
  if (Array.isArray(copy.weapons)) {
    for (const w of copy.weapons as Record<string, unknown>[]) {
      if (Array.isArray(w.detachmentBonuses)) {
        w.detachmentBonuses = w.detachmentBonuses.map((b) => {
          const { description: _d, phase: _p, ...rest } = b as Record<string, unknown>;
          return rest;
        });
      }
    }
  }
  const stripOptions = (options: unknown) => {
    if (!Array.isArray(options)) return;
    for (const opt of options as Record<string, unknown>[]) {
      const effect = opt.effect as Record<string, unknown> | undefined;
      if (!effect) continue;
      stripCondition(effect.set);
      if (Array.isArray(effect.abilities)) {
        effect.abilities = effect.abilities.map((a) => (a as { name: string }).name);
      }
    }
  };
  stripOptions(copy.unitWargearOptions);
  if (copy.modelGroups && typeof copy.modelGroups === 'object') {
    for (const g of Object.values(copy.modelGroups as Record<string, Record<string, unknown>>)) {
      stripCondition(g.stats);
      stripOptions(g.availableOptions);
    }
  }
  return copy;
};

describe('toPublicUnit & buildPublicExport', () => {
  it('strips all prose, preserves/infers phases, counts stats, and does not mutate input', () => {
    const original = fullPrivateUnit();
    const snapshot = JSON.stringify(original);
    const report = newReport();

    const exported = toPublicUnit(original, report);
    expect(JSON.stringify(original)).toBe(snapshot);

    const serialized = JSON.stringify(exported);
    expect(serialized).not.toContain('SECRET');
    expect(serialized).not.toContain('invulnerableSaveCondition');

    expect(exported.abilities).toEqual([
      'Leader',
      'Rites of Battle',
      { name: 'Finest Hour', phase: ['Fight'] },
      { name: 'Explicit Override', phase: ['Command', 'Shooting'] },
      'Explicit Any',
      { name: 'Empty Explicit Falls Back', phase: ['Charge'] },
    ]);

    expect(exported.detachmentBonuses).toEqual([
      { validationKeys: ['task-force'], name: 'Unit Bonus Plain', phase: [] },
      { validationKeys: ['task-force-2'], name: 'Unit Bonus Inferred', phase: ['Movement'] },
    ]);
    expect(exported.weapons[0].detachmentBonuses).toEqual([
      { validationKeys: ['gladius'], name: 'Weapon Bonus', phase: [] },
    ]);

    const pickAbilities = exported.modelGroups?.leader.availableOptions[0].effect?.abilities;
    expect(pickAbilities).toEqual([
      { name: 'Pick Plain' },
      { name: 'Pick Phased', phase: ['Fight'] },
    ]);
    expect(exported.unitWargearOptions?.[0].effect?.abilities).toEqual([
      { name: 'Unit Pick Ability' },
    ]);

    expect(report.abilitiesPlain).toBe(2);
    expect(report.abilitiesPhased).toBe(3);
    expect(report.pickAbilities).toBe(3);
    expect(report.bonuses).toBe(3);
    expect(report.conditionsStripped).toBe(3);
  });

  it('preserves every non-prose mechanical field losslessly', () => {
    const original = fullPrivateUnit();
    const exported = toPublicUnit(original, newReport());
    expect(maskProseAndCollapseAbilities(exported)).toEqual(
      maskProseAndCollapseAbilities(original)
    );
  });

  it('keeps what items change, on a model group and on the unit, with no text', () => {
    const original = fullPrivateUnit();
    original.itemEffects = [
      {
        name: 'Test Banner',
        add: { leadership: -1 },
        optionIds: ['allegiance-alpha'],
        wholeUnit: true,
        when: 'objective',
      },
    ];
    const exported = toPublicUnit(original, newReport());

    expect(exported.itemEffects).toEqual(original.itemEffects);
    expect(exported.modelGroups?.leader.itemEffects).toEqual(
      original.modelGroups?.leader.itemEffects
    );
    expect(JSON.stringify(exported)).not.toContain('SECRET');
  });

  it('is byte-deterministic and sorts output files by slug regardless of input order', () => {
    const u1 = fullPrivateUnit();
    const u2: Unit = { ...fullPrivateUnit(), id: 'xeno-unit', name: 'Xeno', faction: 'Orks' };
    const overlays = {
      'Blood Angels': { baseFaction: 'Space Marines', excludedBaseUnitIds: ['a'] },
    };

    const runA = buildPublicExport(
      {
        factions: [
          { slug: 'space-marines', units: [u1] },
          { slug: 'orks', units: [u2] },
        ],
        overlays,
      },
      passSchema
    );
    const runB = buildPublicExport(
      {
        factions: [
          { slug: 'orks', units: [u2] },
          { slug: 'space-marines', units: [u1] },
        ],
        overlays,
      },
      passSchema
    );

    expect(runA.files).toEqual(runB.files);
    expect(runA.files.map((f) => f.path)).toEqual([
      'factions-v3/orks.json',
      'factions-v3/space-marines.json',
      'chapterOverlays.json',
    ]);
    expect(runA.files[2].text).toBe(serializePublic(overlays));
    expect(runA.report.files).toBe(3);
    expect(runA.report.units).toBe(2);
  });

  it('rejects invalid inputs with PublicExportError', () => {
    const overlays = { 'Blood Angels': { baseFaction: 'Space Marines', excludedBaseUnitIds: [] } };

    // Unknown ability key
    const badAbility = fullPrivateUnit();
    badAbility.abilities = [{ name: 'Bad', description: 'x', extra: 1 } as never];
    expect(() => toPublicUnit(badAbility, newReport())).toThrow(PublicExportError);

    // Duplicate unit id
    const dupA = fullPrivateUnit();
    const dupB = fullPrivateUnit();
    expect(() =>
      buildPublicExport({ factions: [{ slug: 'orks', units: [dupA, dupB] }], overlays }, passSchema)
    ).toThrow(PublicExportError);

    // Bad slug
    expect(() =>
      buildPublicExport(
        { factions: [{ slug: 'Space-Marines', units: [fullPrivateUnit()] }], overlays },
        passSchema
      )
    ).toThrow(PublicExportError);

    // Empty faction
    expect(() =>
      buildPublicExport({ factions: [{ slug: 'orks', units: [] }], overlays }, passSchema)
    ).toThrow(PublicExportError);

    // Schema check failure
    expect(() =>
      buildPublicExport(
        { factions: [{ slug: 'orks', units: [fullPrivateUnit()] }], overlays },
        () => ['/basePoints should be integer']
      )
    ).toThrow(PublicExportError);

    // Overlay extra key
    expect(() =>
      buildPublicExport(
        {
          factions: [{ slug: 'orks', units: [fullPrivateUnit()] }],
          overlays: {
            'Blood Angels': { baseFaction: 'Space Marines', excludedBaseUnitIds: [], extra: 1 },
          },
        },
        passSchema
      )
    ).toThrow(PublicExportError);
  });

  it('keeps __proto__ as an own property so validation rejects it instead of polluting prototypes', () => {
    const polluted = JSON.parse(
      `${JSON.stringify(fullPrivateUnit()).slice(0, -1)},"__proto__":{"text":"SECRET"}}`
    ) as Unit;

    const converted = toPublicUnit(polluted, newReport()) as unknown as Record<string, unknown>;
    expect(Object.getPrototypeOf(converted)).toBe(Object.prototype);
    expect(Object.hasOwn(converted, '__proto__')).toBe(true);

    let caught: PublicExportError | undefined;
    try {
      buildPublicExport(
        { factions: [{ slug: 'orks', units: [polluted] }], overlays: {} },
        passSchema
      );
    } catch (err) {
      caught = err as PublicExportError;
    }
    expect(caught).toBeInstanceOf(PublicExportError);
    expect(caught?.problems).toContain(
      'orks | captain-test: prose: [0].__proto__: not a unit field'
    );
  });

  it('reports the real unit id on nested findProse messages prefixed with $[i]', () => {
    const badUnit = fullPrivateUnit();
    Object.assign(badUnit.stats, { text: 'SECRET PROSE' });

    let caught: PublicExportError | undefined;
    try {
      buildPublicExport(
        { factions: [{ slug: 'orks', units: [badUnit] }], overlays: {} },
        passSchema
      );
    } catch (err) {
      caught = err as PublicExportError;
    }
    expect(caught).toBeInstanceOf(PublicExportError);
    expect(caught?.problems).toContain('orks | captain-test: prose: $[0].stats.text: a prose key');
  });

  it('caps reported problems at MAX_PROBLEMS', () => {
    const units = Array.from({ length: 60 }, (_, i) => ({
      ...fullPrivateUnit(),
      id: `u-${i}`,
    }));
    let caught: PublicExportError | undefined;
    try {
      buildPublicExport({ factions: [{ slug: 'orks', units }], overlays: {} }, () => ['/err']);
    } catch (err) {
      caught = err as PublicExportError;
    }
    expect(caught).toBeInstanceOf(PublicExportError);
    expect(caught?.problems).toHaveLength(MAX_PROBLEMS);
  });

  it('keeps group on grouped abilities, trims trailing colons/whitespace, and rejects blank groups', () => {
    const unit = fullPrivateUnit();
    unit.abilities = [
      { name: 'Choice A:  ', description: 'SECRET A', group: 'Triarch Abilities' },
      {
        name: 'Choice B ',
        description: 'In your Command phase, do B.',
        group: 'Triarch Abilities',
      },
      { name: 'Ungrouped:', description: 'SECRET U' },
      'Bare Trailing: ',
    ];
    unit.modelGroups!.leader.availableOptions[0].effect!.abilities = [
      { name: 'Pick A:', description: 'SECRET P', group: 'Special Choice' },
    ];
    const exported = toPublicUnit(unit, newReport());
    expect(exported.abilities).toEqual([
      { name: 'Choice A', group: 'Triarch Abilities' },
      { name: 'Choice B', group: 'Triarch Abilities', phase: ['Command'] },
      'Ungrouped',
      'Bare Trailing',
    ]);
    expect(exported.modelGroups!.leader.availableOptions[0].effect!.abilities).toEqual([
      { name: 'Pick A', group: 'Special Choice' },
    ]);

    const blankGroup = fullPrivateUnit();
    blankGroup.abilities = [{ name: 'Bad', group: '   ' }];
    expect(() => toPublicUnit(blankGroup, newReport())).toThrow(PublicExportError);
  });

  it('rejects every invalid ability.group payload identically in toPublicUnit and buildPublicExport', () => {
    const invalidGroups: unknown[] = [
      '',
      '   ',
      42,
      true,
      null,
      ['In your Command phase', 'select one unit'],
      { a: 'short', b: 'text' },
      { h: 'word '.repeat(18) },
      'X'.repeat(120),
      'A'.repeat(81),
      'word '.repeat(18).trim(),
      '<script>alert(1)</script>',
      '^^**Daemon**^^',
      'Line\nBreak',
      'Control\u0007Char',
    ];
    for (const group of invalidGroups) {
      const badUnit = fullPrivateUnit();
      badUnit.abilities = [{ name: 'Choice', group } as never];
      expect(() => toPublicUnit(badUnit, newReport()), JSON.stringify(group)).toThrow(
        PublicExportError
      );
      expect(
        () =>
          buildPublicExport(
            { factions: [{ slug: 'orks', units: [badUnit] }], overlays: {} },
            passSchema
          ),
        JSON.stringify(group)
      ).toThrow(PublicExportError);

      const badPick = fullPrivateUnit();
      badPick.modelGroups!.leader.availableOptions[0].effect!.abilities = [
        { name: 'Pick', group } as never,
      ];
      expect(() => toPublicUnit(badPick, newReport()), JSON.stringify(group)).toThrow(
        PublicExportError
      );
    }

    const okUnit = fullPrivateUnit();
    okUnit.abilities = [{ name: 'Choice', group: 'A'.repeat(80) }];
    const built = buildPublicExport(
      { factions: [{ slug: 'orks', units: [okUnit] }], overlays: {} },
      passSchema
    );
    expect(built.files[0].text).toContain('A'.repeat(80));
  });
});
