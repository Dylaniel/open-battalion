import { describe, expect, it, vi } from 'vitest';

import type { Unit } from '@/types/army';
import { findRealUnit, HAS_REAL_DATA, loadRealFactionSync } from './testRealData';
import { collectFindings } from './typeFindings';
import { getUnitTypeView } from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';

/**
 * What the header's last try under shared limits costs (task 21.12), without a clock: every state
 * a click or the try judges goes through `collectFindings`, so its calls are counted.
 */
vi.mock('./typeFindings', async (importOriginal) => {
  const real = await importOriginal<typeof import('./typeFindings')>();
  return { ...real, collectFindings: vi.fn(real.collectFindings) };
});

/** A Crusader Squad [Legends] one model short of its largest size, with all nine Initiates. */
const fullSquad = (): Unit => ({
  ...createArmyUnit(findRealUnit(loadRealFactionSync('black-templars'), 'crusader-squad-legends')),
  composition: {
    'neophyte-w-combat-knife': 0,
    'neophyte-w-astartes-shotgun': 0,
    'neophyte-w-boltgun': 4,
    'initiate-w-astartes-chainsword': 0,
    'initiate-w-boltgun': 7,
    'initiate-w-heavy': 1,
    'initiate-w-special': 1,
    'sword-brother': 1,
  },
  wargear: {
    'initiate-w-heavy': { 'weapon-option-multi-melta': 1 },
    'initiate-w-special': { 'weapon-option-meltagun': 1 },
  },
});

describe.skipIf(!HAS_REAL_DATA)('the cost of the header under shared limits', () => {
  it('judges few states where only a model limit stands in the way', () => {
    const unit = fullSquad();
    vi.mocked(collectFindings).mockClear();
    const views = getUnitTypeView(unit);
    // Neophytes can be added, a tenth Initiate can't.
    expect(views.map((v) => v.canIncrease)).toEqual([true, false, false]);
    expect(vi.mocked(collectFindings).mock.calls.length).toBeLessThan(60);
  });
});
