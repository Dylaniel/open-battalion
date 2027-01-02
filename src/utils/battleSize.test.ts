import { describe, expect, it } from 'vitest';
import type { DetachmentMeta } from '../types/army';
import {
  BATTLE_SIZE_PRESETS,
  canAddDetachment,
  findDetachmentMeta,
  formatBattleSizeLabel,
  formatDetachmentSummary,
  formatDpStatus,
  getDetachmentBudgetError,
  getDetachmentDpUsed,
  getDetachmentEditError,
  getDpBudget,
  isIncursionSingle3Dp,
  resolveBattleSizeRules,
} from './battleSize';

const META: readonly DetachmentMeta[] = [
  {
    id: 'gladius',
    name: 'Gladius Task Force',
    dpCost: 3,
    forceDispositions: ['TAKE AND HOLD', 'PURGE THE FOE'],
    uniqueTags: [],
    enhancements: [],
  },
  {
    id: 'assault-brethren',
    name: 'Assault Brethren',
    dpCost: 1,
    forceDispositions: ['TAKE AND HOLD'],
    uniqueTags: ['DOCTRINES'],
    enhancements: [],
  },
  {
    id: 'devastator-brethren',
    name: 'Devastator Brethren',
    dpCost: 1,
    forceDispositions: ['PURGE THE FOE'],
    uniqueTags: ['DOCTRINES'],
    enhancements: [],
  },
  {
    id: 'ironstorm',
    name: 'Ironstorm Spearhead',
    dpCost: 2,
    forceDispositions: ['PRIORITY ASSETS'],
    uniqueTags: ['IRONSTORM'],
    enhancements: [],
  },
];

describe('battleSize presets and rules', () => {
  it('defines the three presets', () => {
    expect(BATTLE_SIZE_PRESETS.map((p) => p.id)).toEqual(['incursion', 'strike-force', 'custom']);
  });

  it('resolves Incursion and Strike Force caps explicitly', () => {
    expect(resolveBattleSizeRules('incursion', 1000)).toMatchObject({
      id: 'incursion',
      dpBudget: 2,
      allowSingle3Dp: true,
      enhancementLimit: 2,
      unitLimit: 2,
      battlelineOrTransportLimit: 4,
      epicHeroLimit: 1,
    });
    expect(resolveBattleSizeRules('strike-force', 2000)).toMatchObject({
      id: 'strike-force',
      dpBudget: 3,
      allowSingle3Dp: false,
      enhancementLimit: 4,
      unitLimit: 3,
      battlelineOrTransportLimit: 6,
      epicHeroLimit: 1,
    });
  });

  it('resolves custom by points brackets (<=1000 Incursion, 1001..2000 Strike Force, >2000 unlimited)', () => {
    expect(resolveBattleSizeRules('custom', 1000).dpBudget).toBe(2);
    expect(resolveBattleSizeRules('custom', 1001).dpBudget).toBe(3);
    expect(resolveBattleSizeRules('custom', 2000).dpBudget).toBe(3);
    expect(resolveBattleSizeRules('custom', 2001)).toMatchObject({
      id: 'custom-unbounded',
      dpBudget: null,
      allowSingle3Dp: false,
      enhancementLimit: null,
      unitLimit: null,
      battlelineOrTransportLimit: null,
      epicHeroLimit: null,
    });
    expect(getDpBudget('custom', 3000)).toBeNull();
    expect(getDpBudget('custom', NaN)).toBeNull();
    expect(getDpBudget('custom', undefined)).toBeNull();
  });
});

describe('DP accounting and Incursion single 3DP exception', () => {
  it('finds metadata case-insensitively and sums DP costs', () => {
    expect(findDetachmentMeta('gladius task force', META)?.dpCost).toBe(3);
    expect(getDetachmentDpUsed(['Assault Brethren', 'Ironstorm Spearhead'], META)).toBe(3);
    expect(getDetachmentDpUsed(['Unknown Detachment'], META)).toBe(0);
  });

  it('recognizes a single 3DP detachment at Incursion only', () => {
    expect(isIncursionSingle3Dp(['Gladius Task Force'], META, 'incursion', 1000)).toBe(true);
    expect(isIncursionSingle3Dp(['Gladius Task Force'], META, 'custom', 750)).toBe(true);
    expect(
      isIncursionSingle3Dp(['Gladius Task Force', 'Assault Brethren'], META, 'incursion', 1000)
    ).toBe(false);
    expect(isIncursionSingle3Dp(['Gladius Task Force'], META, 'strike-force', 2000)).toBe(false);
  });

  it('formats DP status strings cleanly', () => {
    expect(formatDpStatus(['Gladius Task Force'], META, 'incursion', 1000)).toBe(
      '3 / 2 DP (single 3DP allowed)'
    );
    expect(formatDpStatus(['Assault Brethren'], META, 'strike-force', 2000)).toBe('1 / 3 DP');
    expect(
      formatDpStatus(['Gladius Task Force', 'Ironstorm Spearhead'], META, 'custom', 2500)
    ).toBe('5 DP (no limit)');
  });
});

describe('canAddDetachment', () => {
  it('allows adding a legal detachment within budget', () => {
    expect(canAddDetachment([], 'Gladius Task Force', META, 'incursion', 1000)).toEqual({
      allowed: true,
      reason: null,
    });
    expect(
      canAddDetachment(['Ironstorm Spearhead'], 'Assault Brethren', META, 'strike-force', 2000)
    ).toEqual({
      allowed: true,
      reason: null,
    });
  });

  it('refuses blank and duplicate detachments (case-insensitive)', () => {
    expect(canAddDetachment([], '   ', META, 'strike-force', 2000).allowed).toBe(false);
    expect(
      canAddDetachment(['Assault Brethren'], 'Assault Brethren', META, 'strike-force', 2000)
    ).toEqual({
      allowed: false,
      reason: 'Assault Brethren is already selected.',
    });
    expect(
      canAddDetachment(['Assault Brethren'], 'assault brethren', META, 'strike-force', 2000)
    ).toEqual({
      allowed: false,
      reason: 'assault brethren is already selected.',
    });
  });

  it('refuses UNIQUE: tag collisions even under unlimited custom points', () => {
    const result = canAddDetachment(
      ['Assault Brethren'],
      'Devastator Brethren',
      META,
      'custom',
      3000
    );
    expect(result).toEqual({
      allowed: false,
      reason: 'Conflicts with Assault Brethren (UNIQUE: DOCTRINES).',
    });
  });

  it('refuses DP overages while allowing a single 3DP detachment at Incursion', () => {
    expect(
      canAddDetachment(['Gladius Task Force'], 'Assault Brethren', META, 'incursion', 1000)
    ).toEqual({
      allowed: false,
      reason: 'Requires 4 DP, exceeding the 2 DP budget.',
    });
    expect(
      canAddDetachment(['Assault Brethren'], 'Gladius Task Force', META, 'incursion', 1000)
    ).toEqual({
      allowed: false,
      reason: 'Requires 4 DP, exceeding the 2 DP budget.',
    });
    expect(
      canAddDetachment(['Gladius Task Force'], 'Ironstorm Spearhead', META, 'custom', 3000)
    ).toEqual({
      allowed: true,
      reason: null,
    });
  });
});

describe('getDetachmentBudgetError and getDetachmentEditError', () => {
  it('refuses duplicates (case-insensitive), UNIQUE collisions, and DP overages', () => {
    expect(
      getDetachmentBudgetError(['Assault Brethren', 'assault brethren'], META, 'custom', 3000)
    ).toBe('assault brethren is selected more than once.');
    expect(
      getDetachmentBudgetError(['Assault Brethren', 'Devastator Brethren'], META, 'custom', 3000)
    ).toBe('Conflicts between Assault Brethren and Devastator Brethren (UNIQUE: DOCTRINES).');
    expect(
      getDetachmentBudgetError(['Ironstorm Spearhead', 'Assault Brethren'], META, 'incursion', 1000)
    ).toBe('Selected detachments require 3 DP, exceeding the 2 DP budget.');
    expect(getDetachmentBudgetError(['Gladius Task Force'], META, 'incursion', 1000)).toBeNull();
    expect(
      getDetachmentBudgetError(['Gladius Task Force', 'Ironstorm Spearhead'], META, 'custom', 3000)
    ).toBeNull();
  });

  it('allows renaming or reducing an already-over-budget army, and refuses worsening it', () => {
    const overBudget = {
      detachments: ['Gladius Task Force', 'Ironstorm Spearhead'],
      battleSize: 'strike-force' as const,
      points: 2000,
    };
    expect(getDetachmentEditError(overBudget, overBudget, META)).toBeNull();
    expect(
      getDetachmentEditError(
        overBudget,
        { detachments: ['Gladius Task Force'], battleSize: 'strike-force', points: 2000 },
        META
      )
    ).toBeNull();
    expect(
      getDetachmentEditError(
        overBudget,
        { ...overBudget, battleSize: 'incursion', points: 1000 },
        META
      )
    ).toBe('Selected detachments require 5 DP, exceeding the 2 DP budget.');
    expect(
      getDetachmentEditError(
        {
          detachments: ['Ironstorm Spearhead', 'Assault Brethren'],
          battleSize: 'strike-force',
          points: 2000,
        },
        {
          detachments: ['Ironstorm Spearhead', 'Assault Brethren'],
          battleSize: 'incursion',
          points: 1000,
        },
        META
      )
    ).toBe('Selected detachments require 3 DP, exceeding the 2 DP budget.');
  });
});

describe('format helpers', () => {
  it('formats detachment summary and battle size labels', () => {
    expect(formatDetachmentSummary({ detachment: 'War Horde' })).toBe('War Horde');
    expect(
      formatDetachmentSummary({
        detachment: 'Assault Brethren',
        detachments: ['Assault Brethren', 'Ironstorm Spearhead'],
      })
    ).toBe('Assault Brethren, Ironstorm Spearhead');
    expect(formatDetachmentSummary({ detachment: '' })).toBe('');
    expect(formatBattleSizeLabel('incursion')).toBe('Incursion');
    expect(formatBattleSizeLabel('strike-force')).toBe('Strike Force');
    expect(formatBattleSizeLabel('custom')).toBe('Custom');
    expect(formatBattleSizeLabel(undefined)).toBeNull();
  });
});
