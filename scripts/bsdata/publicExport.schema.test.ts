import { describe, expect, it } from 'vitest';

import type { Unit } from '../../src/types/army';
import { findProse, isCanonicalJson } from '../publicDataShape.mjs';
import { buildPublicExport, PublicExportError, type PublicUnit } from './publicExport';
import { loadSchemaCheck } from './schema';
import { fixturePublicUnit } from './schemaFixture';

const fullProseUnit = (): Unit => ({
  id: 'captain-schema-test',
  name: 'Captain Schema Test',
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
    invulnerableSaveCondition: 'Against ranged attacks only',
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
          phase: ['Shooting'],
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
      description: 'At the start of the Fight phase, add 3 to Attacks.',
    },
    {
      name: 'Explicit Phased',
      description: 'In your Movement phase, advance and shoot.',
      phase: ['Shooting', 'Command', 'Shooting'],
    },
  ],
  detachmentBonuses: [
    {
      validationKeys: ['task-force'],
      name: 'Unit Bonus Plain',
      description: 'SECRET UNIT BONUS PROSE',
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
      limitModifiers: [{ field: 'max', op: 'set', value: 1 }],
    },
  },
  pointTiers: [{ composition: { leader: 1 }, points: 95 }],
});

describe('publicExport schema integration', () => {
  const check = loadSchemaCheck();

  it('passes real ajv schema validation and findProse for full-prose and fixturePublicUnit inputs', () => {
    const source = fullProseUnit();
    const publicFixture = fixturePublicUnit();
    const overlays = {
      'Blood Angels': { baseFaction: 'Space Marines', excludedBaseUnitIds: ['intercessor-squad'] },
    };

    expect(check(source)).toEqual([]);
    expect(check(publicFixture)).toEqual([]);

    const { files, report } = buildPublicExport(
      {
        factions: [{ slug: 'space-marines', units: [source, publicFixture] }],
        overlays,
      },
      check
    );

    expect(report.files).toBe(2);
    expect(report.units).toBe(2);
    expect(files.map((f) => f.path)).toEqual(['factions-v3/space-marines.json', 'chapterOverlays.json']);

    const factionBytes = Buffer.from(files[0].text, 'utf8');
    const overlayBytes = Buffer.from(files[1].text, 'utf8');
    const parsedFaction = isCanonicalJson(factionBytes);
    const parsedOverlay = isCanonicalJson(overlayBytes);
    expect(parsedFaction.ok).toBe(true);
    expect(parsedOverlay.ok).toBe(true);

    const exportedUnits = parsedFaction.value as PublicUnit[];
    expect(findProse('faction', exportedUnits)).toEqual([]);
    expect(findProse('overlays', parsedOverlay.value)).toEqual([]);
    for (const unit of exportedUnits) {
      expect(check(unit)).toEqual([]);
    }

    expect(files[0].text).not.toContain('SECRET');
    expect(files[0].text).not.toContain('invulnerableSaveCondition');

    const [exported] = exportedUnits;
    expect(exported.abilities).toEqual([
      'Leader',
      'Rites of Battle',
      { name: 'Finest Hour', phase: ['Fight'] },
      { name: 'Explicit Phased', phase: ['Command', 'Shooting'] },
    ]);
    expect(exported.detachmentBonuses).toEqual([
      { validationKeys: ['task-force'], name: 'Unit Bonus Plain', phase: [] },
      { validationKeys: ['task-force-2'], name: 'Unit Bonus Inferred', phase: ['Movement'] },
    ]);
    expect(exported.weapons).toEqual([
      {
        ...source.weapons[0],
        detachmentBonuses: [{ validationKeys: ['gladius'], name: 'Weapon Bonus', phase: ['Shooting'] }],
      },
    ]);

    // Mechanical fields preserved identically.
    expect(exported.id).toBe(source.id);
    expect(exported.name).toBe(source.name);
    expect(exported.faction).toBe(source.faction);
    expect(exported.role).toBe(source.role);
    expect(exported.basePoints).toBe(source.basePoints);
    expect(exported.options).toEqual(source.options);
    expect(exported.crucible).toBe(true);
    expect(exported.inPlayOnly).toBe(true);
    expect(exported.wargearPoints).toEqual(source.wargearPoints);
    expect(exported.pointTiers).toEqual(source.pointTiers);
    expect(exported.unitWargearGroups).toEqual(source.unitWargearGroups);
    expect(exported.stats).toEqual({
      movement: 6,
      toughness: 4,
      save: '3+',
      wounds: 5,
      leadership: '6+',
      objectiveControl: 1,
      invulnerableSave: '4+',
    });

    const group = exported.modelGroups?.leader;
    const sourceGroup = source.modelGroups!.leader;
    expect(group?.typeId).toBe(sourceGroup.typeId);
    expect(group?.typeName).toBe(sourceGroup.typeName);
    expect(group?.equippedWargear).toEqual(sourceGroup.equippedWargear);
    expect(group?.equippedCounts).toEqual(sourceGroup.equippedCounts);
    expect(group?.wargearNames).toEqual(sourceGroup.wargearNames);
    expect(group?.wargearGroups).toEqual(sourceGroup.wargearGroups);
    expect(group?.weaponStep).toEqual(sourceGroup.weaponStep);
    expect(group?.limitModifiers).toEqual(sourceGroup.limitModifiers);
    expect(group?.stats).toEqual({
      movement: 6,
      toughness: 4,
      save: '3+',
      wounds: 5,
      leadership: '6+',
      objectiveControl: 1,
      invulnerableSave: '4+',
    });
    expect(group?.availableOptions[0]).toEqual({
      ...sourceGroup.availableOptions[0],
      effect: {
        abilities: [{ name: 'Pick Plain' }, { name: 'Pick Phased', phase: ['Fight'] }],
        removeAbilities: ['Leader'],
        set: { save: '2+', invulnerableSave: '3+' },
        add: { wounds: 1 },
        weaponIds: ['bolt-pistol'],
        keywords: { add: ['Character'], remove: ['Vehicle'] },
      },
    });
    expect(exported.unitWargearOptions?.[0].effect?.abilities).toEqual([
      { name: 'Unit Pick Ability' },
    ]);
  });

  it('rejects schema-invalid units through real loadSchemaCheck', () => {
    const invalid = { ...fullProseUnit(), role: 'INVALID_ROLE' } as unknown as Unit;
    expect(() =>
      buildPublicExport(
        { factions: [{ slug: 'space-marines', units: [invalid] }], overlays: {} },
        check
      )
    ).toThrow(PublicExportError);
  });
});
