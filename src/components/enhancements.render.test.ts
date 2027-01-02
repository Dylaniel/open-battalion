import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Army, DetachmentMeta, Unit } from '../types/army';
import { fakeEleventhEdition } from '../utils/testEditions';
import ArmyUnitRow from './ArmyUnitRow';
import UnitEnhancementSection from './UnitEnhancementSection';

const STATS = {
  movement: 6,
  toughness: 4,
  save: 3,
  wounds: 4,
  leadership: 6,
  objectiveControl: 1,
};

const META: DetachmentMeta[] = [
  {
    id: 'det-1',
    name: 'Strike Detachment',
    dpCost: 1,
    forceDispositions: [],
    uniqueTags: [],
    enhancements: [
      { id: 'enh-a', name: 'Blade of Light', points: 25 },
      { id: 'enh-up', name: 'Field Upgrade', points: 10, upgrade: true },
    ],
  },
];

const makeUnit = (overrides: Partial<Unit> = {}): Unit => ({
  id: 'u1',
  datasheetId: 'captain',
  name: 'Captain',
  faction: 'Space Marines',
  role: 'HQ',
  basePoints: 100,
  totalPoints: 100,
  stats: STATS,
  options: [],
  weapons: [],
  abilities: [],
  quantity: 1,
  ...overrides,
});

const makeArmy = (overrides: Partial<Army> = {}): Army => ({
  id: 'a1',
  armyName: 'Test',
  edition: '11th',
  faction: 'Space Marines',
  detachment: 'Strike Detachment',
  detachments: ['Strike Detachment'],
  battleSize: 'strike-force',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...overrides,
});

const noop = (): void => {};

describe('UnitEnhancementSection SSR (task 28.52)', () => {
  it('renders nothing for 10th armies or when no enhancements are offered', () => {
    const restore = fakeEleventhEdition({ detachmentMeta: { 'Space Marines': META } });
    try {
      const tenthHtml = renderToStaticMarkup(
        React.createElement(UnitEnhancementSection, {
          unit: makeUnit(),
          army: makeArmy({ edition: '10th' }),
          onAssign: noop,
        })
      );
      expect(tenthHtml).toBe('');

      const emptyHtml = renderToStaticMarkup(
        React.createElement(UnitEnhancementSection, {
          unit: makeUnit(),
          army: makeArmy({ detachment: '', detachments: [] }),
          onAssign: noop,
        })
      );
      expect(emptyHtml).toBe('');
    } finally {
      restore();
    }
  });

  it('renders assigned enhancement with Remove button and (Upgrade) pill', () => {
    const restore = fakeEleventhEdition({ detachmentMeta: { 'Space Marines': META } });
    try {
      const unit = makeUnit({
        enhancement: {
          detachment: 'Strike Detachment',
          id: 'enh-up',
          name: 'Field Upgrade',
          points: 10,
          upgrade: true,
        },
      });
      const html = renderToStaticMarkup(
        React.createElement(UnitEnhancementSection, {
          unit,
          army: makeArmy({ characters: [unit] }),
          onAssign: noop,
        })
      );
      expect(html).toContain('Field Upgrade');
      expect(html).toContain('+10 pts');
      expect(html).toContain('(Upgrade)');
      expect(html).toContain('Remove');
    } finally {
      restore();
    }
  });

  it('renders selectable list with disabled refusal reason wired via aria-describedby', () => {
    const restore = fakeEleventhEdition({ detachmentMeta: { 'Space Marines': META } });
    try {
      const hero = makeUnit({ isEpicHero: true });
      const html = renderToStaticMarkup(
        React.createElement(UnitEnhancementSection, {
          unit: hero,
          army: makeArmy({ characters: [hero] }),
          onAssign: noop,
        })
      );
      expect(html).toContain('Blade of Light');
      expect(html).toContain('Field Upgrade');
      expect(html).toContain('(Upgrade)');
      expect(html).toContain('disabled=""');
      expect(html).toContain('aria-describedby=');
      expect(html).toContain('Epic Heroes cannot take enhancements.');
    } finally {
      restore();
    }
  });
});

describe('ArmyUnitRow enhancement badge (task 28.52)', () => {
  const renderRow = (unit: Unit): string =>
    renderToStaticMarkup(
      React.createElement(ArmyUnitRow, {
        unit,
        category: 'Characters',
        isMenuOpen: false,
        onSelect: noop,
        onToggleMenu: noop,
        onCloseMenu: noop,
        onDuplicate: noop,
        onMakeWarlord: noop,
        onDelete: noop,
      })
    );

  it('renders enhancement name and points badge on non-missing units and omits it on stubs', () => {
    const enhanced = makeUnit({
      enhancement: {
        detachment: 'Strike Detachment',
        id: 'enh-a',
        name: 'Blade of Light',
        points: 25,
      },
    });
    expect(renderRow(enhanced)).toContain('Blade of Light (+25 pts)');
    expect(renderRow({ ...enhanced, missingDatasheet: true })).not.toContain('Blade of Light');
    expect(renderRow(makeUnit())).not.toContain('Blade of Light');
  });
});
