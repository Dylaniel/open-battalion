import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BattleModeRule } from '../utils/battleModeRules';
import BattleModeNoPhaseRules from './BattleModeNoPhaseRules';
import BattleModeRuleList from './BattleModeRuleList';
import UnitAbilitiesSection from './UnitAbilitiesSection';

describe('selectable ability grouping rendering', () => {
  it('renders grouped abilities under `<group> (choose one)` in UnitAbilitiesSection', () => {
    const html = renderToStaticMarkup(
      React.createElement(UnitAbilitiesSection, {
        abilities: [
          'Leader',
          { name: 'First Pick', description: 'Text A.', group: 'War Aspects' },
          { name: 'Second Pick', description: 'Text B.', group: 'War Aspects' },
        ],
      })
    );
    expect(html).toContain('War Aspects (choose one)');
    expect(html).toContain('Leader');
    expect(html).toContain('First Pick:');
    expect(html).toContain('Second Pick:');
  });

  it('renders grouped rules under `<group> (choose one)` in BattleModeRuleList and BattleModeNoPhaseRules', () => {
    const rules: BattleModeRule[] = [
      {
        unitName: 'Test Champion',
        ruleName: 'Aspect One',
        description: 'Effect one.',
        group: 'War Aspects',
        source: 'Ability',
        phases: [],
      },
      {
        unitName: 'Test Champion',
        ruleName: 'Aspect Two',
        description: 'Effect two.',
        group: 'War Aspects',
        source: 'Ability',
        phases: [],
      },
      {
        unitName: 'Test Champion',
        ruleName: 'Passive Rule',
        source: 'Ability',
        phases: [],
      },
    ];
    const listHtml = renderToStaticMarkup(React.createElement(BattleModeRuleList, { rules }));
    expect(listHtml).toContain('War Aspects (choose one)');
    expect(listHtml).toContain('Aspect One');
    expect(listHtml).toContain('Aspect Two');
    expect(listHtml).toContain('Passive Rule');

    const noPhaseHtml = renderToStaticMarkup(
      React.createElement(BattleModeNoPhaseRules, { rules, openByDefault: true })
    );
    expect(noPhaseHtml).toContain('War Aspects (choose one)');
    expect(noPhaseHtml).toContain('3 to check in any phase');
  });

  it('renders 2 separate (choose one) boxes of 3 rules each for duplicate Raiders', () => {
    const raiderRules = (unitId: string): BattleModeRule[] => [
      {
        unitId,
        unitName: 'Raider',
        ruleName: 'Option 1',
        group: 'Vanguard',
        source: 'Ability',
        phases: [],
      },
      {
        unitId,
        unitName: 'Raider',
        ruleName: 'Option 2',
        group: 'Vanguard',
        source: 'Ability',
        phases: [],
      },
      {
        unitId,
        unitName: 'Raider',
        ruleName: 'Option 3',
        group: 'Vanguard',
        source: 'Ability',
        phases: [],
      },
    ];
    const html = renderToStaticMarkup(
      React.createElement(BattleModeRuleList, {
        rules: [...raiderRules('raider-1'), ...raiderRules('raider-2')],
      })
    );
    const sections = html.split('Vanguard (choose one)');
    expect(sections).toHaveLength(3);
    for (const box of sections.slice(1)) {
      expect(box).toContain('Option 1');
      expect(box).toContain('Option 2');
      expect(box).toContain('Option 3');
    }
  });
});
