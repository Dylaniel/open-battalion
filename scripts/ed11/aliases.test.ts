import { describe, expect, it } from 'vitest';
import { parseWeaponNames } from './aliases';
import { matchUnits } from './match';
import { buildFactions } from './unit/faction';
import { KINDS } from './unit/gapReport';

describe('parseWeaponNames', () => {
  it('returns an empty list when weaponNames is omitted', () => {
    expect(parseWeaponNames('{"aliases":[]}', 'aliases.json')).toEqual([]);
  });

  it('parses valid weaponNames entries', () => {
    const text = JSON.stringify({
      aliases: [],
      weaponNames: [
        { unit: 'u1', alias: 'Short Lamp', name: 'Long Lamp', reason: 'same weapon' },
      ],
    });
    expect(parseWeaponNames(text, 'aliases.json')).toEqual([
      { unit: 'u1', alias: 'Short Lamp', name: 'Long Lamp', reason: 'same weapon' },
    ]);
  });

  it('rejects duplicate (unit, looseKey(alias)) entries', () => {
    const text = JSON.stringify({
      aliases: [],
      weaponNames: [
        { unit: 'u1', alias: 'Lamp', name: 'Long Lamp', reason: 'first' },
        { unit: 'u1', alias: 'Lamps', name: 'Other Lamp', reason: 'duplicate loose key' },
      ],
    });
    expect(() => parseWeaponNames(text, 'aliases.json')).toThrow(/two weapon names/i);
  });
});

describe('weapon-name-unused and gapReport KINDS', () => {
  it('emits weapon-name-unused with empty faction/unit/unitName/path', () => {
    const { items } = buildFactions(
      {
        match: matchUnits([], { kdc: [], gdc: [], wahapedia: [] }, []),
        official: [],
        kdc: [],
        gdc: [],
        waha: [],
        updates: {},
        rulings: [],
        weaponNames: [
          { unit: 'unit-123', alias: 'Short Lamp', name: 'Long Lamp', reason: 'unused test' },
        ],
      },
      []
    );
    expect(items).toEqual([
      {
        faction: '',
        unit: '',
        unitName: '',
        category: 'note',
        kind: 'weapon-name-unused',
        path: '',
        detail: 'no built unit used the weapon name unit-123 "Short Lamp"',
      },
    ]);
  });

  it('uses the exact FORMAT.md summary labels for weapon-name and weapon-name-unused', () => {
    expect(KINDS['weapon-name']).toBe(
      'Two weapon names taken as the same weapon, confirmed by hand'
    );
    expect(KINDS['weapon-name-unused']).toBe('A hand-confirmed weapon name that had no effect');
  });
});
