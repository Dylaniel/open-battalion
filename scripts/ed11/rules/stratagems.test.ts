import { describe, expect, it } from 'vitest';
import { buildStratagems } from './stratagems';
import { RuleNameAliases } from './match';

describe('buildStratagems', () => {
  const emptyAliases = new RuleNameAliases([]);

  it('omits category (Q11) and preserves gdc secondaryEffect and secondaryEffectCost', () => {
    const res = buildStratagems({
      scope: 'stratagem',
      faction: 'orks',
      ownerOfficialId: 'det-1',
      ownerName: 'Test Detachment',
      pathPrefix: 'detachments[det-1].stratagems',
      kdc: [
        {
          folder: 'orks',
          id: 'k1',
          name: 'Big Shout',
          detachmentId: 'det-k',
          cpCost: 1,
          playerTurn: 'your-turn',
          phases: ['shooting'],
          record: { category: 'Battle Tactic' },
        },
      ],
      gdc: [
        {
          file: 'orks',
          record: {
            id: 'g1',
            name: 'Big Shout',
            cost: 1,
            turn: 'your',
            phase: ['shooting'],
            type: 'Battle Tactic',
            when: 'Your Shooting phase.',
            target: 'One unit.',
            effect: 'Gain +1 to hit.',
            secondary_effect: 'Or gain +1 to wound.',
            secondary_effect_cost: 2,
          },
        },
      ],
      waha: [
        {
          id: 'w1',
          name: 'BIG SHOUT',
          cp_cost: '1',
          turn: 'Your turn',
          phase: 'Shooting phase',
          description:
            '<b>WHEN:</b> Your Shooting phase. <b>TARGET:</b> One unit. <b>EFFECT:</b> Gain +1 to hit. Or gain +1 to wound.',
        },
      ],
      aliases: emptyAliases,
    });

    expect(res.stratagems).toHaveLength(1);
    const strat = res.stratagems[0];
    expect('category' in strat).toBe(false);
    expect(strat.textSource).toBe('gdc');
    expect(strat.secondaryEffect).toBe('Or gain +1 to wound.');
    expect(strat.secondaryEffectCost).toBe(2);
    expect(res.items.some((i) => i.kind === 'stratagem-category')).toBe(false);
  });

  it('prefers Wahapedia wording for Q10 stratagems', () => {
    const res = buildStratagems({
      scope: 'stratagem',
      faction: 'adepta-sororitas',
      ownerOfficialId: 'det-2',
      ownerName: 'Flame Detachment',
      pathPrefix: 'detachments[det-2].stratagems',
      kdc: [],
      gdc: [
        {
          file: 'adeptasororitas',
          record: {
            id: 'g2',
            name: 'Carry Forth the Faithful',
            cost: 1,
            turn: 'your',
            phase: ['movement'],
            when: 'Gdc when.',
            target: 'Gdc target.',
            effect: 'Gdc effect.',
          },
        },
      ],
      waha: [
        {
          id: 'w2',
          name: 'CARRY FORTH THE FAITHFUL',
          cp_cost: '1',
          turn: 'Your turn',
          phase: 'Movement phase',
          description:
            '<b>WHEN:</b> Waha when. <b>TARGET:</b> Waha target. <b>EFFECT:</b> Waha effect.',
        },
      ],
      aliases: emptyAliases,
    });

    expect(res.stratagems[0].textSource).toBe('wahapedia');
    expect(res.stratagems[0].effect).toBe('Waha effect.');
  });

  it('requires at least two agreeing sources for cpCost, turn, and phases', () => {
    const single = buildStratagems({
      scope: 'stratagem',
      faction: 'chaos-daemons',
      ownerOfficialId: 'det-s',
      ownerName: 'Solo Detachment',
      pathPrefix: 'detachments[det-s].stratagems',
      kdc: [
        {
          folder: 'chaos-daemons',
          id: 'k-only',
          name: 'Lone Ploy',
          detachmentId: 'det-k',
          cpCost: 1,
          playerTurn: 'your-turn',
          phases: ['movement'],
          record: {},
        },
      ],
      gdc: [],
      waha: [],
      aliases: emptyAliases,
    });

    expect(single.stratagems[0].cpCost).toBeNull();
    expect(single.stratagems[0].turn).toBeNull();
    expect(single.stratagems[0].phases).toBeNull();
    expect(single.items.filter((i) => i.kind === 'stratagem-unknown')).toHaveLength(3);

    const split = buildStratagems({
      scope: 'stratagem',
      faction: 'orks',
      ownerOfficialId: 'det-p',
      ownerName: 'Split Detachment',
      pathPrefix: 'detachments[det-p].stratagems',
      kdc: [
        {
          folder: 'orks',
          id: 'k1',
          name: 'Split Ploy',
          detachmentId: 'det-k',
          cpCost: 1,
          playerTurn: 'your-turn',
          phases: ['shooting'],
          record: {},
        },
      ],
      gdc: [
        {
          file: 'orks',
          record: {
            id: 'g1',
            name: 'Split Ploy',
            cost: 2,
            turn: 'opponents',
            phase: ['fight'],
            effect: 'Effect.',
          },
        },
      ],
      waha: [],
      aliases: emptyAliases,
    });

    expect(split.stratagems[0].cpCost).toBeNull();
    expect(split.stratagems[0].turn).toBeNull();
    expect(split.stratagems[0].phases).toBeNull();
    expect(split.items.filter((i) => i.kind === 'stratagem-unknown')).toHaveLength(3);
    expect(split.items.map((i) => i.kind)).toEqual(
      expect.arrayContaining(['stratagem-cost', 'stratagem-turn', 'stratagem-phase'])
    );
  });

  it('emits no-stratagems note (not a gap) for Sanctified Orators, Brute Bosses, Wurrband', () => {
    for (const name of ['Sanctified Orators', 'Brute Bosses', 'Wurrband']) {
      const res = buildStratagems({
        scope: 'stratagem',
        faction: 'orks',
        ownerOfficialId: 'det-z',
        ownerName: name,
        pathPrefix: 'detachments[det-z].stratagems',
        kdc: [],
        gdc: [],
        waha: [],
        aliases: emptyAliases,
      });
      expect(res.stratagems).toEqual([]);
      expect(res.items).toHaveLength(1);
      expect(res.items[0].category).toBe('note');
      expect(res.items[0].kind).toBe('no-stratagems');
    }
  });
});
