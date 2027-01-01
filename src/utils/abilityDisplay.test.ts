import { describe, expect, it } from 'vitest';
import { abilityParts, crucibleOptionAbilityLine, groupAbilitiesByChoice } from './abilityDisplay';

describe('abilityParts', () => {
  it('gives a bare string as a name only', () => {
    const parts = abilityParts('Deep Strike');
    expect(parts).toEqual({ name: 'Deep Strike' });
    expect('description' in parts).toBe(false);
  });

  it('keeps the text of an object that has some, trimmed', () => {
    expect(abilityParts({ name: 'Rule', description: '  Invented text.\n' })).toEqual({
      name: 'Rule',
      description: 'Invented text.',
    });
  });

  it('gives an object without text as a name only', () => {
    const parts = abilityParts({ name: 'Rule', phase: ['Shooting'] });
    expect(parts).toEqual({ name: 'Rule' });
    expect('description' in parts).toBe(false);
  });

  it('treats an empty or whitespace-only description as none', () => {
    for (const description of ['', '   ', '\n\t ']) {
      const parts = abilityParts({ name: 'Rule', description });
      expect(parts.description).toBeUndefined();
      expect('description' in parts).toBe(false);
    }
  });
});

describe('groupAbilitiesByChoice', () => {
  it('clusters abilities sharing the same non-empty group at the first occurrence', () => {
    const grouped = groupAbilitiesByChoice([
      'First',
      { name: 'Opt A', group: 'Banner' },
      { name: 'Middle', description: 'Plain text.' },
      { name: 'Opt B', group: 'Banner' },
      { name: 'Blank', group: '   ' },
    ]);
    expect(grouped).toEqual([
      { kind: 'single', ability: 'First' },
      {
        kind: 'group',
        group: 'Banner',
        abilities: [
          { name: 'Opt A', group: 'Banner' },
          { name: 'Opt B', group: 'Banner' },
        ],
      },
      { kind: 'single', ability: { name: 'Middle', description: 'Plain text.' } },
      { kind: 'single', ability: { name: 'Blank', group: '   ' } },
    ]);
  });
});

describe('crucibleOptionAbilityLine', () => {
  it('omits exact case-insensitive label duplicates with no description', () => {
    expect(crucibleOptionAbilityLine({ name: '  Lone Wolf  ' }, 'lone wolf')).toBeNull();
  });

  it('shortens `<label> (Aura)` with no description to `(Aura)`', () => {
    expect(crucibleOptionAbilityLine({ name: 'War Hymn (Aura)' }, 'war hymn')).toEqual({
      name: '(Aura)',
    });
  });

  it('preserves non-matching abilities and any ability that has a description', () => {
    expect(crucibleOptionAbilityLine({ name: 'Lone Operative' }, 'Shadow Form')).toEqual({
      name: 'Lone Operative',
    });
    expect(
      crucibleOptionAbilityLine(
        { name: 'War Hymn', description: 'Friendly units gain +1.' },
        'War Hymn'
      )
    ).toEqual({
      name: 'War Hymn',
      description: 'Friendly units gain +1.',
    });
  });
});
