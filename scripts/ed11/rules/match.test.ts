import { describe, expect, it } from 'vitest';
import { parseRuleNames } from '../aliases';
import {
  cleanEnhancementName,
  isOnePerArmyName,
  isUpgradeName,
  joinGdcRuleParts,
  normalisePhases,
  normaliseTurn,
  ruleMatchKey,
  RuleNameAliases,
  shouldCompleteFromWahapedia,
  splitWahaStratagemDescription,
} from './match';

describe('ruleMatchKey', () => {
  it('strips parenthetical remarks, trailing upgrade, leading the, plurals, and spaces', () => {
    expect(ruleMatchKey('The Lantern Bearers (Upgrade)')).toBe('lanternbearer');
    expect(ruleMatchKey('Lantern Bearer (Aura)')).toBe('lanternbearer');
    expect(ruleMatchKey('Glow-Lamp (one per army) (Upgrade)')).toBe('glowlamp');
  });
});

describe('enhancement name helpers', () => {
  it('strips (Upgrade) and (one per army) while keeping (Aura)', () => {
    expect(cleanEnhancementName('Bright Aura (Aura) (Upgrade)')).toBe('Bright Aura (Aura)');
    expect(cleanEnhancementName('Solo Lamp (one per army) (Upgrade)')).toBe('Solo Lamp');
    expect(isUpgradeName('Bright Aura (Upgrade)')).toBe(true);
    expect(isUpgradeName('Bright Aura (Aura)')).toBe(false);
    expect(isOnePerArmyName('Solo Lamp (one per army) (Upgrade)')).toBe(true);
    expect(isOnePerArmyName('Solo Lamp (Upgrade)')).toBe(false);
  });
});

describe('parseRuleNames and RuleNameAliases', () => {
  it('rejects duplicate triples and duplicate (officialId, source) pairs', () => {
    const base = { officialId: 'e1', source: 'kdc', sourceName: 'Alt Name', reason: 'typo' };
    expect(() =>
      parseRuleNames(JSON.stringify({ ruleNames: [base, base] }), 'aliases.json')
    ).toThrow(/duplicate ruleNames entry/);
    expect(() =>
      parseRuleNames(
        JSON.stringify({ ruleNames: [base, { ...base, sourceName: 'Other Name' }] }),
        'aliases.json'
      )
    ).toThrow(/duplicate ruleNames entry/);
  });

  it('tracks used and unused ruleNames aliases', () => {
    const aliases = new RuleNameAliases([
      { officialId: 'e1', source: 'wahapedia', sourceName: 'Spelled Wrong', reason: 'typo' },
      { officialId: 'e2', source: 'gdc', sourceName: 'Never Seen', reason: 'unused' },
    ]);
    expect(aliases.matches('e1', 'wahapedia', 'Spelled Right', 'Spelled Wrong')).toBe(true);
    expect(aliases.unused().map((e) => e.officialId)).toEqual(['e2']);
  });
});

describe('Q8 joinGdcRuleParts and shouldCompleteFromWahapedia', () => {
  it('joins non-image parts in order and flags empty titled parts', () => {
    const res = joinGdcRuleParts([
      { order: 2, type: 'text', title: 'Empty Section', text: '' },
      { order: 3, type: 'image', title: 'Diagram', text: 'skip' },
      { order: 1, type: 'text', title: 'Intro', subTitle: 'Sub', text: 'Body text.' },
    ]);
    expect(res.hasEmptyTitledPart).toBe(true);
    expect(res.text).toBe('Intro\nSub\nBody text.\nEmpty Section');
  });

  it('detects strict substring and empty titled parts', () => {
    expect(shouldCompleteFromWahapedia('Short rule', 'Short rule and extra table', false)).toBe(true);
    expect(shouldCompleteFromWahapedia('Complete rule', 'Complete rule', false)).toBe(false);
    expect(shouldCompleteFromWahapedia('Different text', 'Other text', true)).toBe(true);
    expect(shouldCompleteFromWahapedia('Some text', '', true)).toBe(false);
  });
});

describe('normaliseTurn, normalisePhases, splitWahaStratagemDescription', () => {
  it('normalises turns from all three sources', () => {
    expect(normaliseTurn('your-turn')).toBe('your');
    expect(normaliseTurn('Your turn')).toBe('your');
    expect(normaliseTurn('opponents')).toBe('opponent');
    expect(normaliseTurn('Opponent’s turn')).toBe('opponent');
    expect(normaliseTurn('Either player’s turn')).toBe('either');
    expect(normaliseTurn('unknown')).toBeNull();
  });

  it('expands any to ordered five phases and sorts subsets', () => {
    expect(normalisePhases(['any'])).toEqual([
      'command',
      'movement',
      'shooting',
      'charge',
      'fight',
    ]);
    expect(normalisePhases('Shooting or Fight phase')).toEqual(['shooting', 'fight']);
    expect(normalisePhases(['fight', 'shooting'])).toEqual(['shooting', 'fight']);
  });

  it('splits Wahapedia HTML stratagem descriptions cleanly', () => {
    const html =
      '<b>WHEN:</b> Your turn. <b>TARGET:</b> One unit. <b>EFFECT:</b> Add 1. <b>RESTRICTIONS:</b> Once per battle.';
    expect(splitWahaStratagemDescription(html)).toEqual({
      when: 'Your turn.',
      target: 'One unit.',
      effect: 'Add 1.',
      restrictions: 'Once per battle.',
    });
  });
});
