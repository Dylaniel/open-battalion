import { describe, it, expect } from 'vitest';
import type { Army, DetachmentBonus, GamePhase, Unit } from '../types/army';
import { getBattleModeRules, groupBattleModeRules, type BattleModeRule } from './battleModeRules';
import { HERO, heroWith } from './testCrucibleUnit';
import { itemGroup, itemUnit } from './testItemUnit';

// Every name and text here is invented.
const unit = (name: string, extra: Partial<Unit> = {}): Unit => ({
  id: name,
  name,
  faction: 'Test Guild',
  role: 'TROOPS',
  basePoints: 0,
  stats: {
    movement: 0,
    toughness: 0,
    save: 0,
    wounds: 0,
    leadership: 0,
    objectiveControl: 0,
  },
  options: [],
  weapons: [],
  abilities: [],
  ...extra,
});

const army = (units: Unit[], extra: Partial<Army> = {}): Army => ({
  id: 'a',
  armyName: 'Test army',
  edition: '10th',
  faction: 'Test Guild',
  detachment: 'Bakers',
  points: 2000,
  characters: [],
  battleline: units,
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...extra,
});

const bonus = (name: string, key: string, description = 'Sturdy boots.'): DetachmentBonus => ({
  validationKeys: [key],
  name,
  description,
  phase: [],
});

const names = (rules: BattleModeRule[]): string[] => rules.map((rule) => rule.ruleName);

const cooks = unit('Soup Cooks', {
  abilities: [
    { name: 'Ladle', description: 'In your Shooting phase, serve soup.' },
    { name: 'Apron', description: 'This crew has a stout apron.' },
    { name: 'Both', description: 'In your Shooting phase or the Fight phase, stir.' },
  ],
});

describe('getBattleModeRules by phase', () => {
  it('lists every rule for "All", in order, with nothing set aside', () => {
    const result = getBattleModeRules(army([cooks]), 'All');
    expect(names(result.forPhase)).toEqual(['Ladle', 'Apron', 'Both']);
    expect(result.noPhase).toEqual([]);
  });

  it('separates the rules for the phase from those with none', () => {
    const result = getBattleModeRules(army([cooks]), 'Shooting');
    expect(names(result.forPhase)).toEqual(['Ladle', 'Both']);
    expect(names(result.noPhase)).toEqual(['Apron']);
  });

  it('lists a rule of several phases in each, and keeps the no-phase group in every phase', () => {
    const result = getBattleModeRules(army([cooks]), 'Fight');
    expect(names(result.forPhase)).toEqual(['Both']);
    expect(names(result.noPhase)).toEqual(['Apron']);
    const charge = getBattleModeRules(army([cooks]), 'Charge');
    expect(charge.forPhase).toEqual([]);
    expect(names(charge.noPhase)).toEqual(['Apron']);
  });

  it('does not take a phase from words that only say how long something lasts', () => {
    const lamps = unit('Lamp Lighters', {
      abilities: [{ name: 'Glow', description: 'Glows until the end of the Fight phase.' }],
    });
    expect(names(getBattleModeRules(army([lamps]), 'Fight').noPhase)).toEqual(['Glow']);
  });

  it('treats "any phase" as no phase', () => {
    const bells = unit('Bell Ringers', {
      abilities: [{ name: 'Peal', description: 'At the start of any phase, ring.' }],
    });
    const result = getBattleModeRules(army([bells]), 'Command');
    expect(result.forPhase).toEqual([]);
    expect(names(result.noPhase)).toEqual(['Peal']);
  });

  it('lets an explicit phase win over the text', () => {
    const clerks = unit('Clerks', {
      abilities: [
        { name: 'Stamp', description: 'In your Shooting phase, stamp.', phase: ['Command'] },
      ],
    });
    expect(names(getBattleModeRules(army([clerks]), 'Command').forPhase)).toEqual(['Stamp']);
    expect(getBattleModeRules(army([clerks]), 'Shooting').forPhase).toEqual([]);
    expect(getBattleModeRules(army([clerks]), 'Shooting').noPhase).toEqual([]);
  });

  it('lets an explicit "Any" win over a phase in the text', () => {
    // The data can say "Any", which the `GamePhase` type leaves out.
    const any = ['Any'] as unknown as GamePhase[];
    const clerks = unit('Clerks', {
      abilities: [{ name: 'Seal', description: 'In your Shooting phase, seal.', phase: any }],
    });
    const result = getBattleModeRules(army([clerks]), 'Shooting');
    expect(result.forPhase).toEqual([]);
    expect(names(result.noPhase)).toEqual(['Seal']);
  });

  it('shows a string ability as one with no phase', () => {
    const porters = unit('Porters', { abilities: ['Heavy Lifting'] });
    const [rule] = getBattleModeRules(army([porters]), 'Movement').noPhase;
    expect(rule).toMatchObject({ ruleName: 'Heavy Lifting', phases: [] });
    expect('description' in rule).toBe(false);
  });

  it('shows nothing for a unit whose datasheet is missing', () => {
    const stub = unit('Lost Crew', { abilities: ['Old'], missingDatasheet: true });
    const result = getBattleModeRules(army([stub]), 'All');
    expect(result.forPhase).toEqual([]);
  });
});

describe('getBattleModeRules with prose-free rules', () => {
  const allText = (rules: BattleModeRule[]): string[] =>
    rules.flatMap((rule) => (rule.description === undefined ? [] : [rule.description]));

  it('puts a rule with a phase and no text in that phase only', () => {
    const gunners = unit('Gunners', {
      abilities: [{ name: 'Volley', phase: ['Shooting'] }, 'Steady'],
    });
    const shooting = getBattleModeRules(army([gunners]), 'Shooting');
    expect(names(shooting.forPhase)).toEqual(['Volley']);
    expect(names(shooting.noPhase)).toEqual(['Steady']);
    const fight = getBattleModeRules(army([gunners]), 'Fight');
    expect(fight.forPhase).toEqual([]);
    expect(names(fight.noPhase)).toEqual(['Steady']);
    expect(shooting.forPhase[0].phases).toEqual(['Shooting']);
    expect('description' in shooting.forPhase[0]).toBe(false);
  });

  it('lists a rule with no phase and no text under every phase and "All"', () => {
    const porters = unit('Porters', { abilities: [{ name: 'Carry' }, 'Haul'] });
    for (const phase of ['Command', 'Movement', 'Shooting', 'Charge', 'Fight'] as const) {
      expect(names(getBattleModeRules(army([porters]), phase).noPhase)).toEqual(['Carry', 'Haul']);
    }
    const all = getBattleModeRules(army([porters]), 'All');
    expect(names(all.forPhase)).toEqual(['Carry', 'Haul']);
    expect(all.noPhase).toEqual([]);
  });

  it('never makes up text for a bare string or a rule without any', () => {
    const porters = unit('Porters', {
      abilities: ['Haul', { name: 'Carry' }, { name: 'Blank', description: '  ' }],
    });
    const rules = getBattleModeRules(army([porters]), 'All').forPhase;
    expect(allText(rules)).toEqual([]);
    expect(JSON.stringify(rules)).not.toContain('See datasheet');
  });

  it('treats an explicit "Any" as no phase when there is no text', () => {
    const any = ['Any'] as unknown as GamePhase[];
    const clerks = unit('Clerks', { abilities: [{ name: 'Seal', phase: any }] });
    const result = getBattleModeRules(army([clerks]), 'Shooting');
    expect(result.forPhase).toEqual([]);
    expect(names(result.noPhase)).toEqual(['Seal']);
  });

  it('still reads the text for an empty phase list', () => {
    const cooks2 = unit('Stewards', {
      abilities: [{ name: 'Ladle', description: 'In your Shooting phase, serve soup.', phase: [] }],
    });
    const result = getBattleModeRules(army([cooks2]), 'Shooting');
    expect(names(result.forPhase)).toEqual(['Ladle']);
    expect(result.forPhase[0].description).toBe('In your Shooting phase, serve soup.');
  });

  it('keeps the phase of a detachment bonus that has no text', () => {
    const smiths = unit('Smiths', {
      detachmentBonuses: [{ validationKeys: ['Bakers'], name: 'Anvil', phase: ['Fight'] }],
    });
    const fight = getBattleModeRules(army([smiths]), 'Fight');
    expect(names(fight.forPhase)).toEqual(['Anvil']);
    expect('description' in fight.forPhase[0]).toBe(false);
    expect(getBattleModeRules(army([smiths]), 'Shooting').forPhase).toEqual([]);
    expect(getBattleModeRules(army([smiths]), 'Shooting').noPhase).toEqual([]);
  });

  it('lists a [Crucible] pick ability with only a name and phase, once resolved', () => {
    const hero = heroWith('sky');
    hero.modelGroups![HERO].availableOptions.find((o) => o.id === 'sky')!.effect = {
      abilities: [{ name: 'Swoop', phase: ['Charge'] }],
    };
    const result = getBattleModeRules(army([hero]), 'Charge');
    expect(names(result.forPhase)).toEqual(['Swoop']);
    expect(names(result.noPhase)).toEqual(['Leader', 'Born Here']);
    expect('description' in result.forPhase[0]).toBe(false);
  });
});

describe('getBattleModeRules detachment bonuses', () => {
  const smiths = unit('Smiths', {
    detachmentBonuses: [
      bonus('Anvil', 'Bakers', 'At the start of the Fight phase, strike.'),
      bonus('Bellows', 'Brewers'),
    ],
    weapons: [
      {
        name: 'Hammer',
        range: 0,
        id: 'hammer',
        type: 'Melee',
        attacks: 1,
        weaponSkill: 3,
        strength: 4,
        armourPenetration: 0,
        damage: 1,
        abilities: [],
        detachmentBonuses: [bonus('Temper', 'Bakers'), bonus('Quench', 'Brewers')],
      },
    ],
  });

  it('lists the unit and weapon bonuses of the army’s detachment', () => {
    const rules = getBattleModeRules(army([smiths]), 'All').forPhase;
    expect(rules.map((rule) => [rule.ruleName, rule.source, rule.weaponName])).toEqual([
      ['Anvil', 'Unit Detachment Bonus', undefined],
      ['Temper', 'Weapon Detachment Bonus', 'Hammer'],
    ]);
  });

  it('places a bonus by its text, or by its own phase when it has one', () => {
    expect(names(getBattleModeRules(army([smiths]), 'Fight').forPhase)).toEqual(['Anvil']);
    const timed = unit('Coopers', {
      detachmentBonuses: [{ ...bonus('Hoop', 'Bakers'), phase: ['Charge'] }],
    });
    expect(names(getBattleModeRules(army([timed]), 'Charge').forPhase)).toEqual(['Hoop']);
  });

  it('matches one detachment key or several', () => {
    const one = getBattleModeRules(army([smiths]), 'All', 'Brewers').forPhase;
    expect(names(one)).toEqual(['Bellows', 'Quench']);
    const two = getBattleModeRules(army([smiths]), 'All', ['Bakers', 'Brewers']).forPhase;
    expect(names(two)).toEqual(['Anvil', 'Bellows', 'Temper', 'Quench']);
    expect(getBattleModeRules(army([smiths]), 'All', []).forPhase).toEqual([]);
  });
});

describe('getBattleModeRules Core Stratagems', () => {
  const eleventh = army([], { edition: '11th' });
  const headings = (phase: 'All' | 'Command' | 'Fight') =>
    getBattleModeRules(eleventh, phase).stratagems.map((entry) => entry.heading);

  it('lists all ten for "All"', () => {
    expect(headings('All')).toHaveLength(10);
  });

  it('lists those usable in the chosen phase, any-phase ones included', () => {
    expect(headings('Command')).toEqual(['Command Re-Roll', 'Insane Bravery']);
    expect(headings('Fight')).toEqual(['Command Re-Roll', 'Epic Challenge', 'Counteroffensive']);
  });

  it('lists none for a 10th edition army', () => {
    expect(getBattleModeRules(army([cooks]), 'All').stratagems).toEqual([]);
    expect(getBattleModeRules(army([cooks]), 'Fight').stratagems).toEqual([]);
  });
});

describe('getBattleModeRules and the chapter rule', () => {
  const marine = unit('Marine', {
    roster: 'Space Marines',
    abilities: ['Oath of Moment', 'Templar Vows'],
  });

  it('lists the one the army has', () => {
    const vows = army([marine], { faction: 'Space Marines', subFaction: 'Black Templars' });
    expect(names(getBattleModeRules(vows, 'All').forPhase)).toEqual(['Templar Vows']);
    const oath = army([marine], { faction: 'Space Marines' });
    expect(names(getBattleModeRules(oath, 'All').forPhase)).toEqual(['Oath of Moment']);
  });

  it('lists one for an allied unit too', () => {
    const allied = army([], { alliedUnits: [marine] });
    expect(names(getBattleModeRules(allied, 'All').forPhase)).toEqual(['Oath of Moment']);
  });
});

describe('saves that items give', () => {
  const guard = (bearers: number): Unit => ({
    ...itemUnit([
      itemGroup('troop', [3, 3], [{ id: 'arm', options: ['shield'] }], {
        itemEffects: [
          { name: 'Ward', set: { invulnerableSave: '5+' }, optionIds: ['shield'] },
          { name: 'Plate', set: { wounds: 9 }, optionIds: ['shield'] },
        ],
      }),
    ]),
    wargear: { troop: { shield: bearers } },
  });
  const cards = (unit: Unit, extra: Partial<Army> = {}): string[] =>
    names(getBattleModeRules(army([unit], extra), 'Fight').noPhase);

  it('lists the save all hold as the statline has it, and nothing for other numbers', () => {
    expect(cards(guard(3))).toEqual(['Invulnerable Save 5+']);
  });

  it('names the item and its number where only some hold it', () => {
    expect(cards(guard(2))).toEqual(['Invulnerable Save 5+ (Ward ×2)']);
  });

  it('gives no card for a save only a type with no models would have', () => {
    const squad = itemUnit([
      itemGroup('troop', [3, 3]),
      itemGroup('guard', [0, 2], [], {
        itemEffects: [{ name: 'Ward', set: { invulnerableSave: '5+' } }],
      }),
      itemGroup('spare', [0, 2], [], {
        itemEffects: [{ name: 'Cloak', set: { invulnerableSave: '4+' }, against: 'ranged' }],
      }),
    ]);

    expect(cards({ ...squad, composition: { troop: 3, guard: 0, spare: 0 } })).toEqual([]);
    expect(cards({ ...squad, composition: { troop: 3, guard: 1, spare: 0 } })).toEqual([
      'Invulnerable Save 5+ (Guard)',
    ]);
  });

  it('gives no card for an item nobody holds, or for an 11th edition army', () => {
    expect(cards(guard(0))).toEqual([]);
    expect(cards(guard(3), { edition: '11th' })).toEqual([]);
  });

  it('carries optional group on BattleModeRule and keeps groups separated per unit', () => {
    const chosen = unit('Chosen Hero', {
      abilities: [
        { name: 'Option A', description: 'Do A.', group: 'Stances' },
        { name: 'Plain', description: 'Always on.' },
        { name: 'Option B', description: 'Do B.', group: 'Stances' },
      ],
    });
    const other = unit('Other Hero', {
      abilities: [{ name: 'Option C', description: 'Do C.', group: 'Stances' }],
    });
    const rules = getBattleModeRules(army([chosen, other]), 'All').forPhase;
    expect(rules.map((r) => [r.unitName, r.ruleName, r.group])).toEqual([
      ['Chosen Hero', 'Option A', 'Stances'],
      ['Chosen Hero', 'Plain', undefined],
      ['Chosen Hero', 'Option B', 'Stances'],
      ['Other Hero', 'Option C', 'Stances'],
    ]);
    const grouped = groupBattleModeRules(rules);
    expect(grouped).toHaveLength(3);
    expect(grouped[0]).toMatchObject({ kind: 'group', unitName: 'Chosen Hero', group: 'Stances' });
    expect(grouped[1]).toMatchObject({ kind: 'single', rule: { ruleName: 'Plain' } });
    expect(grouped[2]).toMatchObject({ kind: 'group', unitName: 'Other Hero', group: 'Stances' });
  });

  it('keeps duplicate copies of the same datasheet in separate groups by unitId', () => {
    const makeRaider = (id: string): Unit => ({
      ...unit('Raider', {
        abilities: [
          { name: 'Ability 1', description: 'One.', group: 'Vanguard' },
          { name: 'Ability 2', description: 'Two.', group: 'Vanguard' },
          { name: 'Ability 3', description: 'Three.', group: 'Vanguard' },
        ],
      }),
      id,
    });
    const rules = getBattleModeRules(
      army([makeRaider('raider-1'), makeRaider('raider-2')]),
      'All'
    ).forPhase;
    expect(rules).toHaveLength(6);
    expect(rules.slice(0, 3).every((r) => r.unitId === 'raider-1')).toBe(true);
    expect(rules.slice(3, 6).every((r) => r.unitId === 'raider-2')).toBe(true);

    const grouped = groupBattleModeRules(rules);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]).toMatchObject({
      kind: 'group',
      unitId: 'raider-1',
      unitName: 'Raider',
      group: 'Vanguard',
    });
    expect(grouped[1]).toMatchObject({
      kind: 'group',
      unitId: 'raider-2',
      unitName: 'Raider',
      group: 'Vanguard',
    });
    if (grouped[0].kind === 'group' && grouped[1].kind === 'group') {
      expect(grouped[0].rules).toHaveLength(3);
      expect(grouped[1].rules).toHaveLength(3);
    }

    // Legacy rules without unitId still fall back to grouping by unitName.
    const legacyGrouped = groupBattleModeRules([
      { unitName: 'Legacy', ruleName: 'A', group: 'Stance', source: 'Ability', phases: [] },
      { unitName: 'Legacy', ruleName: 'B', group: 'Stance', source: 'Ability', phases: [] },
      {
        unitId: 'Legacy',
        unitName: 'Other',
        ruleName: 'C',
        group: 'Stance',
        source: 'Ability',
        phases: [],
      },
    ]);
    expect(legacyGrouped).toHaveLength(2);
  });
});
