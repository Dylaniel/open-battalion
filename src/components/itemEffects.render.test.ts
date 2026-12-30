import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Unit } from '../types/army';
import { itemGroup, itemStats, itemUnit, type TestSlot } from '../utils/testItemUnit';
import { getTypeLabels } from '../utils/typeLabels';
import AvailableUnitRow from './AvailableUnitRow';
import UnitStatsCard from './UnitStatsCard';

/* Invented units, items and numbers. */

// The picker's preview opens on a tap, which static markup has no way to give.
vi.mock('react', async (original) => {
  const actual = await original<typeof import('react')>();
  return { ...actual, default: actual, useState: () => [true, () => {}] };
});

/** The markup's texts, one for each element that has one. */
const texts = (html: string): string[] =>
  html
    .split(/<[^>]*>/)
    .map((text) => text.replace(/&quot;/g, '"').trim())
    .filter(Boolean);

const card = (unit: Unit): string =>
  renderToStaticMarkup(
    React.createElement(UnitStatsCard, {
      unit,
      modelGroups: unit.modelGroups ?? null,
      typeLabels: getTypeLabels(unit),
    })
  );

const arm: TestSlot = { id: 'arm', options: ['shield'] };
const finger: TestSlot = { id: 'finger', options: ['ring'] };
const guard = (bearers: number, rings = 0): Unit => ({
  ...itemUnit([
    itemGroup('troop', [3, 3], [arm, finger], {
      itemEffects: [
        { name: 'Plate', set: { wounds: 9 }, optionIds: ['shield'] },
        { name: 'Charm', add: { toughness: 1 }, optionIds: ['ring'] },
      ],
    }),
  ]),
  composition: { troop: 3 },
  wargear: { troop: { shield: bearers, ring: rings } },
});

const STATS = ['Test Guard', 'Stats', 'Troop'];

describe('the stats card', () => {
  it('marks the number and names the item when all hold it', () => {
    const html = card(guard(3));

    expect(texts(html)).toEqual([
      ...STATS,
      ...['M', '6"', 'T', '5', 'SV', '4+', 'W*', '9', 'LD', '7+', 'OC', '2'],
      '* Changed by Plate.',
    ]);
    expect(html).toContain('* Changed by Plate.');
    expect(html).not.toContain('Plate ×');
  });

  it('keeps the number and says who holds the item when only some do', () => {
    expect(texts(card(guard(2)))).toEqual([
      ...STATS,
      ...['M', '6"', 'T', '5', 'SV', '4+', 'W', '4', 'LD', '7+', 'OC', '2'],
      'W 9: Plate ×2',
    ]);
  });

  it('changes each item on one model by its own number', () => {
    const html = card(guard(3, 3));

    expect(texts(html)).toContain('T*');
    expect(texts(html)).toContain('W*');
    expect(html).toContain('* Changed by Plate, Charm.');
  });

  it('writes a save only some hold, under a condition, with no column', () => {
    const unit: Unit = {
      ...itemUnit([
        itemGroup('troop', [3, 3], [arm], {
          itemEffects: [
            {
              name: 'Ward',
              set: { invulnerableSave: '5+' },
              optionIds: ['shield'],
              against: 'ranged',
              when: 'leading',
            },
          ],
        }),
      ]),
      wargear: { troop: { shield: 1 } },
    };

    const shown = texts(card(unit));
    expect(shown).toContain('INV 5+: Ward ×1 (while leading, against ranged attacks only)');
    expect(shown).not.toContain('INV');
  });

  it('puts each line under its own statline, extra ones too', () => {
    const unit: Unit = {
      ...itemUnit(
        [
          itemGroup('boss', [1, 1], [arm], {
            itemEffects: [{ name: 'Ward', set: { invulnerableSave: '5+' }, optionIds: ['shield'] }],
          }),
          itemGroup('troop', [3, 3], [arm], {
            itemEffects: [
              { name: 'Plate', set: { wounds: 9 }, optionIds: ['shield'] },
              { name: 'Flag', add: { leadership: -1 }, wholeUnit: true, optionIds: ['shield'] },
            ],
          }),
        ],
        { extraProfiles: [{ name: 'Pilot', stats: itemStats() }] }
      ),
      wargear: { boss: { shield: 1 }, troop: { shield: 1 } },
    };

    const shown = texts(card(unit));
    const line = (from: string, to: string): string =>
      shown.slice(shown.indexOf(from), to === '' ? undefined : shown.indexOf(to)).join(' ');
    expect(line('Boss', 'Troop')).toBe('Boss M 6" T 5 SV 4+ INV 5+ W 4 LD* 6+ OC 2');
    expect(line('Troop', 'Pilot')).toBe('Troop M 6" T 5 SV 4+ INV — W 4 LD* 6+ OC 2 W 9: Plate ×1');
    expect(line('Pilot', '')).toContain('LD* 6+');
    expect(shown).toContain('* Changed by Flag.');
  });
});

describe('the picker preview', () => {
  const sheet = (start: string[]): Unit =>
    itemUnit([
      itemGroup('troop', [3, 6], [{ ...arm, start }], {
        itemEffects: [{ name: 'Plate', set: { wounds: 9 }, optionIds: ['shield'] }],
      }),
    ]);
  const preview = (unit: Unit): string[] =>
    texts(renderToStaticMarkup(React.createElement(AvailableUnitRow, { unit, onAdd: () => {} })));

  it('shows the default squad as its items make it, with no mark', () => {
    const shown = preview(sheet(['shield']));

    expect(shown.slice(shown.indexOf('W'), shown.indexOf('W') + 2)).toEqual(['W', '9']);
    expect(shown).not.toContain('W*');
  });

  it('shows the datasheet where nothing is held by default', () => {
    const shown = preview(sheet([]));

    expect(shown.slice(shown.indexOf('W'), shown.indexOf('W') + 2)).toEqual(['W', '4']);
    expect(shown.join(' ')).not.toContain('Plate');
  });
});
