import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  checkAbilityGroup,
  findProse,
  isCanonicalJson,
  MAX_ABILITY_TEXT,
  MAX_VIOLATIONS,
  PUBLIC_11E_FACTION_PATH,
  PUBLIC_11E_RULES_PATH,
  PUBLIC_FACTION_PATH,
  PUBLIC_OVERLAY_PATH,
  UNIT_11E_KEYS,
  UNIT_KEYS,
} from './publicDataShape.mjs';

const cleanUnit = () => ({
  id: 'test-squad',
  name: 'Test Squad',
  faction: 'Test Faction',
  role: 'TROOPS',
  basePoints: 100,
  stats: {
    movement: 6,
    toughness: 4,
    save: '3+',
    wounds: 2,
    leadership: '6+',
    objectiveControl: 1,
    invulnerableSave: '5+',
  },
  options: [{ id: 'banner', name: 'Banner', points: 5 }],
  weapons: [
    {
      id: 'test-gun',
      name: 'Test gun',
      type: 'Assault',
      range: 24,
      attacks: 'D6+1',
      ballisticSkill: 3,
      strength: 4,
      armourPenetration: -1,
      damage: 1,
      abilities: ['Rapid Fire 1'],
      detachmentBonuses: [{ validationKeys: ['k'], name: 'Bonus', phase: ['Shooting'] }],
    },
  ],
  abilities: ['Deep Strike', { name: 'Oath', phase: ['Command'] }],
  detachmentBonuses: [{ validationKeys: ['k2'], name: 'Unit Bonus', phase: [] }],
  modelGroups: {
    trooper: {
      id: 'trooper',
      name: 'Trooper',
      category: 'follower',
      stats: {
        movement: 6,
        toughness: 4,
        save: '3+',
        wounds: 2,
        leadership: '6+',
        objectiveControl: 1,
      },
      minQuantity: 5,
      maxQuantity: 10,
      equippedWargear: ['test-gun'],
      availableOptions: [
        {
          id: 'gun-big-gun',
          name: 'Big gun',
          description: 'Special Weapon: Big gun',
          groupId: 'gun',
          effect: {
            abilities: [{ name: 'Picked rule', phase: ['Shooting'] }, { name: 'Passive' }],
            removeAbilities: ['Deep Strike'],
            set: { save: '2+', invulnerableSave: '5+' },
          },
        },
      ],
    },
  },
  unitWargearOptions: [
    {
      id: 'unit-opt',
      name: 'Vox-caster',
      description: 'Unit Wargear: Vox-caster',
    },
  ],
  pointTiers: [{ composition: { trooper: 5 }, points: 100 }],
});

describe('publicDataShape paths & UNIT_KEYS', () => {
  it('checks the names of shared limits for prose (task 21.11)', () => {
    const unit = (name: string) => [
      { id: 'u', name: 'U', faction: 'F', sharedLimits: [{ id: 's', name, count: [], max: 1 }] },
    ];
    expect(findProse('faction', unit('Flamer / Meltagun'))).toEqual([]);
    expect(findProse('faction', unit('a b '.repeat(40)))).toEqual([
      expect.stringContaining('.sharedLimits[0].name'),
    ]);
  });

  it('pins UNIT_KEYS to unit.schema.json properties', () => {
    const schemaPath = path.resolve(__dirname, '..', 'src', 'data', 'unit.schema.json');
    const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as {
      definitions: { unit: { properties: Record<string, unknown> } };
    };
    expect(UNIT_KEYS).toEqual(Object.keys(schema.definitions.unit.properties));
  });

  it('matches valid lowercase slugged faction paths and rejects others', () => {
    expect(PUBLIC_FACTION_PATH.test('src/data/public/factions-v3/space-marines.json')).toBe(true);
    expect(PUBLIC_FACTION_PATH.test('src/data/public/factions-v3/10th-company.json')).toBe(true);
    expect(PUBLIC_FACTION_PATH.test('src/data/public/factions-v3/Space-Marines.json')).toBe(false);
    expect(PUBLIC_FACTION_PATH.test('src/data/public/factions-v3/-bad.json')).toBe(false);
    expect(PUBLIC_FACTION_PATH.test('src/data/public/factions-v3/a/b.json')).toBe(false);
    expect(PUBLIC_FACTION_PATH.test('src/data/public/x.json')).toBe(false);
    expect(PUBLIC_FACTION_PATH.test('src/data/factions-v3/orks.json')).toBe(false);
    expect(PUBLIC_OVERLAY_PATH).toBe('src/data/public/chapterOverlays.json');
    expect(PUBLIC_11E_FACTION_PATH.test('src/data/public/11th/factions/t-au-empire.json')).toBe(true);
    expect(PUBLIC_11E_FACTION_PATH.test('src/data/public/11th/factions/Space-Marines.json')).toBe(false);
    expect(PUBLIC_11E_FACTION_PATH.test('11th/factions/space-marines.json')).toBe(false);
    expect(PUBLIC_11E_RULES_PATH).toBe('src/data/public/11th/rules.json');
    expect(UNIT_11E_KEYS).toContain('copyPointTiers');
    expect(UNIT_11E_KEYS).toContain('unresolvedKeywords');
  });
});

describe('findProse', () => {
  it('accepts a clean prose-free faction array', () => {
    expect(findProse('faction', [cleanUnit()])).toEqual([]);
  });

  it('includes allyGroup in UNIT_KEYS and accepts titan/unaligned without prose errors', () => {
    expect(UNIT_KEYS).toContain('allyGroup');
    for (const allyGroup of ['titan', 'unaligned']) {
      expect(findProse('faction', [{ ...cleanUnit(), allyGroup }])).toEqual([]);
    }
  });

  it('rule 1: rejects invulnerableSaveCondition anywhere', () => {
    const u1 = cleanUnit();
    (u1.stats as Record<string, unknown>).invulnerableSaveCondition = 'vs ranged';
    expect(findProse('faction', [u1]).length).toBeGreaterThan(0);

    const u2 = cleanUnit();
    (u2.modelGroups.trooper.stats as Record<string, unknown>).invulnerableSaveCondition =
      'in melee';
    expect(findProse('faction', [u2]).length).toBeGreaterThan(0);

    const u3 = cleanUnit();
    (
      u3.modelGroups.trooper.availableOptions[0].effect.set as Record<string, unknown>
    ).invulnerableSaveCondition = 'vs mortal';
    expect(findProse('faction', [u3]).length).toBeGreaterThan(0);
  });

  it('rule 2: restricts description to option arrays and validates its format', () => {
    const onAbility = cleanUnit();
    (onAbility.abilities[1] as Record<string, unknown>).description = 'Rule text';
    expect(findProse('faction', [onAbility]).length).toBeGreaterThan(0);

    const onEffect = cleanUnit();
    (
      onEffect.modelGroups.trooper.availableOptions[0].effect as Record<string, unknown>
    ).description = 'Effect text';
    expect(findProse('faction', [onEffect]).length).toBeGreaterThan(0);

    const onUnit = cleanUnit() as Record<string, unknown>;
    onUnit.description = 'Unit text';
    expect(findProse('faction', [onUnit]).length).toBeGreaterThan(0);

    const badType = cleanUnit();
    (badType.modelGroups.trooper.availableOptions[0] as Record<string, unknown>).description = 42;
    expect(findProse('faction', [badType]).length).toBeGreaterThan(0);

    const tooLong = cleanUnit();
    tooLong.modelGroups.trooper.availableOptions[0].description = `Big gun ${'x'.repeat(155)}`;
    expect(findProse('faction', [tooLong]).length).toBeGreaterThan(0);

    const missingName = cleanUnit();
    missingName.modelGroups.trooper.availableOptions[0].description = 'Special Weapon: Other';
    expect(findProse('faction', [missingName]).length).toBeGreaterThan(0);

    const newline = cleanUnit();
    newline.modelGroups.trooper.availableOptions[0].description = 'Big gun\nline two';
    expect(findProse('faction', [newline]).length).toBeGreaterThan(0);

    const sentence = cleanUnit();
    sentence.unitWargearOptions[0].description = 'Vox-caster. Used once per battle.';
    expect(findProse('faction', [sentence]).length).toBeGreaterThan(0);

    const exclaim = cleanUnit();
    exclaim.unitWargearOptions[0].description = 'Vox-caster! Go';
    expect(findProse('faction', [exclaim]).length).toBeGreaterThan(0);

    // Dot not followed by space or end (e.g. version/calibre) and absent sibling name are allowed.
    const validEdge = cleanUnit();
    validEdge.modelGroups.trooper.availableOptions[0].description = 'v1.2 Big gun';
    validEdge.unitWargearOptions[0] = { id: 'no-name', description: 'Unnamed option' } as never;
    expect(findProse('faction', [validEdge])).toEqual([]);

    // Inherited `name` on prototype must not be treated as an own option name.
    const inheritedName = cleanUnit();
    inheritedName.unitWargearOptions[0] = Object.assign(Object.create({ name: 'Inherited' }), {
      id: 'no-name',
      description: 'Unnamed option',
    }) as never;
    expect(findProse('faction', [inheritedName])).toEqual([]);
  });

  it('rule 2: allows sentence punctuation only inside a trailing own option name', () => {
    const withDesc = (name: string, description: string) => {
      const unit = cleanUnit();
      unit.unitWargearOptions[0] = { id: 'opt', name, description };
      return findProse('faction', [unit]);
    };

    expect(withDesc('Blast!', 'Group: Blast!')).toEqual([]);
    expect(withDesc('Blast!', 'Blast!')).toEqual([]);
    expect(withDesc('Blast!', 'Group: Blast! Extra words').length).toBeGreaterThan(0);
    expect(withDesc('Blast!', 'Sentence. Blast!').length).toBeGreaterThan(0);
    expect(withDesc('Blast', 'Group: Blast.').length).toBeGreaterThan(0);
    expect(withDesc('Blast!', 'Group: Blast! Other Blast!').length).toBeGreaterThan(0);
  });

  it('rule 3: rejects every prose key regardless of case', () => {
    const keys = [
      'text',
      'rule',
      'rules',
      'lore',
      'flavour',
      'flavor',
      'body',
      'content',
      'summary',
      'note',
      'notes',
      'legend',
      'Lore',
      'NOTES',
    ];
    for (const key of keys) {
      const unit = cleanUnit();
      (unit.stats as Record<string, unknown>)[key] = 'x';
      expect(findProse('faction', [unit]).length, key).toBeGreaterThan(0);
    }
  });

  it('rule 4: enforces unit abilities, pick abilities, detachmentBonuses, and weapon abilities', () => {
    const longAbility = cleanUnit();
    longAbility.abilities = ['x'.repeat(81)];
    expect(findProse('faction', [longAbility]).length).toBeGreaterThan(0);

    const okMaxAbility = cleanUnit();
    okMaxAbility.abilities = ['x'.repeat(80)];
    expect(findProse('faction', [okMaxAbility])).toEqual([]);

    const badAbilityKey = cleanUnit();
    badAbilityKey.abilities = [{ name: 'A', extra: 'nope' } as never];
    expect(findProse('faction', [badAbilityKey]).length).toBeGreaterThan(0);

    const stringPickAbility = cleanUnit();
    stringPickAbility.modelGroups.trooper.availableOptions[0].effect.abilities = ['Bare' as never];
    expect(findProse('faction', [stringPickAbility]).length).toBeGreaterThan(0);

    const badPickKey = cleanUnit();
    badPickKey.modelGroups.trooper.availableOptions[0].effect.abilities = [
      { name: 'A', extra: true } as never,
    ];
    expect(findProse('faction', [badPickKey]).length).toBeGreaterThan(0);

    const badBonusKey = cleanUnit();
    (badBonusKey.detachmentBonuses[0] as Record<string, unknown>).extra = 'x';
    expect(findProse('faction', [badBonusKey]).length).toBeGreaterThan(0);

    const weaponObjAbility = cleanUnit();
    weaponObjAbility.weapons[0].abilities = [{ name: 'Heavy' } as never];
    expect(findProse('faction', [weaponObjAbility]).length).toBeGreaterThan(0);

    const weaponLongAbility = cleanUnit();
    weaponLongAbility.weapons[0].abilities = ['x'.repeat(81)];
    expect(findProse('faction', [weaponLongAbility]).length).toBeGreaterThan(0);
  });

  it('rule 4b: validates ability.group identically on unit and pick abilities', () => {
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
      'A'.repeat(MAX_ABILITY_TEXT + 1),
      'word '.repeat(18).trim(),
      '<script>alert(1)</script>',
      '^^**Daemon**^^',
      'Line\nBreak',
      'Control\u0007Char',
    ];
    for (const group of invalidGroups) {
      expect(checkAbilityGroup(group), JSON.stringify(group)).not.toBeNull();

      const unitAbility = cleanUnit();
      unitAbility.abilities = [{ name: 'Choice', group } as never];
      expect(findProse('faction', [unitAbility]).length, JSON.stringify(group)).toBeGreaterThan(0);

      const pickAbility = cleanUnit();
      pickAbility.modelGroups.trooper.availableOptions[0].effect.abilities = [
        { name: 'Pick', group } as never,
      ];
      expect(findProse('faction', [pickAbility]).length, JSON.stringify(group)).toBeGreaterThan(0);
    }

    expect(checkAbilityGroup('Triarch Abilities')).toBeNull();
    expect(checkAbilityGroup('A'.repeat(MAX_ABILITY_TEXT))).toBeNull();

    const validUnit = cleanUnit();
    validUnit.abilities = [{ name: 'Choice', group: 'Triarch Abilities' } as never];
    validUnit.modelGroups.trooper.availableOptions[0].effect.abilities = [
      { name: 'Pick', group: 'A'.repeat(MAX_ABILITY_TEXT) } as never,
    ];
    expect(findProse('faction', [validUnit])).toEqual([]);
  });

  it('rule 5: enforces unit keys and required string id, name, faction', () => {
    const extraKey = cleanUnit() as Record<string, unknown>;
    extraKey.custom = 1;
    expect(findProse('faction', [extraKey]).length).toBeGreaterThan(0);

    for (const field of ['id', 'name', 'faction']) {
      const missing = cleanUnit() as Record<string, unknown>;
      delete missing[field];
      expect(findProse('faction', [missing]).length, field).toBeGreaterThan(0);
    }

    expect(findProse('faction', {}).length).toBeGreaterThan(0);
  });

  it('rule 6: rejects newlines and >100-char strings with whitespace, but allows long ids', () => {
    const withNewline = cleanUnit();
    withNewline.name = 'Line 1\nLine 2';
    expect(findProse('faction', [withNewline]).length).toBeGreaterThan(0);

    const longProse = cleanUnit();
    longProse.name = `${'word '.repeat(21)}end`;
    expect(findProse('faction', [longProse]).length).toBeGreaterThan(0);

    const longId = cleanUnit();
    longId.id = 'long-kebab-'.repeat(12) + 'id';
    expect(longId.id.length).toBeGreaterThan(100);
    expect(findProse('faction', [longId])).toEqual([]);
  });

  it('rule 7: validates overlays shape and rejects unknown keys', () => {
    expect(
      findProse('overlays', {
        'Blood Angels': { baseFaction: 'Space Marines', excludedBaseUnitIds: ['a', 'b'] },
      })
    ).toEqual([]);

    expect(
      findProse('overlays', {
        'Blood Angels': {
          baseFaction: 'Space Marines',
          excludedBaseUnitIds: ['a'],
          extra: 'bad',
        },
      }).length
    ).toBeGreaterThan(0);

    expect(
      findProse('overlays', { 'Blood Angels': { baseFaction: 1, excludedBaseUnitIds: [] } }).length
    ).toBeGreaterThan(0);
    expect(findProse('overlays', []).length).toBeGreaterThan(0);
  });

  it('rule 8: validates 11th faction units strictly and rejects prose/HTML/stratagem keys', () => {
    const clean11e = () => ({
      id: 'intercessor-squad',
      name: 'Intercessor Squad',
      faction: 'Space Marines',
      role: 'TROOPS',
      basePoints: 80,
      stats: {
        movement: 6,
        toughness: 4,
        save: 3,
        wounds: 2,
        leadership: 6,
        objectiveControl: 2,
      },
      options: [],
      weapons: [
        {
          id: 'bolt-rifle',
          name: 'Bolt Rifle',
          range: 24,
          attacks: 2,
          ballisticSkill: 3,
          strength: 4,
          armourPenetration: -1,
          damage: 1,
          abilities: ['Heavy'],
        },
      ],
      abilities: ['Oath of Moment', { name: 'Objective Secured', phase: ['Command'] }],
      pointTiers: [{ composition: null, points: 80 }],
      unresolvedKeywords: ['Deathwing'],
    });
    expect(findProse('faction11e', [clean11e()])).toEqual([]);

    for (const [key, val] of [
      ['invulnerableSaveCondition', 'vs ranged'],
      ['text', 'Rules wording'],
      ['when', 'Shooting phase'],
      ['target', 'One unit'],
      ['effect', 'Add 1'],
      ['secondaryEffect', 'Or add 2'],
      ['restrictions', 'Once per turn'],
    ] as const) {
      const dirty = clean11e() as Record<string, unknown>;
      dirty.stats = { ...(dirty.stats as Record<string, unknown>), [key]: val };
      expect(findProse('faction11e', [dirty]).length, key).toBeGreaterThan(0);
    }

    const withHtml = clean11e();
    withHtml.name = 'Squad <b>bold</b>';
    expect(findProse('faction11e', [withHtml]).length).toBeGreaterThan(0);

    const withUnknown = { ...clean11e(), extraField: true };
    expect(findProse('faction11e', [withUnknown]).length).toBeGreaterThan(0);
  });

  it('rule 9: validates 11th rules bundle strictly and allows cp: null', () => {
    const cleanRules = () => ({
      factions: ['Space Marines'],
      subFactions: { 'Space Marines': ['Black Templars'] },
      detachments: { 'Space Marines': ['Gladius Task Force'] },
      detachmentMeta: {
        'Space Marines': [
          {
            id: 'gladius-task-force',
            name: 'Gladius Task Force',
            dpCost: 1,
            forceDispositions: ['Standard'],
            uniqueTags: [],
            enhancements: [
              {
                id: 'honour-vehement',
                name: 'Honour Vehement',
                points: 15,
                eligibleUnitIds: ['captain'],
              },
            ],
            rules: [{ id: 'combat-doctrines', name: 'Combat Doctrines', phase: ['Command'] }],
            stratagems: [
              { id: 'armour-of-contempt', name: 'Armour of Contempt', cp: 1, turn: 'either', phase: ['Shooting'] },
              { id: 'variable-strat', name: 'Variable Strat', cp: null },
            ],
          },
        ],
      },
      coreStratagems: [{ id: 'command-re-roll', name: 'Command Re-roll', cp: 1, turn: 'either' }],
      allyOptions11e: {
        'Space Marines': [
          {
            id: 'test-ally',
            name: 'Test Ally',
            sourceFactions: ['imperial-agents'],
            detachments: [],
            units: [{ targetFaction: 'imperial-agents', targetId: 'inquisitor' }],
            cannotBeWarlord: true,
            cannotTakeEnhancements: true,
            exclusive: false,
          },
        ],
      },
      armyFactionKeywords: {
        'Space Marines': ['Adeptus Astartes'],
      },
      chapterOverlays: {
        'Black Templars': { baseFaction: 'Space Marines', excludedBaseUnitIds: ['librarian'] },
      },
    });
    expect(findProse('rules11e', cleanRules())).toEqual([]);

    for (const badKey of ['text', 'when', 'target', 'effect', 'secondaryEffect', 'restrictions', 'description']) {
      const dirty = cleanRules();
      (dirty.detachmentMeta['Space Marines'][0].stratagems[0] as Record<string, unknown>)[badKey] = 'Prose';
      expect(findProse('rules11e', dirty).length, badKey).toBeGreaterThan(0);
    }

    const badEnh = cleanRules();
    (badEnh.detachmentMeta['Space Marines'][0].enhancements[0] as Record<string, unknown>).description = 'Prose';
    expect(findProse('rules11e', badEnh).length).toBeGreaterThan(0);

    const badHtml = cleanRules();
    badHtml.factions = ['<span>Space Marines</span>'];
    expect(findProse('rules11e', badHtml).length).toBeGreaterThan(0);
  });

  it('caps violations at MAX_VIOLATIONS', () => {
    const units = Array.from({ length: 30 }, (_, i) => {
      const u = cleanUnit();
      u.id = `u-${i}`;
      (u.stats as Record<string, unknown>).invulnerableSaveCondition = 'x';
      return u;
    });
    expect(findProse('faction', units)).toHaveLength(MAX_VIOLATIONS);
  });
});

describe('isCanonicalJson', () => {
  const sample = [{ id: 'a', name: 'A' }];
  const canonicalText = JSON.stringify(sample, null, 2) + '\n';

  it('accepts canonical UTF-8 JSON', () => {
    const result = isCanonicalJson(Buffer.from(canonicalText, 'utf8'));
    expect(result).toEqual({ ok: true, value: sample });
  });

  it('rejects BOM, CRLF, UTF-16LE/BE, NUL, tab indent, minified, missing newline, and bad UTF-8', () => {
    // UTF-8 BOM
    expect(
      isCanonicalJson(
        Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(canonicalText, 'utf8')])
      ).ok
    ).toBe(false);
    // CRLF
    expect(isCanonicalJson(Buffer.from(canonicalText.replace(/\n/g, '\r\n'), 'utf8')).ok).toBe(
      false
    );
    // UTF-16LE with and without BOM
    expect(
      isCanonicalJson(
        Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(canonicalText, 'utf16le')])
      ).ok
    ).toBe(false);
    expect(isCanonicalJson(Buffer.from(canonicalText, 'utf16le')).ok).toBe(false);
    // UTF-16BE with BOM
    const le = Buffer.from(canonicalText, 'utf16le');
    const be = Buffer.alloc(le.length);
    for (let i = 0; i < le.length; i += 2) {
      be[i] = le[i + 1];
      be[i + 1] = le[i];
    }
    expect(isCanonicalJson(Buffer.concat([Buffer.from([0xfe, 0xff]), be])).ok).toBe(false);
    // NUL byte
    expect(isCanonicalJson(Buffer.from(canonicalText + '\0', 'utf8')).ok).toBe(false);
    // Tab indented
    expect(isCanonicalJson(Buffer.from(JSON.stringify(sample, null, '\t') + '\n', 'utf8')).ok).toBe(
      false
    );
    // Minified
    expect(isCanonicalJson(Buffer.from(JSON.stringify(sample) + '\n', 'utf8')).ok).toBe(false);
    // Missing trailing newline
    expect(isCanonicalJson(Buffer.from(JSON.stringify(sample, null, 2), 'utf8')).ok).toBe(false);
    // Invalid UTF-8
    expect(isCanonicalJson(Buffer.from([0xff, 0xfe, 0xfd])).ok).toBe(false);
    // Invalid JSON
    expect(isCanonicalJson(Buffer.from('{not json}\n', 'utf8')).ok).toBe(false);
  });
});
