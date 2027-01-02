import { describe, expect, it } from 'vitest';

import { CTAN_POWERS_PROFILE, MELEE_PROFILE, RANGED_PROFILE, attr } from './common';
import type { IndexedNode, SourceIndex, XmlNode } from './common';
import { crucibleProfileReader } from './crucibleProfiles';
import type { Forces } from './hidden';
import { applyProfileModifier, collectWeaponModifiers, profileModifiersOf } from './weaponModifiers';

/* Invented ids, names, and numbers. */

const CHAR_BS: XmlNode = { '@_id': 'char-bs', '@_name': 'BS' };
const CHAR_A: XmlNode = { '@_id': 'char-a', '@_name': 'A' };
const CHAR_KW: XmlNode = { '@_id': 'char-kw', '@_name': 'Keywords' };
const CHAR_RANGE: XmlNode = { '@_id': 'char-range', '@_name': 'Range' };
const CAT_LEADER: XmlNode = { '@_id': 'cat-leader', '@_name': 'Test Leader' };
const CAT_SQUAD: XmlNode = { '@_id': 'cat-squad', '@_name': 'Test Squad' };

const makeIndex = (...nodes: XmlNode[]): SourceIndex => {
  const byId = new Map<string, IndexedNode>();
  [CHAR_BS, CHAR_A, CHAR_KW, CHAR_RANGE, CAT_LEADER, CAT_SQUAD, ...nodes].forEach((node) => {
    const id = attr(node, 'id');
    if (id !== undefined) byId.set(id, { node, file: 'test.cat' });
  });
  return { byId, catalogues: new Map(), ptsTypeId: '' };
};

const FORCES: Forces = { ids: new Set() };

const rangedProfile = (id: string, name: string, bs: string, extra: XmlNode = {}): XmlNode => ({
  '@_id': id,
  '@_name': name,
  '@_typeName': RANGED_PROFILE,
  characteristics: {
    characteristic: [
      { '@_name': 'Range', '#text': '12"' },
      { '@_name': 'A', '#text': '1' },
      { '@_name': 'BS', '#text': bs },
      { '@_name': 'S', '#text': '4' },
      { '@_name': 'AP', '#text': '0' },
      { '@_name': 'D', '#text': '1' },
      { '@_name': 'Keywords', '#text': 'Pistol' },
    ],
  },
  ...extra,
});

const modSet = (field: string, value: string, childId?: string): XmlNode => ({
  '@_type': 'set',
  '@_field': field,
  '@_value': value,
  ...(childId === undefined
    ? {}
    : {
        conditions: {
          condition: {
            '@_type': 'instanceOf',
            '@_field': 'selections',
            '@_scope': 'ancestor',
            '@_childId': childId,
            '@_value': '1',
          },
        },
      }),
});

describe('weaponModifiers', () => {
  it('applies a profile modifier that is true for the datasheet and skips false or unknown ones', () => {
    const pistol = rangedProfile('p-pistol', 'Spark pistol', '3+', {
      modifiers: {
        modifier: [
          modSet('char-bs', '2+', 'cat-leader'),
          modSet('char-a', '4', 'cat-squad'),
          {
            '@_type': 'set',
            '@_field': 'char-range',
            '@_value': '24"',
            conditions: {
              condition: {
                '@_type': 'atLeast',
                '@_field': 'selections',
                '@_scope': 'parent',
                '@_childId': 'some-pick',
                '@_value': '1',
              },
            },
          },
        ],
      },
    });
    const sheet: XmlNode = {
      '@_id': 'ds-1',
      '@_name': 'Test Hero',
      '@_type': 'model',
      categoryLinks: { categoryLink: [{ '@_targetId': 'cat-leader' }] },
      selectionEntries: { selectionEntry: [{ '@_id': 'e-wep', '@_name': 'Spark pistol', profiles: { profile: [pistol] } }] },
    };
    const mods = collectWeaponModifiers(makeIndex(sheet, pistol), sheet, [], 'cat-1', FORCES, 'Test Hero');
    expect(mods.get('p-pistol')?.get('BS')).toBe('2+');
    expect(mods.get('p-pistol')?.get('A')).toBe('1');
    expect(mods.get('p-pistol')?.get('Range')).toBe('12"');
  });

  it('throws when a true profile modifier is not set or targets an absent characteristic', () => {
    const pistol = rangedProfile('p-bad', 'Bad gun', '3+', {
      modifiers: {
        modifier: [{ '@_type': 'increment', '@_field': 'char-a', '@_value': '1' }],
      },
    });
    const sheet: XmlNode = {
      '@_id': 'ds-1',
      '@_name': 'Test Hero',
      '@_type': 'model',
      profiles: { profile: [pistol] },
    };
    expect(() =>
      collectWeaponModifiers(makeIndex(sheet, pistol), sheet, [], 'cat-1', FORCES, 'Test Hero')
    ).toThrow(/weapon profile modifier not read/);
  });

  it('throws when two paths within one unit yield different modified values for the same profile id', () => {
    const shared = rangedProfile('p-shared', 'Shared gun', '3+', {
      modifiers: { modifier: [modSet('char-bs', '2+', 'cat-leader')] },
    });
    const holder: XmlNode = {
      '@_id': 'e-holder',
      '@_name': 'Weapon holder',
      profiles: { profile: [shared] },
    };
    const branchA: XmlNode = {
      '@_id': 'branch-a',
      '@_name': 'Leader branch',
      '@_type': 'model',
      categoryLinks: { categoryLink: [{ '@_targetId': 'cat-leader' }] },
      entryLinks: { entryLink: [{ '@_id': 'l-a', '@_type': 'selectionEntry', '@_targetId': 'e-holder' }] },
    };
    const branchB: XmlNode = {
      '@_id': 'branch-b',
      '@_name': 'Trooper branch',
      '@_type': 'model',
      entryLinks: { entryLink: [{ '@_id': 'l-b', '@_type': 'selectionEntry', '@_targetId': 'e-holder' }] },
    };
    const sheet: XmlNode = {
      '@_id': 'ds-mixed',
      '@_name': 'Mixed Squad',
      '@_type': 'unit',
      selectionEntries: { selectionEntry: [branchA, branchB] },
    };
    expect(() =>
      collectWeaponModifiers(makeIndex(sheet, branchA, branchB, holder, shared), sheet, [], 'cat-1', FORCES, 'Mixed Squad')
    ).toThrow(/gets different values along two paths/);
  });

  it('applies infoLink modifiers pointing at a weapon profile', () => {
    const pistol = rangedProfile('p-linked', 'Linked pistol', '3+');
    const sheet: XmlNode = {
      '@_id': 'ds-link',
      '@_name': 'Link Hero',
      '@_type': 'model',
      infoLinks: {
        infoLink: [
          {
            '@_id': 'il-1',
            '@_name': 'Linked pistol',
            '@_type': 'profile',
            '@_targetId': 'p-linked',
            modifiers: { modifier: [modSet('char-bs', '2+')] },
          },
        ],
      },
    };
    const mods = collectWeaponModifiers(makeIndex(sheet, pistol), sheet, [], 'cat-1', FORCES, 'Link Hero');
    expect(mods.get('p-linked')?.get('BS')).toBe('2+');
  });

  it('applies conditional entry-level affects= set and append Keywords modifiers (normalising nbsp and deduplicating)', () => {
    const pistol = rangedProfile('p-aff', 'Held pistol', '3+');
    const entry: XmlNode = {
      '@_id': 'e-pistol',
      '@_name': 'Held pistol',
      '@_type': 'upgrade',
      profiles: { profile: [pistol] },
      modifiers: {
        modifier: [
          {
            '@_type': 'set',
            '@_field': 'char-bs',
            '@_value': '2+',
            '@_affects': 'entries.profiles.Ranged Weapons',
            conditions: {
              condition: {
                '@_type': 'instanceOf',
                '@_field': 'selections',
                '@_scope': 'ancestor',
                '@_childId': 'cat-leader',
                '@_value': '1',
              },
            },
          },
          {
            '@_type': 'append',
            '@_field': 'char-kw',
            '@_value': 'Precision, Pistol',
            '@_join': ',\u00a0',
            '@_affects': 'profiles.Ranged Weapons',
            conditions: {
              condition: {
                '@_type': 'instanceOf',
                '@_field': 'selections',
                '@_scope': 'ancestor',
                '@_childId': 'cat-leader',
                '@_value': '1',
              },
            },
          },
        ],
      },
    };
    const sheet: XmlNode = {
      '@_id': 'ds-aff',
      '@_name': 'Leader Unit',
      '@_type': 'model',
      categoryLinks: { categoryLink: [{ '@_targetId': 'cat-leader' }] },
      selectionEntries: { selectionEntry: [entry] },
    };
    const mods = collectWeaponModifiers(makeIndex(sheet, entry, pistol), sheet, [], 'cat-1', FORCES, 'Leader Unit');
    expect(mods.get('p-aff')?.get('BS')).toBe('2+');
    expect(mods.get('p-aff')?.get('Keywords')).toBe('Pistol, Precision');
  });

  it('ignores hidden, name, annotation modifiers and skips Enhancements', () => {
    const enhGun = rangedProfile('p-enh', 'Enh gun', '3+', {
      modifiers: { modifier: [modSet('char-bs', '2+')] },
    });
    const ownGun = rangedProfile('p-own', 'Own gun', '3+', {
      modifiers: {
        modifier: [
          modSet('hidden', 'true'),
          modSet('name', 'Renamed'),
          modSet('annotation', 'note'),
        ],
      },
    });
    const sheet: XmlNode = {
      '@_id': 'ds-skip',
      '@_name': 'Skip Unit',
      '@_type': 'model',
      profiles: { profile: [ownGun] },
      selectionEntryGroups: {
        selectionEntryGroup: [
          {
            '@_id': 'g-enh',
            '@_name': 'Enhancements',
            selectionEntries: { selectionEntry: [{ '@_id': 'e-enh', profiles: { profile: [enhGun] } }] },
          },
        ],
      },
    };
    const mods = collectWeaponModifiers(makeIndex(sheet, enhGun, ownGun), sheet, [], 'cat-1', FORCES, 'Skip Unit');
    expect(mods.has('p-enh')).toBe(false);
    expect(mods.get('p-own')?.get('BS')).toBe('3+');
  });

  it('shares profileModifiersOf and applyProfileModifier with crucibleProfileReader without double-applying', () => {
    const gun = rangedProfile('p-cruc', 'Cruc gun', '4+', {
      modifiers: { modifier: [modSet('char-bs', '3+', 'ds-cruc')] },
    });
    const sheet: XmlNode = {
      '@_id': 'ds-cruc',
      '@_name': 'Crucible Hero',
      '@_type': 'model',
      profiles: { profile: [gun] },
    };
    const index = makeIndex(sheet, gun);
    const reader = crucibleProfileReader(index, sheet, 'Crucible Hero');
    const result = reader(gun);
    expect(result.get('BS')).toBe('3+');
    // Calling the shared helper a second time with the same set modifier stays idempotent.
    const [mod] = profileModifiersOf(gun);
    applyProfileModifier(index, 'Cruc gun', mod, result, 'Crucible Hero');
    expect(result.get('BS')).toBe('3+');
  });

  it('handles C\'tan Powers and Melee Weapons profile types in the pass', () => {
    const ctan: XmlNode = {
      '@_id': 'p-ctan',
      '@_name': 'Star Pulse',
      '@_typeName': CTAN_POWERS_PROFILE,
      characteristics: { characteristic: [{ '@_name': 'BS', '#text': '3+' }] },
      modifiers: { modifier: [modSet('char-bs', '2+')] },
    };
    const melee: XmlNode = {
      '@_id': 'p-melee',
      '@_name': 'Test Blade',
      '@_typeName': MELEE_PROFILE,
      characteristics: { characteristic: [{ '@_name': 'A', '#text': '3' }] },
      modifiers: { modifier: [modSet('char-a', '5')] },
    };
    const sheet: XmlNode = {
      '@_id': 'ds-ctan',
      '@_name': 'Vault Test',
      '@_type': 'model',
      profiles: { profile: [ctan, melee] },
    };
    const mods = collectWeaponModifiers(makeIndex(sheet, ctan, melee), sheet, [], 'cat-1', FORCES, 'Vault Test');
    expect(mods.get('p-ctan')?.get('BS')).toBe('2+');
    expect(mods.get('p-melee')?.get('A')).toBe('5');
  });
});
