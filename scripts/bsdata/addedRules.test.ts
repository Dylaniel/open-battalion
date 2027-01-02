import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AddedRuleRow, RemovedRuleRow, RuleValueOverride } from './addedRules';

const extraAdded: AddedRuleRow[] = [];
const extraRemoved: RemovedRuleRow[] = [];
vi.mock('./addedRules', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./addedRules')>();
  return {
    ...actual,
    get ADDED_RULES(): readonly AddedRuleRow[] {
      return [...actual.ADDED_RULES, ...extraAdded];
    },
    get REMOVED_RULES(): readonly RemovedRuleRow[] {
      return [...actual.REMOVED_RULES, ...extraRemoved];
    },
    resolveAddedRules: (
      index: Parameters<typeof actual.resolveAddedRules>[0],
      datasheetId: Parameters<typeof actual.resolveAddedRules>[1],
      table?: Parameters<typeof actual.resolveAddedRules>[2],
      catalogueFile?: Parameters<typeof actual.resolveAddedRules>[3]
    ) => actual.resolveAddedRules(index, datasheetId, table ?? [...actual.ADDED_RULES, ...extraAdded], catalogueFile),
  };
});

import {
  addedRuleKey,
  applyRuleNameModifiers,
  normaliseRuleName,
  removedRuleKey,
  resolveAddedRules,
  stripAbilityMarkup,
  unusedAddedRules,
  unusedRemovedRules,
  unusedRuleValueOverrides,
} from './addedRules';
import { abilityContextFor, keptCandidates, recordAbilities, surveyAbilities } from './abilities';
import type { Candidate } from './abilities';
import { newDiagnostics } from './common';
import type { SourceIndex, XmlNode } from './common';

afterEach(() => {
  extraAdded.length = 0;
  extraRemoved.length = 0;
});

const emptyScene = (catalogueId = 'cat-a') => ({
  catalogueId,
  path: [{ ids: ['ds-1'], categories: [], addedCategories: [], type: 'unit', isEntry: true }],
  forces: { ids: new Set<string>(['f-1']), chosen: 'f-1' },
});

const modNode = (attrs: Record<string, string>, extra: XmlNode = {}): XmlNode => ({
  ...Object.fromEntries(Object.entries(attrs).map(([k, v]) => ['@_' + k, v])),
  ...extra,
});

const linkWithMods = (id: string, modifiers: XmlNode[]): XmlNode => ({
  '@_id': id,
  '@_type': 'rule',
  '@_targetId': 'r-1',
  modifiers: { modifier: modifiers },
});

describe('normaliseRuleName', () => {
  it('converts bracketed Aura and Psychic tags to parentheses and leaves other tags alone', () => {
    expect(normaliseRuleName('Echo Pulse [Aura]')).toBe('Echo Pulse (Aura)');
    expect(normaliseRuleName('Mind Spark [Psychic]')).toBe('Mind Spark (Psychic)');
    expect(normaliseRuleName('Void Hymn [Aura, Psychic]')).toBe('Void Hymn (Aura, Psychic)');
    expect(normaliseRuleName('Star Hymn [Psychic, Aura]')).toBe('Star Hymn (Psychic, Aura)');
    expect(normaliseRuleName('Old Scout [Legends]')).toBe('Old Scout [Legends]');
    expect(normaliseRuleName('Lucky Banner [Totem]')).toBe('Lucky Banner [Totem]');
    expect(normaliseRuleName('Plain Name')).toBe('Plain Name');
    expect(normaliseRuleName('Echo Pulse:')).toBe('Echo Pulse');
    expect(normaliseRuleName('Echo Pulse:  ')).toBe('Echo Pulse');
    expect(normaliseRuleName('  Echo Pulse  ')).toBe('Echo Pulse');
    expect(normaliseRuleName('Damaged: 1-6 wounds remaining')).toBe('Damaged: 1-6 wounds remaining');
  });
});

describe('stripAbilityMarkup', () => {
  it('removes BSData emphasis markup while preserving placeholders, bullets, and single asterisks', () => {
    expect(stripAbilityMarkup('^^**Fortifications**^^ and **^^Transport^^**')).toBe(
      'Fortifications and Transport'
    );
    expect(stripAbilityMarkup('[^^Lethal Hits^^] vs ^**Vehicle**')).toBe(
      '[Lethal Hits] vs Vehicle'
    );
    expect(stripAbilityMarkup('Select <FACTION> unit.\n■ First item\n*Note text')).toBe(
      'Select <FACTION> unit.\n■ First item\n*Note text'
    );
  });
});

describe('applyRuleNameModifiers', () => {
  it('applies append with default space, non-breaking space, and explicit join', () => {
    const def = applyRuleNameModifiers(
      'Pulse Blast',
      linkWithMods('l-1', [modNode({ type: 'append', field: 'name', value: 'D3' })]),
      emptyScene(),
      []
    );
    expect(def.displayName).toBe('Pulse Blast D3');
    expect(def.valued).toBe(true);
    expect(def.unknownConditions).toEqual([]);

    const nbsp = applyRuleNameModifiers(
      'Pulse Shield',
      linkWithMods('l-2', [modNode({ type: 'append', field: 'name', value: '5+', join: '\u00a0' })]),
      emptyScene(),
      []
    );
    expect(nbsp.displayName).toBe('Pulse Shield 5+');
    expect(nbsp.valued).toBe(true);
  });

  it('applies set modifiers without marking the candidate as valued', () => {
    const res = applyRuleNameModifiers(
      'Old Engine',
      linkWithMods('l-3', [modNode({ type: 'set', field: 'name', value: 'New Engine' })]),
      emptyScene(),
      []
    );
    expect(res.displayName).toBe('New Engine');
    expect(res.valued).toBe(false);
  });

  it('evaluates conditional modifiers and skips unknown conditions while reporting them', () => {
    const condTrue = modNode(
      { type: 'append', field: 'name', value: 'D6' },
      {
        conditions: {
          condition: [{ '@_type': 'instanceOf', '@_scope': 'primary-catalogue', '@_childId': 'cat-a' }],
        },
      }
    );
    const condFalse = modNode(
      { type: 'append', field: 'name', value: 'D3' },
      {
        conditions: {
          condition: [{ '@_type': 'instanceOf', '@_scope': 'primary-catalogue', '@_childId': 'cat-b' }],
        },
      }
    );
    const applied = applyRuleNameModifiers('Burst Core', linkWithMods('l-4', [condTrue, condFalse]), emptyScene('cat-a'), []);
    expect(applied.displayName).toBe('Burst Core D6');
    expect(applied.valued).toBe(true);
    expect(applied.unknownConditions).toEqual([]);

    const condUnknown = modNode(
      { type: 'append', field: 'name', value: '4+' },
      {
        conditions: {
          condition: [{ '@_type': 'atLeast', '@_scope': 'parent', '@_field': 'selections', '@_value': '1', '@_childId': 'opt-x' }],
        },
      }
    );
    const skipped = applyRuleNameModifiers('Ward Field', linkWithMods('l-5', [condUnknown]), emptyScene('cat-a'), []);
    expect(skipped.displayName).toBe('Ward Field');
    expect(skipped.valued).toBe(false);
    expect(skipped.unknownConditions).toHaveLength(1);
  });

  it('applies overrides and reports unused override link ids', () => {
    const overrides: RuleValueOverride[] = [
      { linkId: 'l-val', value: '6"', reason: 'test value override' },
      { linkId: 'l-full', displayName: 'Signal Call (Officer only)', reason: 'test full override' },
      { linkId: 'l-unused', value: '1', reason: 'not hit' },
    ];
    const used = new Set<string>();
    const v = applyRuleNameModifiers(
      'Vanguard',
      linkWithMods('l-val', [modNode({ type: 'set', field: 'name', value: '6"' })]),
      emptyScene(),
      overrides,
      used
    );
    expect(v.displayName).toBe('Vanguard 6"');
    expect(v.valued).toBe(true);

    const f = applyRuleNameModifiers('Signal Call', linkWithMods('l-full', []), emptyScene(), overrides, used);
    expect(f.displayName).toBe('Signal Call (Officer only)');
    expect(f.valued).toBe(false);

    expect(unusedRuleValueOverrides(used, overrides)).toEqual(['l-unused']);
  });

  it('reports unsupported modifier types without applying them', () => {
    const res = applyRuleNameModifiers(
      'Signal Beacon',
      linkWithMods('l-unsup', [
        modNode({ type: 'increment', field: 'name', value: '1' }),
        modNode({ type: 'unset', field: 'name', value: '2' }),
      ]),
      emptyScene(),
      []
    );
    expect(res.displayName).toBe('Signal Beacon');
    expect(res.valued).toBe(false);
    expect(res.unsupportedTypes).toEqual(['increment', 'unset']);
  });

  it('does not mark ruleValueOverridesMet when the link is hidden or excluded', () => {
    const coreRule: XmlNode = { '@_id': 'r-ovr', '@_name': 'Burst Pulse', description: 'Synthetic pulse wording.' };
    const hiddenLink: XmlNode = {
      '@_id': 'l-hidden',
      '@_type': 'rule',
      '@_targetId': 'r-ovr',
      '@_hidden': 'true',
    };
    const explainingLink: XmlNode = {
      '@_id': 'l-expl',
      '@_type': 'rule',
      '@_targetId': 'r-ovr',
    };
    const sheet: XmlNode = {
      '@_id': 'ds-ovr',
      '@_name': 'Synthetic Squad',
      '@_type': 'unit',
      infoLinks: { infoLink: [hiddenLink, explainingLink] },
    };
    const idx: SourceIndex = {
      byId: new Map([
        ['ds-ovr', { node: sheet, file: 'a.cat' }],
        ['r-ovr', { node: coreRule, file: 'a.cat' }],
      ]),
      catalogues: new Map([['a.cat', { file: 'a.cat', name: 'A', root: { '@_id': 'cat-a' } }]]),
      ptsTypeId: 'pts',
    };
    const overrides: RuleValueOverride[] = [
      { linkId: 'l-hidden', value: 'D3', reason: 'hidden link test' },
      { linkId: 'l-expl', value: 'D6', reason: 'explaining link test' },
    ];
    const ctx = {
      ...abilityContextFor(idx, 'a.cat', 'a.cat', ['a.cat'], []),
      explainingLinks: new Set(['l-expl']),
      ruleValueOverrides: overrides,
    };
    const diagnostics = newDiagnostics();
    const out = recordAbilities(idx, sheet, ctx, diagnostics, 'A / Synthetic Squad').abilities;
    expect(out).toEqual([]);
    expect(Array.from(diagnostics.ruleValueOverridesMet)).toEqual([]);
    expect(unusedRuleValueOverrides(diagnostics.ruleValueOverridesMet, overrides)).toEqual(['l-hidden', 'l-expl']);
  });
});

describe('keptCandidates dedupe preferring valued names', () => {
  const base = (overrides: Partial<Candidate>): Candidate => ({
    name: 'Ward Save',
    description: 'Some generic wording.',
    via: { infoGroup: false, inlineRule: false, ruleLink: true, rootLink: false, depth: 0 },
    ...overrides,
  });

  it('replaces an unvalued entry with a valued one for the same base name', () => {
    const out = keptCandidates([
      base({ description: 'Bare profile wording.' }),
      base({ displayName: 'Ward Save 5+', valued: true, description: 'Core rule wording.' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].displayName).toBe('Ward Save 5+');
  });

  it('keeps the valued entry when an unvalued duplicate appears after it', () => {
    const out = keptCandidates([
      base({ displayName: 'Ward Save 5+', valued: true }),
      base({ description: 'Another bare wording.' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].displayName).toBe('Ward Save 5+');
  });

  it('prefers an Abilities profile literally named with a value over a bare rule of the same base name', () => {
    const out = keptCandidates([
      base({ name: 'Ward Save 5+', description: 'Profile with value in its name.' }),
      base({ name: 'Ward Save', description: 'Bare rule wording.' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe('Ward Save 5+');
  });

  it('keeps two entries with distinct values under the same base name', () => {
    const out = keptCandidates([
      base({ name: 'Vanguard 9"', description: 'Generic vanguard.' }),
      base({ name: 'Vanguard 5"', description: 'Generic vanguard.' }),
    ]);
    expect(out.map((c) => c.name)).toEqual(['Vanguard 9"', 'Vanguard 5"']);
  });

  it('keeps two entries of one base name when two distinct models carry different texts', () => {
    const out = keptCandidates([
      base({ owner: 'model-a', description: 'Alpha has a 4+ ward.' }),
      base({ owner: 'model-b', description: 'Beta has a 5+ ward.' }),
    ]);
    expect(out).toHaveLength(2);
  });
});

describe('added and removed rule helpers', () => {
  const ruleNode: XmlNode = { '@_id': 'r-test', '@_name': 'Storm Pulse', description: 'Fictional pulse text.' };
  const profileNode: XmlNode = {
    '@_id': 'p-test',
    '@_name': 'Relay Node',
    '@_typeName': 'Abilities',
    characteristics: { characteristic: [{ '@_name': 'Description', '#text': 'Fictional relay text.' }] },
  };
  const index: SourceIndex = {
    byId: new Map([
      ['r-test', { node: ruleNode, file: 'a.cat' }],
      ['p-test', { node: profileNode, file: 'a.cat' }],
    ]),
    catalogues: new Map([['a.cat', { file: 'a.cat', name: 'A', root: { '@_id': 'cat-a' } }]]),
    ptsTypeId: 'pts',
  };

  it('resolves added rule and profile rows with value, suffix, and catalogue scoping, and flags unused rows', () => {
    const rows: AddedRuleRow[] = [
      { datasheetId: 'ds-1', ruleId: 'r-test', value: 'D3', suffix: ' (Leader only)', reason: 'test' },
      { datasheetId: 'ds-1', catalogueFile: 'a.cat', profileId: 'p-test', reason: 'test profile' },
      { datasheetId: 'ds-1', catalogueFile: 'b.cat', profileId: 'p-test', reason: 'other catalogue' },
      { datasheetId: 'ds-other', ruleId: 'r-test', reason: 'unused' },
    ];
    const resolved = resolveAddedRules(index, 'ds-1', rows, 'a.cat');
    expect(resolved.map((r) => ({ name: r.name, displayName: r.displayName, valued: r.valued }))).toEqual([
      { name: 'Storm Pulse', displayName: 'Storm Pulse D3 (Leader only)', valued: true },
      { name: 'Relay Node', displayName: 'Relay Node', valued: false },
    ]);
    const used = new Set(resolved.map((r) => addedRuleKey(r.row)));
    expect(unusedAddedRules(used, rows)).toHaveLength(2);
    expect(unusedAddedRules(used, rows)[0]).toContain('ds-1|b.cat|p-test');
    expect(unusedAddedRules(used, rows)[1]).toContain('ds-other||r-test');
  });

  it('flags unused removed rule rows', () => {
    const rows: RemovedRuleRow[] = [
      { datasheetId: 'ds-1', name: 'Old Rule', reason: 'gone' },
      { datasheetId: 'ds-2', name: 'Other Rule', reason: 'never hit' },
    ];
    const used = new Set([removedRuleKey(rows[0])]);
    expect(unusedRemovedRules(used, rows)).toHaveLength(1);
    expect(unusedRemovedRules(used, rows)[0]).toContain('ds-2|Other Rule');
  });

  it('keeps base names in recordAbilities diagnostics so valued rules are not reported as left out', () => {
    const sheet: XmlNode = {
      '@_id': 'ds-diag',
      '@_name': 'Test Walker',
      '@_type': 'unit',
      infoLinks: {
        infoLink: [linkWithMods('l-d', [modNode({ type: 'append', field: 'name', value: 'D3' })])],
      },
    };
    const coreRule: XmlNode = { '@_id': 'r-1', '@_name': 'Explode Pulse', description: 'Generic pulse text.' };
    const idx: SourceIndex = {
      byId: new Map([
        ['ds-diag', { node: sheet, file: 'a.cat' }],
        ['r-1', { node: coreRule, file: 'a.cat' }],
      ]),
      catalogues: new Map([['a.cat', { file: 'a.cat', name: 'A', root: { '@_id': 'cat-a' } }]]),
      ptsTypeId: 'pts',
    };
    const ctx = abilityContextFor(idx, 'a.cat', 'a.cat', ['a.cat'], []);
    const diagnostics = newDiagnostics();
    const res = recordAbilities(idx, sheet, ctx, diagnostics, 'A / Test Walker');
    expect(res.abilities).toEqual([{ name: 'Explode Pulse D3', description: 'Generic pulse text.' }]);
    expect(diagnostics.abilitiesLeftOut.size).toBe(0);
    // Also ensure recordAbilities returns the valued display name.
    expect(recordAbilities(idx, sheet, ctx, newDiagnostics(), 'A / Test Walker').abilities[0].name).toBe('Explode Pulse D3');
  });

  it('excludes rules matching a synthetic REMOVED_RULES row and records diagnostics', () => {
    const removedRow: RemovedRuleRow = {
      datasheetId: 'ds-rem',
      name: 'Phantom Aura',
      reason: 'synthetic removal test',
    };
    extraRemoved.push(removedRow);
    const keepRule: XmlNode = { '@_id': 'r-keep', '@_name': 'Steady Ward', description: 'Synthetic keep wording.' };
    const dropRule: XmlNode = { '@_id': 'r-drop', '@_name': 'Phantom Aura', description: 'Synthetic drop wording.' };
    const sheet: XmlNode = {
      '@_id': 'ds-rem',
      '@_name': 'Synthetic Cruiser',
      '@_type': 'unit',
      infoLinks: {
        infoLink: [
          { '@_id': 'l-keep', '@_type': 'rule', '@_targetId': 'r-keep' },
          { '@_id': 'l-drop', '@_type': 'rule', '@_targetId': 'r-drop' },
        ],
      },
    };
    const idx: SourceIndex = {
      byId: new Map([
        ['ds-rem', { node: sheet, file: 'a.cat' }],
        ['r-keep', { node: keepRule, file: 'a.cat' }],
        ['r-drop', { node: dropRule, file: 'a.cat' }],
      ]),
      catalogues: new Map([['a.cat', { file: 'a.cat', name: 'A', root: { '@_id': 'cat-a' } }]]),
      ptsTypeId: 'pts',
    };
    const ctx = abilityContextFor(idx, 'a.cat', 'a.cat', ['a.cat'], []);
    const diagnostics = newDiagnostics();
    const surveyed = surveyAbilities(idx, sheet, ctx, diagnostics);
    expect(surveyed.abilities.map((a) => a.name)).toEqual(['Steady Ward']);
    expect(diagnostics.removedRulesMet.has(removedRuleKey(removedRow))).toBe(true);
    const recordedDiag = newDiagnostics();
    const recorded = recordAbilities(idx, sheet, ctx, recordedDiag, 'A / Synthetic Cruiser');
    expect(recorded.abilities.map((a) => a.name)).toEqual(['Steady Ward']);
    expect(recordedDiag.abilitiesLeftOut.get('removed-by-table')?.has('A / Synthetic Cruiser | Phantom Aura')).toBe(true);
  });

  it('records addedRuleProblems when target is missing or BSData already provides the rule', () => {
    const missingRow: AddedRuleRow = {
      datasheetId: 'ds-prob',
      ruleId: 'r-nonexistent',
      reason: 'synthetic missing target',
    };
    const dupRow: AddedRuleRow = {
      datasheetId: 'ds-prob',
      ruleId: 'r-present',
      reason: 'synthetic already provided',
    };
    extraAdded.push(missingRow, dupRow);
    const presentRule: XmlNode = { '@_id': 'r-present', '@_name': 'Echo Shell', description: 'Synthetic shell wording.' };
    const sheet: XmlNode = {
      '@_id': 'ds-prob',
      '@_name': 'Synthetic Tank',
      '@_type': 'unit',
      infoLinks: {
        infoLink: [{ '@_id': 'l-present', '@_type': 'rule', '@_targetId': 'r-present' }],
      },
    };
    const idx: SourceIndex = {
      byId: new Map([
        ['ds-prob', { node: sheet, file: 'a.cat' }],
        ['r-present', { node: presentRule, file: 'a.cat' }],
      ]),
      catalogues: new Map([['a.cat', { file: 'a.cat', name: 'A', root: { '@_id': 'cat-a' } }]]),
      ptsTypeId: 'pts',
    };
    const ctx = abilityContextFor(idx, 'a.cat', 'a.cat', ['a.cat'], []);
    const diagnostics = newDiagnostics();
    surveyAbilities(idx, sheet, ctx, diagnostics);
    expect(Array.from(diagnostics.addedRuleProblems)).toEqual([
      addedRuleKey(missingRow) + ': target rule/profile not found',
      addedRuleKey(dupRow) + ': BSData already provides Echo Shell',
    ]);
    expect(diagnostics.addedRulesMet.size).toBe(0);
  });
});
