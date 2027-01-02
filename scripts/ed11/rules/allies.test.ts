import { describe, expect, it } from 'vitest';
import type { GwPage } from '../gwPage';
import { buildFactionAllies, validateAllySections } from './allies';

const makePage = (page: string, sections: string[]): GwPage => ({
  page,
  units: sections.map((section, i) => ({
    id: `u-${page}-${i}`,
    name: `Unit ${i}`,
    page,
    section,
    area: 'units',
    legends: false,
    changeMark: '',
    headerColour: 'slate-500',
    costBlocks: [{ key: 'b', heading: 'YOUR UNIT COSTS', copies: { from: 1, to: null }, lines: [{ key: 'l', squad: '1 model', points: 50, change: null, price: '50 pts' }] }],
    wargear: [],
    leader: [],
    support: [],
    notices: [],
    unknownBlocks: [],
  })),
  detachments: [],
  problems: [],
});

describe('validateAllySections', () => {
  it('accepts the 8 official ally sections and Space Marines chapter sections', () => {
    expect(() =>
      validateAllySections([
        makePage('imperial-agents', ['EVERY MODEL HAS THE IMPERIUM KEYWORD']),
        makePage('aeldari', ['HARLEQUINS', 'YNNARI']),
        makePage('dark-angels', ['SPACE MARINES']),
        makePage('space-marines', ['ULTRAMARINES']),
      ])
    ).not.toThrow();
  });

  it('fails on an unknown non-empty ally section heading', () => {
    expect(() => validateAllySections([makePage('orks', ['MYSTERY ALLIES'])])).toThrow(
      /unknown non-empty ally section "MYSTERY ALLIES"/
    );
  });
});

describe('buildFactionAllies', () => {
  it('applies Q9 overrides with q9-flag-override notes and handles IA host exclusion', () => {
    const pages = [
      makePage('imperial-agents', ['EVERY MODEL HAS THE IMPERIUM KEYWORD']),
      makePage('aeldari', ['HARLEQUINS', 'YNNARI']),
      makePage('adeptus-custodes', ['ANATHEMA PSYKANA']),
    ];
    const kdc = {
      detachments: [],
      enhancements: [],
      stratagems: [],
      coreStratagems: [],
      weaponsByFolder: new Map(),
      allies: [
        {
          id: 'aeldari-harlequins',
          name: 'Harlequins',
          host_faction_ids: ['aeldari'],
          cannot_be_warlord: true,
          cannot_take_enhancements: true,
          source_datasheet_ids: [],
        },
        {
          id: 'aeldari-ynnari',
          name: 'Ynnari',
          host_faction_ids: ['aeldari'],
          cannot_be_warlord: true,
          exclusive: true,
          source_datasheet_ids: [],
        },
        {
          id: 'adeptus-custodes-allies',
          name: 'Anathema Psykana',
          host_faction_ids: ['adeptus-custodes'],
          cannot_be_warlord: true,
          cannot_take_enhancements: true,
          source_datasheet_ids: [],
        },
        {
          id: 'agents-of-the-imperium-allies',
          name: 'Imperial Agents',
          host_faction_ids: ['imperial-agents', 'adepta-sororitas'],
          cannot_be_warlord: true,
          cannot_take_enhancements: true,
          source_datasheet_ids: [],
        },
      ],
    };
    const baseCtx = {
      pages,
      kdc,
      kdcUnits: [],
      allOfficialUnits: [],
      unitSlugs: new Map<string, string>(),
      unitFilesByFaction: new Map(),
      armyRulesByFaction: new Map(),
      detachmentsByFaction: new Map(),
    };

    const aeldari = buildFactionAllies('aeldari', baseCtx);
    const harlequins = aeldari.allies.find((a) => a.id === 'aeldari-harlequins')!;
    const ynnari = aeldari.allies.find((a) => a.id === 'aeldari-ynnari')!;
    expect(harlequins.cannotTakeEnhancements).toBe(false);
    expect(harlequins.crossChecked).toBe(true);
    expect(ynnari.cannotBeWarlord).toBe(false);
    expect(aeldari.items.filter((i) => i.kind === 'q9-flag-override')).toHaveLength(2);

    const custodes = buildFactionAllies('adeptus-custodes', baseCtx);
    expect(custodes.allies[0].cannotTakeEnhancements).toBe(false);
    expect(custodes.items.some((i) => i.kind === 'q9-flag-override')).toBe(true);

    const ia = buildFactionAllies('imperial-agents', baseCtx);
    expect(ia.allies[0].crossChecked).toBe(false);
    expect(ia.items.some((i) => i.kind === 'ally-single-source')).toBe(true);

    const sororitas = buildFactionAllies('adepta-sororitas', baseCtx);
    expect(sororitas.allies[0].crossChecked).toBe(true);
  });

  it('never leaks space-marines-only allies onto a chapter like deathwatch', () => {
    const res = buildFactionAllies('deathwatch', {
      pages: [],
      kdc: {
        detachments: [],
        enhancements: [],
        stratagems: [],
        coreStratagems: [],
        weaponsByFolder: new Map(),
        allies: [
          {
            id: 'agents-of-the-imperium-allies',
            name: 'Imperial Agents',
            host_faction_ids: ['adeptus-astartes'],
            source_datasheet_ids: [],
          },
          {
            id: 'agents-of-the-imperium-deathwatch',
            name: 'Deathwatch Agents',
            host_faction_ids: ['deathwatch'],
            source_datasheet_ids: [],
          },
        ],
      },
      kdcUnits: [],
      allOfficialUnits: [],
      unitSlugs: new Map<string, string>(),
      unitFilesByFaction: new Map(),
      armyRulesByFaction: new Map(),
      detachmentsByFaction: new Map(),
    });
    expect(res.allies.map((a) => a.id)).toEqual(['agents-of-the-imperium-deathwatch']);
  });
});
