import { describe, expect, it } from 'vitest';

import type { Unit } from '../../src/types/army';
import { applyMakeupFields, checkMakeups, HAND_MAKEUPS, unusedMakeups } from './makeups';
import type { HandMakeups } from './makeups';

const row = (rest: Partial<HandMakeups> = {}): HandMakeups => ({
  datasheetId: 'sheet',
  unit: 'Test unit',
  why: 'test',
  makeups: [{ boss: 1, trooper: 4 }],
  ...rest,
});

describe('the table of hand-listed make-ups', () => {
  it('has one row per datasheet, each saying why and listing whole counts', () => {
    const ids = HAND_MAKEUPS.map((r) => r.datasheetId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of HAND_MAKEUPS) {
      expect(r.why).not.toBe('');
      expect(r.makeups.length).toBeGreaterThan(1);
      const counts = r.makeups.flatMap((m) => Object.values(m));
      expect(counts.every((n) => Number.isInteger(n) && n >= 1)).toBe(true);
    }
  });

  it('gives a swap exactly two make-ups that differ by it', () => {
    for (const r of HAND_MAKEUPS.filter((r) => r.modelSwap !== undefined)) {
      const { out, in: incoming } = r.modelSwap!;
      const [standard, smaller] = r.makeups;
      expect(r.makeups).toHaveLength(2);
      for (const id of Object.keys({ ...standard, ...smaller })) {
        expect((smaller[id] ?? 0) - (standard[id] ?? 0)).toBe((incoming[id] ?? 0) - (out[id] ?? 0));
      }
    }
  });
});

describe('checkMakeups', () => {
  it('accepts a row whose groups the datasheet builds', () => {
    expect(() => checkMakeups(row(), ['boss', 'trooper'])).not.toThrow();
  });

  it.each([
    ['a make-up', row()],
    ['the swap out', row({ makeups: [], modelSwap: { out: { trooper: 1 }, in: {} } })],
    ['the swap in', row({ makeups: [], modelSwap: { out: {}, in: { trooper: 1 } } })],
  ])('refuses a group named by %s that is not built', (_, bad) => {
    expect(() => checkMakeups(bad, ['boss'])).toThrow('Test unit: no model group trooper');
  });
});

describe('applyMakeupFields and unusedMakeups', () => {
  it('writes only the fields the row has', () => {
    const unit: Pick<Unit, 'pointsByType' | 'modelSwap'> = {};
    applyMakeupFields(unit, undefined);
    applyMakeupFields(unit, row());
    expect(unit).toEqual({});
    applyMakeupFields(unit, row({ pointsByType: true }));
    applyMakeupFields(unit, row({ modelSwap: { out: { trooper: 2 }, in: { boss: 1 } } }));
    expect(unit).toEqual({
      pointsByType: true,
      modelSwap: { out: { trooper: 2 }, in: { boss: 1 } },
    });
  });

  it('names a row whose datasheet the run never built', () => {
    expect(unusedMakeups([row()], new Set())).toEqual(['Test unit: datasheet sheet']);
    expect(unusedMakeups([row()], new Set(['sheet']))).toEqual([]);
  });
});
