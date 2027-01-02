import { describe, expect, it } from 'vitest';
import type { Army, DetachmentMeta, Unit } from '../types/army';
import { DATAPACK_FORMAT, DATAPACK_SCHEMA_VERSION, type DataPack } from '../types/dataPack';
import { serializeArmy } from './armyIO';
import { getBattleModeRules } from './battleModeRules';
import {
  applyDataPackToDetachmentMeta,
  applyDataPackToUnit,
  isSafeKey,
  MAX_DATAPACK_JSON_LENGTH,
  parseDataPackJson,
  summarizeDataPack,
} from './dataPackImport';
import { toStoredArmy } from './storedArmyHydration';

const makeUnit = (extra: Partial<Unit> = {}): Unit => ({
  id: 'inst-1',
  datasheetId: 'ds-alpha',
  roster: 'Test Faction',
  name: 'Alpha Squad',
  faction: 'Test Faction',
  role: 'TROOPS',
  basePoints: 100,
  totalPoints: 100,
  stats: {
    movement: 6,
    toughness: 4,
    save: 3,
    wounds: 2,
    leadership: 6,
    objectiveControl: 2,
    invulnerableSave: 5,
  },
  options: [],
  weapons: [
    {
      id: 'w-1',
      name: 'Pulse Carbine',
      range: 18,
      attacks: 2,
      ballisticSkill: 3,
      strength: 4,
      armourPenetration: 0,
      damage: 1,
      abilities: [],
      detachmentBonuses: [{ validationKeys: ['Det A'], name: 'Steady Fire', phase: ['Shooting'] }],
    },
  ],
  abilities: ['Bare Rule', { name: 'Named Rule', phase: ['Command'] }],
  detachmentBonuses: [{ validationKeys: ['Det A'], name: 'Hold Line', phase: ['Fight'] }],
  ...extra,
});

const makeMeta = (extra: Partial<DetachmentMeta> = {}): DetachmentMeta => ({
  id: 'det-alpha',
  name: 'Alpha Vanguard',
  dpCost: 1,
  forceDispositions: [],
  uniqueTags: [],
  rules: [{ id: 'r-1', name: 'First Rule', phase: ['Command'] }],
  enhancements: [{ id: 'e-1', name: 'Signet', points: 15 }],
  stratagems: [{ id: 's-1', name: 'Brace', cp: 1, turn: 'opponent', phase: ['Shooting'] }],
  ...extra,
});

const makeValidPack = (edition: '10th' | '11th'): DataPack => ({
  format: DATAPACK_FORMAT,
  schemaVersion: DATAPACK_SCHEMA_VERSION,
  edition,
  label: `Custom ${edition}`,
  exportedAt: '2027-01-02T12:00:00Z',
  units: {
    'ds-alpha': {
      abilities: {
        'Bare Rule': 'Synthetic bare rule description.',
        'Named Rule': 'Synthetic named rule description.',
      },
      detachmentBonuses: {
        'Hold Line': 'Synthetic unit bonus description.',
        'Steady Fire': 'Synthetic weapon bonus description.',
      },
      invulnerableSaveCondition: 'Against ranged attacks only.',
    },
  },
  detachments: {
    'det-alpha': {
      rules: { 'r-1': 'Synthetic detachment rule text.' },
      enhancements: { 'e-1': 'Synthetic enhancement text.' },
      stratagems: {
        's-1': {
          when: 'Synthetic when text.',
          target: 'Synthetic target text.',
          effect: 'Synthetic effect text.',
          secondaryEffect: 'Synthetic secondary text.',
          restrictions: 'Synthetic restriction text.',
        },
      },
    },
  },
});

describe('parseDataPackJson', () => {
  it('accepts valid 10th and 11th packs and summarizes them', () => {
    for (const edition of ['10th', '11th'] as const) {
      const pack = makeValidPack(edition);
      const result = parseDataPackJson(JSON.stringify(pack));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.pack).toEqual(pack);
        expect(summarizeDataPack(edition, result.pack)).toEqual({
          edition,
          installed: true,
          label: `Custom ${edition}`,
          exportedAt: '2027-01-02T12:00:00Z',
          unitCount: 1,
          detachmentCount: 1,
        });
      }
    }
    expect(summarizeDataPack('10th', null)).toEqual({
      edition: '10th',
      installed: false,
      unitCount: 0,
      detachmentCount: 0,
    });
  });

  it('rejects empty, malformed, non-object, array, and oversized inputs', () => {
    for (const raw of ['', '   ', '{bad', '[]', 'null', '42', '"hello"', 'true']) {
      expect(parseDataPackJson(raw).ok).toBe(false);
    }
    const oversized = ' '.repeat(MAX_DATAPACK_JSON_LENGTH + 1);
    const res = parseDataPackJson(oversized);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('20,000,000');
  });

  it('rejects wrong format, unsupported schemaVersion, and invalid edition', () => {
    const base = makeValidPack('10th');
    expect(parseDataPackJson(JSON.stringify({ ...base, format: 'other' })).ok).toBe(false);
    expect(parseDataPackJson(JSON.stringify({ ...base, schemaVersion: 0 })).ok).toBe(false);
    expect(parseDataPackJson(JSON.stringify({ ...base, schemaVersion: 2 })).ok).toBe(false);
    expect(parseDataPackJson(JSON.stringify({ ...base, schemaVersion: 1.5 })).ok).toBe(false);
    expect(parseDataPackJson(JSON.stringify({ ...base, schemaVersion: '1' })).ok).toBe(false);
    expect(parseDataPackJson(JSON.stringify({ ...base, edition: '9th' })).ok).toBe(false);
    expect(parseDataPackJson(JSON.stringify({ ...base, edition: null })).ok).toBe(false);
  });

  it('rejects __proto__, constructor, and prototype keys at every depth', () => {
    expect(isSafeKey('__proto__')).toBe(false);
    expect(isSafeKey('constructor')).toBe(false);
    expect(isSafeKey('prototype')).toBe(false);
    expect(isSafeKey('valid-key')).toBe(true);

    const payloads = [
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","__proto__":{"polluted":true}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","constructor":{}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","prototype":{}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","units":{"__proto__":{}}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","units":{"u1":{"abilities":{"constructor":"x"}}}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","units":{"u1":{"detachmentBonuses":{"prototype":"x"}}}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","detachments":{"prototype":{}}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","detachments":{"d1":{"rules":{"__proto__":"x"}}}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","detachments":{"d1":{"enhancements":{"constructor":"x"}}}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","detachments":{"d1":{"stratagems":{"__proto__":{}}}}}`,
      `{"format":"${DATAPACK_FORMAT}","schemaVersion":1,"edition":"10th","detachments":{"d1":{"stratagems":{"s1":{"prototype":"x"}}}}}`,
    ];
    for (const raw of payloads) {
      const res = parseDataPackJson(raw);
      expect(res.ok).toBe(false);
    }
  });

  it('rejects non-string prose values cleanly', () => {
    const base = makeValidPack('11th');
    expect(parseDataPackJson(JSON.stringify({ ...base, label: 123 })).ok).toBe(false);
    expect(parseDataPackJson(JSON.stringify({ ...base, exportedAt: [] })).ok).toBe(false);
    expect(
      parseDataPackJson(
        JSON.stringify({ ...base, units: { u1: { invulnerableSaveCondition: 42 } } })
      ).ok
    ).toBe(false);
    expect(
      parseDataPackJson(JSON.stringify({ ...base, units: { u1: { abilities: { A: 5 } } } })).ok
    ).toBe(false);
    expect(
      parseDataPackJson(
        JSON.stringify({ ...base, units: { u1: { detachmentBonuses: { B: true } } } })
      ).ok
    ).toBe(false);
    expect(
      parseDataPackJson(JSON.stringify({ ...base, detachments: { d1: { rules: { R: null } } } })).ok
    ).toBe(false);
    expect(
      parseDataPackJson(
        JSON.stringify({ ...base, detachments: { d1: { enhancements: { E: {} } } } })
      ).ok
    ).toBe(false);
    expect(
      parseDataPackJson(
        JSON.stringify({
          ...base,
          detachments: { d1: { stratagems: { S: { effect: ['bad'] } } } },
        })
      ).ok
    ).toBe(false);
  });

  it('rejects excessively nested JSON safely without throwing', () => {
    const deep = '{"a":'.repeat(40) + '1' + '}'.repeat(40);
    expect(parseDataPackJson(deep).ok).toBe(false);
  });
});

describe('applyDataPackToUnit', () => {
  it('enriches unit abilities, bonuses, weapons, and invuln condition without mutating input', () => {
    const unit = makeUnit();
    Object.freeze(unit);
    Object.freeze(unit.stats);
    Object.freeze(unit.abilities);
    Object.freeze(unit.weapons);

    const enriched = applyDataPackToUnit(unit, makeValidPack('11th'));
    expect(enriched).not.toBe(unit);
    expect(enriched.abilities).toEqual([
      { name: 'Bare Rule', description: 'Synthetic bare rule description.' },
      { name: 'Named Rule', phase: ['Command'], description: 'Synthetic named rule description.' },
    ]);
    expect(enriched.detachmentBonuses?.[0].description).toBe('Synthetic unit bonus description.');
    expect(enriched.weapons[0].detachmentBonuses?.[0].description).toBe(
      'Synthetic weapon bonus description.'
    );
    expect(enriched.stats.invulnerableSaveCondition).toBe('Against ranged attacks only.');
    // Original stays prose-free.
    expect(unit.abilities[0]).toBe('Bare Rule');
    expect(unit.stats.invulnerableSaveCondition).toBeUndefined();
  });

  it('falls back to roster:id, skips missingDatasheet stubs, and preserves existing prose', () => {
    const pack: DataPack = {
      format: DATAPACK_FORMAT,
      schemaVersion: DATAPACK_SCHEMA_VERSION,
      edition: '10th',
      units: {
        'Test Faction:ds-beta': {
          abilities: {
            Alpha: 'Overlay alpha text.',
            Beta: 'Overlay beta text.',
          },
        },
      },
    };
    const unit = makeUnit({
      datasheetId: 'ds-beta',
      roster: 'Test Faction',
      abilities: [{ name: 'Alpha', description: 'Existing prose.' }, { name: 'Beta' }],
    });
    const enriched = applyDataPackToUnit(unit, pack);
    expect(enriched.abilities).toEqual([
      { name: 'Alpha', description: 'Existing prose.' },
      { name: 'Beta', description: 'Overlay beta text.' },
    ]);

    const stub = makeUnit({ missingDatasheet: true, datasheetId: 'ds-alpha' });
    expect(applyDataPackToUnit(stub, makeValidPack('10th'))).toBe(stub);
    expect(applyDataPackToUnit(unit, null)).toBe(unit);
  });

  it('enriches Battle Mode rules when passed a Data Pack and stays prose-free without one', () => {
    const army: Army = {
      id: 'army-1',
      armyName: 'Test Army',
      edition: '10th',
      faction: 'Test Faction',
      detachment: 'Det A',
      points: 1000,
      characters: [],
      battleline: [makeUnit()],
      dedicatedTransports: [],
      otherDatasheets: [],
      alliedUnits: [],
    };
    const plain = getBattleModeRules(army, 'All', undefined, null);
    expect(plain.forPhase.find((r) => r.ruleName === 'Named Rule')?.description).toBeUndefined();

    const enriched = getBattleModeRules(army, 'All', undefined, makeValidPack('10th'));
    expect(enriched.forPhase.find((r) => r.ruleName === 'Named Rule')?.description).toBe(
      'Synthetic named rule description.'
    );
  });

  it('guarantees toStoredArmy and serializeArmy emit zero prose even for enriched units', () => {
    const pack = makeValidPack('10th');
    const enrichedUnit = applyDataPackToUnit(makeUnit(), pack);
    const army: Army = {
      id: 'army-1',
      armyName: 'Prose Free Check',
      edition: '10th',
      faction: 'Test Faction',
      detachment: 'Det A',
      points: 1000,
      characters: [],
      battleline: [enrichedUnit],
      dedicatedTransports: [],
      otherDatasheets: [],
      alliedUnits: [],
    };
    const storedText = JSON.stringify(toStoredArmy(army));
    const exportedText = serializeArmy(army);
    for (const marker of [
      'Synthetic bare rule description.',
      'Synthetic named rule description.',
      'Synthetic unit bonus description.',
      'Synthetic weapon bonus description.',
      'Against ranged attacks only.',
    ]) {
      expect(storedText).not.toContain(marker);
      expect(exportedText).not.toContain(marker);
    }
  });
});

describe('applyDataPackToDetachmentMeta', () => {
  it('matches by id or normalized name and enriches rules, enhancements, and stratagems immutably', () => {
    const meta = makeMeta();
    Object.freeze(meta);
    Object.freeze(meta.enhancements);

    const byId = applyDataPackToDetachmentMeta(meta, makeValidPack('11th'));
    expect(byId).not.toBe(meta);
    expect(byId.rules?.[0].description).toBe('Synthetic detachment rule text.');
    expect(byId.enhancements[0].description).toBe('Synthetic enhancement text.');
    expect(byId.stratagems?.[0].effect).toBe('Synthetic effect text.');
    expect(byId.stratagems?.[0].restrictions).toBe('Synthetic restriction text.');
    expect(meta.rules?.[0].description).toBeUndefined();

    const byNamePack: DataPack = {
      format: DATAPACK_FORMAT,
      schemaVersion: DATAPACK_SCHEMA_VERSION,
      edition: '11th',
      detachments: {
        '  alpha vanguard  ': {
          rules: { 'FIRST RULE': 'Matched normalized rule.' },
        },
      },
    };
    const byName = applyDataPackToDetachmentMeta(meta, byNamePack);
    expect(byName.rules?.[0].description).toBe('Matched normalized rule.');

    const unmatched = makeMeta({ id: 'other', name: 'Other' });
    expect(applyDataPackToDetachmentMeta(unmatched, makeValidPack('11th'))).toBe(unmatched);
  });
});
