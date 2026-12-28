import { describe, expect, it } from 'vitest';
import { abilityParts } from './abilityDisplay';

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
