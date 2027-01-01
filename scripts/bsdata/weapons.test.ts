import { describe, expect, it } from 'vitest';

import { CTAN_POWERS_PROFILE, MELEE_PROFILE, RANGED_PROFILE, newDiagnostics } from './common';
import type { SourceIndex, XmlNode } from './common';
import { newCorrectionRun } from './corrections';
import { collectWeapons, normalizeDice, normalizeWeaponKeyword } from './weapons';

/* Invented names and numbers. */

const index: SourceIndex = { byId: new Map(), catalogues: new Map(), ptsTypeId: '' };

const profile = (
  name: string,
  typeName: string,
  attacks: number | string,
  extra: Partial<Record<'Range' | 'BS' | 'WS' | 'S' | 'AP' | 'D' | 'Keywords', string>> = {},
  id?: string
): XmlNode => {
  const isMelee = typeName === MELEE_PROFILE;
  const values: Record<string, string> = {
    Range: extra.Range ?? (isMelee ? 'Melee' : '24"'),
    A: String(attacks),
    [isMelee ? 'WS' : 'BS']: extra[isMelee ? 'WS' : 'BS'] ?? '3+',
    S: extra.S ?? '4',
    AP: extra.AP ?? '0',
    D: extra.D ?? '1',
    Keywords: extra.Keywords ?? '-',
  };
  return {
    ...(id === undefined ? {} : { '@_id': id }),
    '@_name': name,
    '@_typeName': typeName,
    characteristics: {
      characteristic: Object.entries(values).map(([k, v]) => ({ '@_name': k, '#text': v })),
    },
  };
};
const ranged = (
  name: string,
  attacks: number | string = 1,
  extra: Partial<Record<'Range' | 'BS' | 'WS' | 'S' | 'AP' | 'D' | 'Keywords', string>> = {},
  id?: string
): XmlNode => profile(name, RANGED_PROFILE, attacks, extra, id);
const melee = (
  name: string,
  attacks: number | string = 1,
  extra: Partial<Record<'Range' | 'BS' | 'WS' | 'S' | 'AP' | 'D' | 'Keywords', string>> = {},
  id?: string
): XmlNode => profile(name, MELEE_PROFILE, attacks, extra, id);

const entry = (...profiles: XmlNode[]): XmlNode => ({ profiles: { profile: profiles } });

/** The weapons of a datasheet with these entries, as [id, name, attacks, kind]. */
const read = (...entries: XmlNode[]) => {
  const sheet: XmlNode = { selectionEntries: { selectionEntry: entries } };
  return collectWeapons(index, sheet, newDiagnostics()).map((w) => [
    w.id,
    w.name,
    w.attacks,
    w.type === 'Melee' ? 'melee' : 'ranged',
  ]);
};

describe('collectWeapons', () => {
  it('keeps a ranged and a melee profile under one name on one entry', () => {
    expect(read(entry(melee('Glimmer Pole', 7), ranged('Glimmer Pole', 3)))).toEqual([
      ['glimmer-pole', 'Glimmer Pole', 3, 'ranged'],
      ['glimmer-pole-melee', 'Glimmer Pole', 7, 'melee'],
    ]);
  });

  it('keeps them when they are on two different entries', () => {
    expect(read(entry(ranged('Glimmer Pole', 3)), entry(melee('Glimmer Pole', 7)))).toEqual([
      ['glimmer-pole', 'Glimmer Pole', 3, 'ranged'],
      ['glimmer-pole-melee', 'Glimmer Pole', 7, 'melee'],
    ]);
  });

  it('gives a melee profile met first the plain id and suffixes the ranged one', () => {
    expect(read(entry(melee('Glimmer Pole', 7)), entry(ranged('Glimmer Pole', 3)))).toEqual([
      ['glimmer-pole', 'Glimmer Pole', 7, 'melee'],
      ['glimmer-pole-ranged', 'Glimmer Pole', 3, 'ranged'],
    ]);
  });

  it('pairs names that differ only in case, each keeping its own spelling', () => {
    expect(read(entry(ranged('Glimmer pole'), melee('Glimmer Pole')))).toEqual([
      ['glimmer-pole', 'Glimmer pole', 1, 'ranged'],
      ['glimmer-pole-melee', 'Glimmer Pole', 1, 'melee'],
    ]);
  });

  it('keeps only the first of two profiles of the same kind', () => {
    expect(
      read(
        entry(ranged('Glimmer Pole', 3), melee('Glimmer Pole', 7)),
        entry(ranged('Glimmer Pole', 4), melee('Glimmer pole', 8)),
        entry(melee('Stub Fork', 2)),
        entry(melee('Stub Fork', 9))
      )
    ).toEqual([
      ['glimmer-pole', 'Glimmer Pole', 3, 'ranged'],
      ['glimmer-pole-melee', 'Glimmer Pole', 7, 'melee'],
      ['stub-fork', 'Stub Fork', 2, 'melee'],
    ]);
  });

  it('does not take an id another weapon has, even one met later', () => {
    expect(
      read(
        entry(ranged('Glimmer Pole', 3), melee('Glimmer Pole', 7)),
        entry(ranged('Glimmer Pole - melee', 5))
      )
    ).toEqual([
      ['glimmer-pole', 'Glimmer Pole', 3, 'ranged'],
      ['glimmer-pole-melee-2', 'Glimmer Pole', 7, 'melee'],
      ['glimmer-pole-melee', 'Glimmer Pole - melee', 5, 'ranged'],
    ]);
  });

  it('puts the second half directly after the first, the rest in the order met', () => {
    expect(
      read(
        entry(ranged('Glimmer Pole')),
        entry(ranged('Stub Gun')),
        entry(melee('Stub Fork')),
        entry(melee('Glimmer Pole'))
      ).map(([id]) => id)
    ).toEqual(['glimmer-pole', 'glimmer-pole-melee', 'stub-gun', 'stub-fork']);
  });

  it('keeps N/A range as ranged, upper-cases dice, and allows dice Strength', () => {
    const sheet: XmlNode = {
      selectionEntries: {
        selectionEntry: [
          entry(ranged('Signal Lance', '2d6+2', { Range: 'N/A', S: 'd6+4', D: 'd3', BS: 'N/A' })),
        ],
      },
    };
    const [w] = collectWeapons(index, sheet, newDiagnostics());
    expect(w).toMatchObject({
      name: 'Signal Lance',
      range: 'N/A',
      type: 'Assault',
      attacks: '2D6+2',
      strength: 'D6+4',
      damage: 'D3',
    });
    expect(w.ballisticSkill).toBeUndefined();
    expect(w.weaponSkill).toBeUndefined();
  });

  it('treats a ranged profile with range Melee as melee and moves BS to weaponSkill', () => {
    const sheet: XmlNode = {
      selectionEntries: {
        selectionEntry: [entry(ranged('Probe Claw', 3, { Range: 'Melee', BS: '3+' }))],
      },
    };
    const [w] = collectWeapons(index, sheet, newDiagnostics());
    expect(w).toMatchObject({ name: 'Probe Claw', type: 'Melee', range: 'Melee', weaponSkill: 3 });
    expect(w.ballisticSkill).toBeUndefined();
  });

  it('reads C\'tan Powers profiles as ranged and adds the C\'tan Power keyword once', () => {
    const sheet: XmlNode = {
      selectionEntries: {
        selectionEntry: [
          entry(
            profile('Star Ray', CTAN_POWERS_PROFILE, '3d6', { Range: '18"', BS: 'N/A', Keywords: 'Torrent' }),
            profile('Time Lash', CTAN_POWERS_PROFILE, 1, { Range: '24"', BS: '2+', Keywords: "C'tan Power, Precision" })
          ),
        ],
      },
    };
    const weapons = collectWeapons(index, sheet, newDiagnostics());
    expect(weapons).toHaveLength(2);
    expect(weapons[0].abilities).toEqual(['Torrent', "C'tan Power"]);
    expect(weapons[0].attacks).toBe('3D6');
    expect(weapons[1].abilities).toEqual(["C'tan Power", 'Precision']);
  });

  it('normalizes keyword spellings and dice casing', () => {
    expect(normalizeWeaponKeyword('Twin Linked')).toBe('Twin-linked');
    expect(normalizeWeaponKeyword('Twin-Linked')).toBe('Twin-linked');
    expect(normalizeWeaponKeyword('Anti Vehicle 3+')).toBe('Anti-VEHICLE 3+');
    expect(normalizeWeaponKeyword('Anti-vehicle 4+')).toBe('Anti-VEHICLE 4+');
    expect(normalizeWeaponKeyword('Anti-fly 2')).toBe('Anti-FLY 2+');
    expect(normalizeWeaponKeyword('Anti-FLY 2')).toBe('Anti-FLY 2+');
    expect(normalizeWeaponKeyword('Anti-Fly 3+')).toBe('Anti-FLY 3+');
    expect(normalizeWeaponKeyword('Anti-Infantry 4+')).toBe('Anti-INFANTRY 4+');
    expect(normalizeWeaponKeyword('Anti-infantry 3+')).toBe('Anti-INFANTRY 3+');
    expect(normalizeWeaponKeyword('Anti-Character 2+')).toBe('Anti-CHARACTER 2+');
    expect(normalizeWeaponKeyword('Anti-character 4+')).toBe('Anti-CHARACTER 4+');
    expect(normalizeWeaponKeyword('Anti-Monster 4+')).toBe('Anti-MONSTER 4+');
    expect(normalizeWeaponKeyword('Anti-Psyker 2+')).toBe('Anti-PSYKER 2+');
    expect(normalizeWeaponKeyword('Anti-Titanic 4+')).toBe('Anti-TITANIC 4+');
    expect(normalizeWeaponKeyword('Anti-Daemon 2+')).toBe('Anti-DAEMON 2+');
    expect(normalizeWeaponKeyword('Devastating wounds')).toBe('Devastating Wounds');
    expect(normalizeWeaponKeyword('Ignores cover')).toBe('Ignores Cover');
    expect(normalizeWeaponKeyword('Rapid fire 2')).toBe('Rapid Fire 2');
    expect(normalizeWeaponKeyword('Rapid fire d3')).toBe('Rapid Fire D3');
    expect(normalizeWeaponKeyword('Sustained hits 1')).toBe('Sustained Hits 1');
    expect(normalizeWeaponKeyword('Sustained hits d3')).toBe('Sustained Hits D3');
    expect(normalizeDice('2d6+2')).toBe('2D6+2');
    expect(normalizeDice('d3')).toBe('D3');
  });

  it('throws on unreadable values for kept profiles only', () => {
    const badKept: XmlNode = {
      selectionEntries: { selectionEntry: [entry(ranged('Broken Gun', 1, { S: '8+' }))] },
    };
    expect(() => collectWeapons(index, badKept, newDiagnostics())).toThrow(/unreadable weapon S/);

    const badRange: XmlNode = {
      selectionEntries: { selectionEntry: [entry(ranged('Bad Range', 1, { Range: 'far' }))] },
    };
    expect(() => collectWeapons(index, badRange, newDiagnostics())).toThrow(/unreadable weapon Range/);

    const badAp: XmlNode = {
      selectionEntries: { selectionEntry: [entry(ranged('Bad AP', 1, { AP: '2' }))] },
    };
    expect(() => collectWeapons(index, badAp, newDiagnostics())).toThrow(/unreadable weapon AP/);

    const badSkill: XmlNode = {
      selectionEntries: { selectionEntry: [entry(ranged('Bad BS', 1, { BS: '7+' }))] },
    };
    expect(() => collectWeapons(index, badSkill, newDiagnostics())).toThrow(/unreadable weapon BS/);

    const badDup: XmlNode = {
      selectionEntries: {
        selectionEntry: [
          entry(ranged('Dup Gun', 2, { S: '4' })),
          entry(ranged('Dup Gun', 2, { S: '8+' })),
        ],
      },
    };
    expect(() => collectWeapons(index, badDup, newDiagnostics())).not.toThrow();
  });

  it('applies modifiers before stat corrections so bsdata reflects the modified value', () => {
    const sheet: XmlNode = {
      '@_id': 'ds-1',
      selectionEntries: {
        selectionEntry: [entry(ranged('Mod Gun', 1, { BS: '4+' }, 'p-mod'))],
      },
    };
    const modifiers = new Map([['p-mod', new Map([['Range', '24"'], ['A', '1'], ['BS', '3+'], ['S', '4'], ['AP', '0'], ['D', '1'], ['Keywords', '-']])]]);
    const run = newCorrectionRun([
      { profileId: 'p-mod', characteristic: 'BS', bsdata: '3+', value: '2+', source: 'test' },
    ]);
    const [w] = collectWeapons(index, sheet, newDiagnostics(), { run, unit: 'Test' }, [], { modifiers });
    expect(w.ballisticSkill).toBe(2);
    expect(run.problems.size).toBe(0);

    const stale = newCorrectionRun([
      { profileId: 'p-mod', characteristic: 'BS', bsdata: '4+', value: '2+', source: 'test' },
    ]);
    collectWeapons(index, sheet, newDiagnostics(), { run: stale, unit: 'Test' }, [], { modifiers });
    expect(stale.problems.size).toBe(1);
  });
});
