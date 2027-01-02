import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Army, DetachmentMeta } from '../types/army';
import ArmyCard from './ArmyCard';
import ArmyHeaderCard from './ArmyHeaderCard';
import BattleSizePicker from './BattleSizePicker';
import DetachmentPicker from './DetachmentPicker';

const noop = (): void => {};

const META: readonly DetachmentMeta[] = [
  {
    id: 'gladius',
    name: 'Gladius Task Force',
    dpCost: 3,
    forceDispositions: ['TAKE AND HOLD', 'PURGE THE FOE'],
    uniqueTags: [],
    enhancements: [],
  },
  {
    id: 'assault-brethren',
    name: 'Assault Brethren',
    dpCost: 1,
    forceDispositions: ['TAKE AND HOLD'],
    uniqueTags: ['DOCTRINES'],
    enhancements: [],
  },
  {
    id: 'devastator-brethren',
    name: 'Devastator Brethren',
    dpCost: 1,
    forceDispositions: ['PURGE THE FOE'],
    uniqueTags: ['DOCTRINES'],
    enhancements: [],
  },
];

const makeArmy = (extra: Partial<Army> = {}): Army => ({
  id: 'a1',
  armyName: 'Test Force',
  edition: '10th',
  faction: 'Orks',
  detachment: 'War Horde',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...extra,
});

describe('multi-detachment and battle size SSR rendering', () => {
  it('renders BattleSizePicker presets with aria-pressed on the active size', () => {
    const html = renderToStaticMarkup(
      React.createElement(BattleSizePicker, {
        value: 'incursion',
        onSelect: noop,
      })
    );
    expect(html).toContain('Incursion 1,000');
    expect(html).toContain('Strike Force 2,000');
    expect(html).toContain('Custom');
    expect(html).toContain('aria-pressed="true"');
  });

  it('renders DetachmentPicker badges, single-3DP Incursion status, and refusal reason', () => {
    const incursionHtml = renderToStaticMarkup(
      React.createElement(DetachmentPicker, {
        faction: 'Space Marines',
        selected: ['Gladius Task Force'],
        options: META.map((m) => m.name),
        metaList: META,
        battleSize: 'incursion',
        points: 1000,
        onChange: noop,
      })
    );
    expect(incursionHtml).toContain('3 / 2 DP (single 3DP allowed)');
    expect(incursionHtml).toContain('TAKE AND HOLD');
    expect(incursionHtml).toContain('UNIQUE: DOCTRINES');
    expect(incursionHtml).toContain('Requires 4 DP, exceeding the 2 DP budget.');

    const customHtml = renderToStaticMarkup(
      React.createElement(DetachmentPicker, {
        faction: 'Space Marines',
        selected: ['Assault Brethren'],
        options: META.map((m) => m.name),
        metaList: META,
        battleSize: 'custom',
        points: 3000,
        onChange: noop,
      })
    );
    expect(customHtml).toContain('1 DP (no limit)');
    expect(customHtml).toContain('Conflicts with Assault Brethren (UNIQUE: DOCTRINES).');
  });

  it('keeps 10th ArmyHeaderCard and ArmyCard singular and shows multiple 11th detachments cleanly', () => {
    const tenth = makeArmy();
    expect(
      renderToStaticMarkup(React.createElement(ArmyHeaderCard, { army: tenth, onEdit: noop }))
    ).toContain('Detachment: War Horde');
    expect(
      renderToStaticMarkup(
        React.createElement(ArmyCard, {
          army: tenth,
          onDelete: noop,
          onView: noop,
          onEdit: noop,
          readOnly: false,
        })
      )
    ).toContain('Detachment: War Horde');

    const eleventh = makeArmy({
      edition: '11th',
      faction: 'Space Marines',
      detachment: 'Assault Brethren',
      detachments: ['Assault Brethren', 'Gladius Task Force'],
      battleSize: 'custom',
      points: 3000,
    });
    const headerHtml = renderToStaticMarkup(
      React.createElement(ArmyHeaderCard, { army: eleventh, onEdit: noop })
    );
    expect(headerHtml).toContain('Battle Size: Custom');
    expect(headerHtml).toContain('Detachments: Assault Brethren, Gladius Task Force');
    const cardHtml = renderToStaticMarkup(
      React.createElement(ArmyCard, {
        army: eleventh,
        onDelete: noop,
        onView: noop,
        onEdit: noop,
        readOnly: false,
      })
    );
    expect(cardHtml).toContain('Detachments: Assault Brethren, Gladius Task Force');
  });
});
