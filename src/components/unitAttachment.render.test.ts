import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Army, Unit } from '../types/army';
import ArmyUnitRow from './ArmyUnitRow';
import AttachUnitDialog from './AttachUnitDialog';
import UnitMenu from './UnitMenu';

const STATS = {
  movement: 6,
  toughness: 4,
  save: 3,
  wounds: 2,
  leadership: 7,
  objectiveControl: 1,
};

const makeUnit = (id: string, overrides: Partial<Unit> = {}): Unit => ({
  id,
  datasheetId: overrides.datasheetId ?? id,
  name: overrides.name ?? `Unit ${id}`,
  faction: 'Space Marines',
  role: 'ELITES',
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
  id: 'a-11',
  armyName: 'Test 11th',
  edition: '11th',
  faction: 'Space Marines',
  detachment: 'Gladius',
  detachments: ['Gladius'],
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

describe('Unit attachment SSR (task 28.53)', () => {
  const intercessors = makeUnit('bg-1', {
    datasheetId: 'intercessor-squad',
    name: 'Intercessor Squad',
    role: 'TROOPS',
  });
  const hellblasters = makeUnit('bg-2', {
    datasheetId: 'hellblaster-squad',
    name: 'Hellblaster Squad',
    role: 'ELITES',
  });
  const captain = makeUnit('ldr-1', {
    datasheetId: 'captain',
    name: 'Captain',
    role: 'HQ',
    isLeader: true,
    leaderTargets: [
      { name: 'Intercessor Squad', targetId: 'intercessor-squad', targetFaction: 'space-marines' },
    ],
  });
  const apothecary = makeUnit('sup-1', {
    datasheetId: 'apothecary',
    name: 'Apothecary',
    role: 'HQ',
    isSupport: true,
    supportTargets: [
      { name: 'Intercessor Squad', targetId: 'intercessor-squad', targetFaction: 'space-marines' },
    ],
  });

  it('renders Attached to badge and Unattached Support hint on ArmyUnitRow', () => {
    const attachedHtml = renderToStaticMarkup(
      React.createElement(ArmyUnitRow, {
        unit: { ...captain, attachedToUnitId: intercessors.id },
        category: 'Characters',
        edition: '11th',
        attachedToName: intercessors.name,
        isMenuOpen: false,
        onSelect: noop,
        onToggleMenu: noop,
        onCloseMenu: noop,
        onDuplicate: noop,
        onMakeWarlord: noop,
        onDelete: noop,
      })
    );
    expect(attachedHtml).toContain('Attached to Intercessor Squad');

    const unattachedSupportHtml = renderToStaticMarkup(
      React.createElement(ArmyUnitRow, {
        unit: apothecary,
        category: 'Characters',
        edition: '11th',
        isMenuOpen: false,
        onSelect: noop,
        onToggleMenu: noop,
        onCloseMenu: noop,
        onDuplicate: noop,
        onMakeWarlord: noop,
        onDelete: noop,
      })
    );
    expect(unattachedSupportHtml).toContain('Unattached Support');

    const stubSupportHtml = renderToStaticMarkup(
      React.createElement(ArmyUnitRow, {
        unit: { ...apothecary, missingDatasheet: true },
        category: 'Characters',
        edition: '11th',
        isMenuOpen: false,
        onSelect: noop,
        onToggleMenu: noop,
        onCloseMenu: noop,
        onDuplicate: noop,
        onMakeWarlord: noop,
        onDelete: noop,
      })
    );
    expect(stubSupportHtml).not.toContain('Unattached Support');
  });

  it('shows Attach to... and Detach in UnitMenu only for 11th Leader/Support units', () => {
    const eleventhLeader = renderToStaticMarkup(
      React.createElement(UnitMenu, {
        unit: { ...captain, attachedToUnitId: intercessors.id },
        category: 'Characters',
        edition: '11th',
        attachedToName: intercessors.name,
        onOpenAttach: noop,
        onDetach: noop,
        onDuplicate: noop,
        onMakeWarlord: noop,
        onDelete: noop,
        onCloseMenu: noop,
      })
    );
    expect(eleventhLeader).toContain('Attach to...');
    expect(eleventhLeader).toContain('Detach');

    const tenthLeader = renderToStaticMarkup(
      React.createElement(UnitMenu, {
        unit: captain,
        category: 'Characters',
        edition: '10th',
        onOpenAttach: noop,
        onDetach: noop,
        onDuplicate: noop,
        onMakeWarlord: noop,
        onDelete: noop,
        onCloseMenu: noop,
      })
    );
    expect(tenthLeader).not.toContain('Attach to...');
    expect(tenthLeader).not.toContain('Detach');

    const nonLeader = renderToStaticMarkup(
      React.createElement(UnitMenu, {
        unit: intercessors,
        category: 'Battleline',
        edition: '11th',
        onOpenAttach: noop,
        onDetach: noop,
        onDuplicate: noop,
        onMakeWarlord: noop,
        onDelete: noop,
        onCloseMenu: noop,
      })
    );
    expect(nonLeader).not.toContain('Attach to...');
  });

  it('renders AttachUnitDialog candidates with disabled reasons wired via aria-describedby', () => {
    const army = makeArmy({
      characters: [captain],
      battleline: [intercessors],
      otherDatasheets: [hellblasters],
    });
    const html = renderToStaticMarkup(
      React.createElement(AttachUnitDialog, {
        unit: captain,
        army,
        onAttach: noop,
        onCancel: noop,
      })
    );
    expect(html).toContain('Attach Captain');
    expect(html).toContain('Intercessor Squad');
    expect(html).toContain('Hellblaster Squad');
    expect(html).toContain('Captain cannot attach to Hellblaster Squad.');
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-describedby=');
  });
});
