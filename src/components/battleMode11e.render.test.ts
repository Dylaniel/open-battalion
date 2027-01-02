import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { Army, DetachmentMeta, Unit } from '../types/army';
import type { StratagemEntry } from '../types/reference';
import type { BattleModeRule } from '../utils/battleModeRules';
import { fakeEleventhEdition } from '../utils/testEditions';
import BattleModeRuleCard from './BattleModeRuleCard';
import BattleModeRuleList from './BattleModeRuleList';
import BattleModeStratagems from './BattleModeStratagems';
import BattleModeTab from './BattleModeTab';

const noop = (): void => {};

const makeUnit = (id: string, name: string, extra: Partial<Unit> = {}): Unit => ({
  id,
  name,
  faction: 'Space Marines',
  role: 'TROOPS',
  basePoints: 0,
  stats: {
    movement: 6,
    toughness: 4,
    save: 3,
    wounds: 2,
    leadership: 6,
    objectiveControl: 2,
  },
  options: [],
  weapons: [],
  abilities: [],
  ...extra,
});

const makeArmy = (extra: Partial<Army> = {}): Army => ({
  id: 'army-1',
  armyName: 'Test Army',
  edition: '10th',
  faction: 'Space Marines',
  detachment: 'Gladius',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...extra,
});

const META: readonly DetachmentMeta[] = [
  {
    id: 'iron-det',
    name: 'Iron Vanguard',
    dpCost: 1,
    forceDispositions: [],
    uniqueTags: [],
    rules: [{ id: 'r1', name: 'Steel Resolve', phase: ['Command'] }],
    enhancements: [{ id: 'e1', name: 'Iron Signet', points: 15, upgrade: true }],
    stratagems: [{ id: 's1', name: 'Brace', cp: 1, turn: 'opponent', phase: ['Shooting'] }],
  },
];

describe('Battle Mode 11th edition SSR rendering', () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });

  it('renders prose-free stratagems without empty paragraphs and verbatim stratagems with full text', () => {
    const proseFree: StratagemEntry = {
      id: 'det:1',
      heading: 'Silent Counter',
      cpCost: 1,
      turn: 'enemy',
      phases: ['Shooting'],
      timing: '',
      body: '',
    };
    const freeHtml = renderToStaticMarkup(
      React.createElement(BattleModeStratagems, {
        entries: [proseFree],
        title: 'Detachment Stratagems',
      })
    );
    expect(freeHtml).toContain('Detachment Stratagems');
    expect(freeHtml).toContain('Silent Counter');
    expect(freeHtml).toContain('1 CP');
    expect(freeHtml).toContain('Enemy turn');
    expect(freeHtml).toContain('Shooting');
    expect(freeHtml).not.toContain('<p class="italic"></p>');
    expect(freeHtml).not.toContain('<p></p>');

    const verbatim: StratagemEntry = {
      id: 'det:2',
      heading: 'Focused Fire',
      cpCost: 2,
      turn: 'yours',
      phases: ['Shooting'],
      timing: 'In your Shooting phase.',
      body: 'Add 1 to Wound rolls.',
      bullets: ['Target: One Infantry unit.'],
    };
    const fullHtml = renderToStaticMarkup(
      React.createElement(BattleModeStratagems, { entries: [verbatim], showPhases: true })
    );
    expect(fullHtml).toContain('Core Stratagems');
    expect(fullHtml).toContain('Your turn');
    expect(fullHtml).toContain('In your Shooting phase.');
    expect(fullHtml).toContain('Add 1 to Wound rolls.');
    expect(fullHtml).toContain('Target: One Infantry unit.');
  });

  it('renders detachment rules, enhancements with Upgrade pill, and Leader/Support badges', () => {
    const rules: BattleModeRule[] = [
      {
        unitName: 'Iron Vanguard',
        ruleName: 'Steel Resolve',
        source: 'Detachment Rule',
        detachmentName: 'Iron Vanguard',
        phases: ['Command'],
      },
      {
        unitId: 'u1',
        unitName: 'Marshal',
        ruleName: 'Iron Signet',
        description: 'Re-roll 1s.',
        source: 'Enhancement',
        detachmentName: 'Iron Vanguard',
        badges: ['Leader', 'Attached to Intercessors', 'Upgrade', '+15 pts'],
        phases: [],
      },
      {
        unitId: 'u2',
        unitName: 'Techmarine',
        ruleName: 'Field Repair',
        source: 'Ability',
        badges: ['Support'],
        phases: ['Command'],
      },
    ];
    const html = renderToStaticMarkup(React.createElement(BattleModeRuleList, { rules }));
    expect(html).toContain('Detachment Rule');
    expect(html).toContain('Enhancement');
    expect(html).toContain('Iron Vanguard');
    expect(html).toContain('Upgrade');
    expect(html).toContain('Leader');
    expect(html).toContain('Attached to Intercessors');
    expect(html).toContain('Support');
    expect(html).toContain('+15 pts');

    // On a Detachment Rule card where unitName === detachmentName, it appears only once.
    const detOnlyHtml = renderToStaticMarkup(
      React.createElement(BattleModeRuleCard, { rule: rules[0] })
    );
    expect(detOnlyHtml.split('Iron Vanguard')).toHaveLength(2);
  });

  it('renders BattleModeTab with both Detachment and Core Stratagems for 11th and keeps 10th unchanged', () => {
    restore = fakeEleventhEdition({
      factions: ['Space Marines'],
      detachments: { 'Space Marines': ['Iron Vanguard'] },
      detachmentMeta: { 'Space Marines': META },
    });

    const bodyguard = makeUnit('bg1', 'Intercessors', { abilities: ['Objective Secured'] });
    const leader = makeUnit('l1', 'Marshal', {
      isLeader: true,
      attachedToUnitId: 'bg1',
      abilities: ['Command Aura'],
      enhancement: {
        detachment: 'Iron Vanguard',
        id: 'e1',
        name: 'Iron Signet',
        points: 15,
        upgrade: true,
      },
    });
    const eleventhHtml = renderToStaticMarkup(
      React.createElement(BattleModeTab, {
        army: makeArmy({
          edition: '11th',
          detachment: 'Iron Vanguard',
          detachments: ['Iron Vanguard'],
          characters: [leader],
          battleline: [bodyguard],
        }),
        onBack: noop,
      })
    );
    expect(eleventhHtml).toContain('Steel Resolve');
    expect(eleventhHtml).toContain('Iron Signet');
    expect(eleventhHtml).toContain('Attached to Intercessors');
    expect(eleventhHtml).toContain('Detachment Stratagems');
    expect(eleventhHtml).toContain('Brace');
    expect(eleventhHtml).toContain('Core Stratagems');

    const tenthHtml = renderToStaticMarkup(
      React.createElement(BattleModeTab, {
        army: makeArmy({
          edition: '10th',
          battleline: [makeUnit('t1', 'Tactical Squad', { abilities: ['Bolter Drill'] })],
        }),
        onBack: noop,
      })
    );
    expect(tenthHtml).toContain('Bolter Drill');
    expect(tenthHtml).not.toContain('Detachment Stratagems');
    expect(tenthHtml).not.toContain('Core Stratagems');
  });
});
