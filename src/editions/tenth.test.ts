import { describe, it, expect } from 'vitest';
import genericUnitsJson from '../data/units.json';
import { getGenericUnits } from './tenth';

describe('getGenericUnits', () => {
  it.each<string | undefined>(['development', 'test', undefined])(
    'includes Max Point Tester when env is %j',
    (env) => {
      const units = getGenericUnits(env);
      expect(units).toBe(genericUnitsJson);
      expect(units.some((u) => u.name === 'Max Point Tester')).toBe(true);
    }
  );

  it('excludes Max Point Tester when env is production', () => {
    const units = getGenericUnits('production');
    expect(units).toEqual([]);
    expect(units.some((u) => u.name === 'Max Point Tester')).toBe(false);
  });

  it('defaults to process.env.NODE_ENV (test in Vitest)', () => {
    expect(getGenericUnits()).toBe(genericUnitsJson);
  });
});
