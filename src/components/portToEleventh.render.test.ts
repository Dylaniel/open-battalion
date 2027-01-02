import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Army, Unit } from '../types/army';
import { planPortToEleventh } from '../utils/portToEleventh';
import ArmyCard from './ArmyCard';
import ImportArmyActions from './ImportArmyActions';
import ImportArmyPanel from './ImportArmyPanel';
import PortToEleventhModal from './PortToEleventhModal';

const noop = (): void => {};

const makeArmy = (overrides: Partial<Army> = {}): Army => ({
  id: 'a1',
  armyName: 'Port Test Force',
  edition: '10th',
  faction: 'Space Marines',
  detachment: 'Gladius Task Force',
  points: 1000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...overrides,
});

const makeUnit = (overrides: Partial<Unit> = {}): Unit => ({
  id: 'u1',
  datasheetId: 'u1',
  roster: 'Space Marines',
  name: 'Eradicator Squad',
  faction: 'Space Marines',
  role: 'HEAVY_SUPPORT',
  basePoints: 100,
  totalPoints: 100,
  stats: {
    movement: '5"',
    toughness: 6,
    save: '3+',
    wounds: 3,
    leadership: '6+',
    objectiveControl: 1,
  },
  options: [],
  selectedOptions: [],
  weapons: [],
  abilities: [],
  ...overrides,
});

describe('Port to 11th SSR rendering', () => {
  it('shows Port to 11th button on ArmyCard only for 10th-edition armies when allowed', () => {
    const tenthHtml = renderToStaticMarkup(
      React.createElement(ArmyCard, {
        army: makeArmy({ edition: '10th' }),
        onDelete: noop,
        onView: noop,
        onEdit: noop,
        onPort: noop,
        readOnly: false,
      })
    );
    expect(tenthHtml).toContain('Port to 11th');

    const eleventhHtml = renderToStaticMarkup(
      React.createElement(ArmyCard, {
        army: makeArmy({ edition: '11th', detachments: ['Gladius Task Force'] }),
        onDelete: noop,
        onView: noop,
        onEdit: noop,
        onPort: noop,
        readOnly: false,
      })
    );
    expect(eleventhHtml).not.toContain('Port to 11th');

    const readOnlyHtml = renderToStaticMarkup(
      React.createElement(ArmyCard, {
        army: makeArmy({ edition: '10th' }),
        onDelete: noop,
        onView: noop,
        onEdit: noop,
        onPort: noop,
        readOnly: true,
      })
    );
    expect(readOnlyHtml).not.toContain('Port to 11th');
  });

  it('renders PortToEleventhModal summary and all 4 gap categories', () => {
    const source = makeArmy({
      otherDatasheets: [
        makeUnit({ id: 'er1', name: 'Eradicator Squad' }),
        makeUnit({ id: 'rm1', name: 'Removed Tank' }),
      ],
    });
    const plan = planPortToEleventh(source, [
      makeUnit({ id: 'e-hb', name: 'Eradicator Squad with heavy bolters' }),
      makeUnit({ id: 'e-mr', name: 'Eradicator Squad with melta rifles' }),
    ]);

    const html = renderToStaticMarkup(
      React.createElement(PortToEleventhModal, {
        sourceArmy: source,
        armyCount: 1,
        onCancel: noop,
        onSaved: noop,
        initialPlan: plan,
      })
    );
    expect(html).toContain('Port to 11th: Port Test Force');
    expect(html).toContain('1. Battle Size &amp; Detachments');
    expect(html).toContain('Matched detachment &quot;Gladius Task Force&quot;');
    expect(html).toContain('2. Datasheets');
    expect(html).toContain('3. Wargear, Squad Size &amp; Points');
    expect(html).toContain('4. 11th-Edition Requirements');
    expect(html).toContain('Eradicator Squad with heavy bolters');
    expect(html).toContain('Eradicator Squad with melta rifles');
    expect(html).toContain('Removed Tank');
    expect(html).toContain('Save 11th Copy');
  });

  it('renders ImportArmyPanel toggle and ImportArmyActions port option on 11th tab', () => {
    const panelHtml = renderToStaticMarkup(
      React.createElement(ImportArmyPanel, {
        armyCount: 1,
        onImported: noop,
        edition: '11th',
        onPortFrom10th: noop,
      })
    );
    expect(panelHtml).toContain('Import Army from JSON');

    const actionsHtml = renderToStaticMarkup(
      React.createElement(ImportArmyActions, {
        disabled: false,
        importing: false,
        importLabel: 'Import as 10th & Switch',
        showPortOption: true,
        onImport: noop,
        onPort: noop,
      })
    );
    expect(actionsHtml).toContain('Port to 11th (without saving 10th)');
    expect(actionsHtml).toContain('Import as 10th &amp; Switch');
  });
});
