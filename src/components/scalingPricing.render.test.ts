import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Unit } from '../types/army';
import ArmyUnitRow from './ArmyUnitRow';
import AvailableUnitRow from './AvailableUnitRow';

const STATS = {
  movement: 6,
  toughness: 4,
  save: 3,
  wounds: 2,
  leadership: 7,
  objectiveControl: 2,
};

const baseUnit: Unit = {
  id: 'u1',
  name: 'Scaling Squad',
  faction: 'Space Marines',
  role: 'ELITES',
  basePoints: 100,
  totalPoints: 130,
  stats: STATS,
  options: [],
  weapons: [],
  abilities: [],
  quantity: 1,
};

const noop = (): void => {};

const renderArmyRow = (unit: Unit, copyOrdinal?: number): string =>
  renderToStaticMarkup(
    React.createElement(ArmyUnitRow, {
      unit,
      category: 'Other Datasheets',
      copyOrdinal,
      isMenuOpen: false,
      onSelect: noop,
      onToggleMenu: noop,
      onCloseMenu: noop,
      onDuplicate: noop,
      onMakeWarlord: noop,
      onDelete: noop,
    })
  );

describe('ArmyUnitRow copy ordinal badge (task 28.40)', () => {
  it('renders Copy #2 and Copy #3 badges when copyOrdinal is passed', () => {
    expect(renderArmyRow(baseUnit, 2)).toContain('Copy #2');
    expect(renderArmyRow(baseUnit, 3)).toContain('Copy #3');
  });

  it('omits the Copy badge when copyOrdinal is undefined (10th units and stubs)', () => {
    expect(renderArmyRow(baseUnit)).not.toContain('Copy #');
    expect(renderArmyRow({ ...baseUnit, missingDatasheet: true, totalPoints: 0 })).not.toContain(
      'Copy #'
    );
  });
});

describe('AvailableUnitRow next-copy price (task 28.40)', () => {
  it('renders the supplied next-copy price when provided', () => {
    const html = renderToStaticMarkup(
      React.createElement(AvailableUnitRow, { unit: baseUnit, price: 145, onAdd: noop })
    );
    expect(html).toContain('145 pts');
    expect(html).not.toContain('100 pts');
  });

  it('falls back to getUnitPickerPrice(unit) when price is omitted', () => {
    const html = renderToStaticMarkup(
      React.createElement(AvailableUnitRow, { unit: baseUnit, onAdd: noop })
    );
    expect(html).toContain('100 pts');
  });
});
