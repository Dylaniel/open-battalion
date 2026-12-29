import { describe, expect, it } from 'vitest';
import { XMLParser } from 'fast-xml-parser';

import type { ModelGroup, SharedLimit } from '../../src/types/army';
import { attr, isNode, newDiagnostics } from './common';
import type { IndexedNode, RunDiagnostics, SourceIndex, XmlNode } from './common';
import { attachLimits } from './limits';
import type { LimitModelInput } from './limits';
import { readSharedLimits, span } from './sharedLimits';
import { buildWargear } from './wargear';

/* Small invented BSData fragments, run through the parser's own wargear and limit steps. */

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  trimValues: false,
});

const indexOf = (body: string): SourceIndex => {
  const byId = new Map<string, IndexedNode>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isNode(node)) return;
    const id = attr(node, 'id');
    if (id !== undefined && !byId.has(id)) byId.set(id, { node, file: 'test.cat' });
    Object.keys(node).forEach((key) => {
      if (key.indexOf('@_') !== 0) walk(node[key]);
    });
  };
  walk(xml.parse(`<catalogue id="cat" name="Test">${body}</catalogue>`));
  return { byId, catalogues: new Map(), ptsTypeId: '' };
};

const max = (id: string, value: number, scope = 'abc-unit', extra = ''): string =>
  `<constraint type="max" value="${value}" field="selections" scope="${scope}" shared="true" id="${id}" ${extra}/>`;
const one = (id: string): string =>
  `<constraint type="min" value="1" field="selections" scope="parent" id="${id}a"/>${max(id + 'b', 1, 'parent')}`;
const cons = (body: string): string => `<constraints>${body}</constraints>`;
const atLeast = (child: string, value: number, scope = 'abc-unit'): string =>
  `<condition type="atLeast" value="${value}" field="selections" scope="${scope}" childId="${child}"/>`;
const mod = (type: string, field: string, value: number | string, inner = ''): string =>
  `<modifier type="${type}" field="${field}" value="${value}">${inner}</modifier>`;
const when = (...tests: string[]): string =>
  `<conditionGroups><conditionGroup type="and"><conditions>${tests.join('')}</conditions></conditionGroup></conditionGroups>`;
const mods = (body: string): string => `<modifiers>${body}</modifiers>`;
const link = (
  id: string,
  name: string,
  target: string,
  inner = '',
  type = 'selectionEntry'
): string =>
  `<entryLink name="${name}" type="${type}" id="${id}" targetId="${target}">${inner}</entryLink>`;
const weapon = (id: string, name: string, inner = ''): string =>
  `<selectionEntry type="upgrade" id="${id}" name="${name}">${inner}</selectionEntry>`;
const group = (id: string, name: string, inner: string): string =>
  `<selectionEntryGroup id="${id}" name="${name}">${cons(one('g' + id))}${inner}</selectionEntryGroup>`;
const links = (...body: string[]): string => `<entryLinks>${body.join('')}</entryLinks>`;
const groups = (...body: string[]): string =>
  `<selectionEntryGroups>${body.join('')}</selectionEntryGroups>`;
const model = (id: string, name: string, inner: string): string =>
  `<selectionEntry type="model" id="${id}" name="${name}">${inner}</selectionEntry>`;

interface Fixture {
  id: string;
  node: string;
  max?: number;
  wrapperPath?: string[];
  name?: string;
  typeName?: string;
}

/** A datasheet "abc-unit" holding `body`, with `shared` entries beside it. */
const run = (
  body: string,
  shared: string,
  models: Fixture[],
  options: { largest?: number; smallest?: number; skip?: string[]; pricedByMix?: boolean } = {}
): { limits: SharedLimit[]; diagnostics: RunDiagnostics } => {
  const index = indexOf(
    `<selectionEntry type="unit" id="abc-unit" name="Squad">${body}</selectionEntry>${shared}`
  );
  const diagnostics = newDiagnostics();
  const datasheet = (index.byId.get('abc-unit') as IndexedNode).node as XmlNode;
  const inputs: LimitModelInput[] = models.map((m) => {
    const node = (index.byId.get(m.node) as IndexedNode).node;
    const build = buildWargear(index, node, diagnostics, m.id, 'abc-unit');
    const built: ModelGroup = {
      id: m.id,
      name: m.name ?? m.id,
      ...(m.typeName === undefined ? {} : { typeName: m.typeName }),
      category: 'follower',
      stats: {
        movement: 6,
        toughness: 4,
        save: '3+',
        wounds: 1,
        leadership: '6+',
        objectiveControl: 1,
      },
      minQuantity: 0,
      maxQuantity: m.max ?? 1,
      availableOptions: build.options,
      equippedWargear: build.equipped,
      wargearGroups: build.groups,
      wargearNames: build.names,
    };
    return {
      group: built,
      node,
      wrapperId: m.wrapperPath?.[m.wrapperPath.length - 1] ?? '',
      wrapperPath: m.wrapperPath ?? [],
      build,
    };
  });
  attachLimits(index, datasheet, { name: 'Squad', faction: 'Test' }, inputs, diagnostics);
  const limits = readSharedLimits({
    index,
    datasheet,
    unit: { name: 'Squad', faction: 'Test' },
    models: inputs,
    largest: options.largest ?? 10,
    ...(options.smallest === undefined ? {} : { smallest: options.smallest }),
    pricedByMix: options.pricedByMix ?? false,
    skipWrappers: new Set(options.skip ?? []),
    diagnostics,
  });
  return { limits, diagnostics };
};

/** A count as "group/option" and "group" strings. */
const places = (limit: SharedLimit): string[] =>
  limit.count.flatMap((c) =>
    c.kind === 'option'
      ? c.refs.map((r) => `${r.modelGroupId}/${r.optionId}`)
      : c.kind === 'models'
        ? (c.modelGroupIds ?? [])
        : []
  );

/** A leader who may take the launcher from its choice, and troopers carrying one. */
const launcherUnit = (launcher: string, extra = ''): string[] => [
  groups() +
    `<selectionEntries>${model(
      'leader',
      'Leader',
      groups(
        group(
          'pick',
          'Arm',
          links(link('l1', 'Sword', 'sword'), link('l2', 'Launcher', 'launcher'))
        )
      )
    )}${model('trooper', 'Trooper', links(link('l3', 'Launcher', 'launcher', cons(one('t')))))}${extra}</selectionEntries>`,
  weapon('sword', 'Sword') + launcher,
];
const squad: Fixture[] = [
  { id: 'leader', node: 'leader' },
  { id: 'trooper', node: 'trooper', max: 9 },
];

describe('readSharedLimits', () => {
  it('reads one unit-wide cap over an option and a loadout that carries the item', () => {
    const [body, shared] = launcherUnit(weapon('launcher', 'Launcher', cons(max('c', 2))));
    const { limits } = run(body, shared, squad);
    expect(limits).toEqual([expect.objectContaining({ name: 'Launcher', max: 2 })]);
    expect(places(limits[0])).toEqual(['leader/arm-launcher', 'trooper']);
  });

  it('reads the modifiers of that cap, and leaves one no state can pass', () => {
    const rises = mods(mod('set', 'c', 3, when(atLeast('model', 5))));
    const [body, shared] = launcherUnit(weapon('launcher', 'Launcher', cons(max('c', 2)) + rises));
    expect(run(body, shared, squad).limits[0].limitModifiers).toEqual([
      {
        field: 'max',
        op: 'set',
        value: 3,
        when: { count: { kind: 'models' }, op: 'atLeast', value: 5 },
      },
    ]);
    const [wide, weapons] = launcherUnit(weapon('launcher', 'Launcher', cons(max('c', 20))));
    expect(run(wide, weapons, squad).limits).toEqual([]);
  });

  it('counts every use of the target for a link maximum, and only the link when not shared', () => {
    const body = (flag: string): string =>
      `<selectionEntries>${model(
        'leader',
        'Leader',
        groups(group('pick', 'Arm', links(link('l1', 'Sword', 'sword'), link('l2', 'Axe', 'axe'))))
      )}${model('trooper', 'Trooper', links(link('l3', 'Axe', 'axe', cons(one('t') + max('c', 2, 'abc-unit', flag)))))}</selectionEntries>`;
    const weapons = weapon('sword', 'Sword') + weapon('axe', 'Axe');
    expect(places(run(body(''), weapons, squad).limits[0])).toEqual(['leader/arm-axe', 'trooper']);
    const alone = run(body('shared="false"'), weapons, squad).limits;
    expect(places(alone[0])).toEqual(['trooper']);
    // The leader's Axe is not counted, so the name says whose it is.
    expect(alone[0].name).toBe('trooper w/ Axe');
  });

  it('keeps a base of 0 that the size raises, one step per model count', () => {
    const rises = mods(
      mod(
        'increment',
        'c',
        1,
        `<repeats><repeat field="selections" scope="abc-unit" childId="model" value="10" repeats="1"/></repeats>`
      )
    );
    const [body, shared] = launcherUnit(weapon('launcher', 'Launcher', cons(max('c', 0)) + rises));
    const { limits } = run(body, shared, squad, { largest: 20 });
    expect(limits[0].max).toBe(0);
    expect(limits[0].limitModifiers?.map((m) => [m.value, m.when])).toEqual([
      [1, { count: { kind: 'models' }, op: 'atLeast', value: 10 }],
      [1, { count: { kind: 'models' }, op: 'atLeast', value: 20 }],
    ]);
  });

  it('keeps copies of an entry apart, though BSData gives their maxima one id', () => {
    const body = `<selectionEntries>${model(
      'leader',
      'Leader',
      groups(
        group('pick', 'Arm', links(link('l1', 'Sword', 'sword'), link('l2', 'Axe', 'axe'))),
        group('other', 'Off hand', links(link('l3', 'Gun', 'gun'), link('l4', 'Maul', 'maul')))
      )
    )}</selectionEntries>`;
    const weapons = ['sword', 'axe', 'gun', 'maul']
      .map((id) => weapon(id, id, id === 'axe' || id === 'maul' ? cons(max('same', 1)) : ''))
      .join('');
    expect(
      run(body, weapons, [{ id: 'leader', node: 'leader', max: 9 }]).limits.map(places)
    ).toEqual([]);
  });

  const pool = (poolCons: string, poolMods = ''): [string, Fixture[]] => [
    groups(
      `<selectionEntryGroup id="abc-pool" name="Specials">${cons(poolCons)}${poolMods}<selectionEntries>${model('abc-a', 'Flamer', '')}${model('abc-b', 'Melta', '')}</selectionEntries></selectionEntryGroup>`
    ),
    [
      { id: 'flamer', node: 'abc-a', max: 2, wrapperPath: ['abc-pool'] },
      { id: 'melta', node: 'abc-b', max: 2, wrapperPath: ['abc-pool'] },
    ],
  ];

  it('reads the maximum of a group of model entries, unless the group is skipped', () => {
    const [body, models] = pool(max('p', 2, 'parent'));
    const { limits } = run(body, '', models);
    expect(limits).toEqual([expect.objectContaining({ name: 'flamer / melta', max: 2 })]);
    expect(places(limits[0])).toEqual(['flamer', 'melta']);
    expect(run(body, '', models, { skip: ['abc-pool'] }).limits).toEqual([]);
  });

  it('names a long list by the group only where its name is a label', () => {
    const [body, models] = pool(max('p', 2, 'parent'));
    const long = (groupName: string): string[] =>
      run(
        body.replace('name="Specials"', `name="${groupName}"`),
        '',
        models.map((m) => ({ ...m, id: m.id.repeat(9) }))
      ).limits.map((l) => l.name);
    expect(long('5-10 Specials')).toEqual(['Specials']);
    // No label and no short names: nothing is emitted, and the run report counts it.
    expect(long('Up to 2')).toEqual([]);
  });

  it('gives a pool its minimum only where the price depends on the mix', () => {
    const [body, models] = pool(
      max('p', 2, 'parent') +
        '<constraint type="min" value="1" field="selections" scope="parent" id="n"/>'
    );
    expect(run(body, '', models).limits[0].min).toBeUndefined();
    expect(run(body, '', models, { pricedByMix: true }).limits[0].min).toBe(1);
  });

  it('holds a cap that follows the squad make-up at the most the source ever allows', () => {
    const rises = mods(mod('set', 'p', 3, when(atLeast('abc-a', 1))));
    const [body, models] = pool(max('p', 2, 'parent'), rises);
    const { limits, diagnostics } = run(body, '', models);
    expect(limits).toEqual([expect.objectContaining({ max: 3 })]);
    expect(limits[0].limitModifiers).toBeUndefined();
    expect(Array.from(diagnostics.sharedSkipped.keys())).toEqual([
      'maximum on a group of model entries: squad composition, held at its loosest',
    ]);
  });

  it('reads a category maximum over the models that carry the category', () => {
    const sergeant = (id: string, name: string): string =>
      model(
        id,
        name,
        '<categoryLinks><categoryLink name="Sergeant" id="k' +
          id +
          '" targetId="abc-cat"/></categoryLinks>'
      );
    const { limits } = run(
      `<selectionEntries>${sergeant('a', 'One')}${sergeant('b', 'Two')}</selectionEntries>`,
      `<categoryEntry id="abc-cat" name="Sergeant">${cons(max('k', 1))}</categoryEntry>`,
      [
        { id: 'one', node: 'a' },
        { id: 'two', node: 'b' },
      ]
    );
    expect(limits).toEqual([expect.objectContaining({ max: 1 })]);
    expect(places(limits[0])).toEqual(['one', 'two']);
  });

  it('reads "cannot have both" over two entries the unit may hold one of', () => {
    const both = mods(
      mod('add', 'error', 'cannot have both', when(atLeast('claw', 1), atLeast('fist', 1)))
    );
    const { limits } = run(
      `<selectionEntries>${model(
        'walker',
        'Walker',
        groups(
          group('left', 'Left', links(link('a', 'Claw', 'claw'), link('b', 'Gun', 'gun'))),
          group('right', 'Right', links(link('c', 'Fist', 'fist'), link('d', 'Gun', 'gun')))
        )
      )}</selectionEntries>`,
      weapon('claw', 'Claw', cons(max('x', 1)) + both) +
        weapon('fist', 'Fist', cons(max('y', 1))) +
        weapon('gun', 'Gun'),
      [{ id: 'walker', node: 'walker' }],
      { largest: 1 }
    );
    expect(limits).toEqual([expect.objectContaining({ name: 'Claw / Fist', max: 1 })]);
  });

  it('reads a model-scoped maximum of a one-model unit, and counts it where there are more', () => {
    const body = `<selectionEntries>${model(
      'walker',
      'Walker',
      groups(
        group(
          'left',
          'Left',
          links(link('a', 'Spear', 'spear', cons(max('s', 1, 'model'))), link('b', 'Gun', 'gun'))
        ),
        group(
          'right',
          'Right',
          links(link('c', 'Spear', 'spear', cons(max('t', 1, 'model'))), link('d', 'Gun', 'gun'))
        )
      )
    )}</selectionEntries>`;
    const weapons = weapon('spear', 'Spear') + weapon('gun', 'Gun');
    const single = run(body, weapons, [{ id: 'walker', node: 'walker' }], { largest: 1 });
    expect(single.limits).toHaveLength(1);
    expect(places(single.limits[0])).toEqual(['walker/left-spear', 'walker/right-spear']);
    const many = run(body, weapons, [{ id: 'walker', node: 'walker', max: 3 }]);
    expect(many.limits).toEqual([]);
    expect(Array.from(many.diagnostics.sharedSkipped.keys())).toEqual(['maximum per model']);
  });

  it('does not repeat what unitMax already carries', () => {
    const { limits } = run(
      `<selectionEntries>${model(
        'leader',
        'Leader',
        groups(group('pick', 'Arm', links(link('l1', 'Sword', 'sword'), link('l2', 'Axe', 'axe'))))
      )}</selectionEntries>`,
      weapon('sword', 'Sword') + weapon('axe', 'Axe', cons(max('c', 2))),
      [{ id: 'leader', node: 'leader', max: 9 }]
    );
    expect(limits).toEqual([]);
  });
});

describe('readSharedLimits: names', () => {
  /** A pool of at most 2 over `counted`, beside `others`, its BSData group called `called`. */
  const named = (counted: string[], others: string[] = [], called = 'Up to 2'): string[] => {
    const all = [...counted, ...others];
    const inPool = counted.map((_, i) => model(`abc-${i}`, 'M', '')).join('');
    const outside = others.map((_, i) => model(`abc-${counted.length + i}`, 'M', '')).join('');
    const body =
      groups(
        `<selectionEntryGroup id="abc-pool" name="${called}">${cons(max('p', 2, 'parent'))}<selectionEntries>${inPool}</selectionEntries></selectionEntryGroup>`
      ) + `<selectionEntries>${outside}</selectionEntries>`;
    const fixtures: Fixture[] = all.map((name, i) => ({
      id: `m${i}`,
      node: `abc-${i}`,
      name,
      typeName: name.split(' w/ ')[0],
      max: 3,
      wrapperPath: i < counted.length ? ['abc-pool'] : [],
    }));
    return run(body, '', fixtures).limits.map((l) => l.name);
  };
  const troopers = (...weapons: string[]): string[] => weapons.map((w) => `Storm Trooper w/ ${w}`);

  it('says the shared head of a long list once, and never names the uncounted type', () => {
    const special = troopers('Flamer', 'Plasma gun', 'Hot-shot volley gun', 'Meltagun', 'Launcher');
    expect(named(special, ['Storm Trooper'])).toEqual([
      'Storm Trooper w/ Flamer / Plasma gun / Hot-shot volley gun / Meltagun / Launcher',
    ]);
  });

  it('cuts a list still too long, rather than call it by the model type', () => {
    const many = troopers(
      'Flamer of the first pattern',
      'Plasma gun of the second pattern',
      'Meltagun of the third pattern',
      'Grenade launcher',
      'Vox-caster'
    );
    expect(named(many, ['Storm Trooper'])).toEqual([
      'Storm Trooper w/ Flamer of the first pattern / Plasma gun of the second pattern and 3 more',
    ]);
    expect(named(many, ['Storm Trooper'], 'Special Weapons')).toEqual(['Special Weapons']);
    // A type's name as the group's label must not count another type beside it.
    expect(named([...many, 'Captain'], [], 'Storm Troopers')).toEqual(['Storm Trooper / Captain']);
  });

  it('leaves a plain model it cannot name to the "and N more", not to a group label', () => {
    expect(
      named(
        ['Storm Trooper w/ Flamer', 'Storm Trooper'],
        ['Storm Trooper w/ Vox'],
        'Special Weapon'
      )
    ).toEqual(['Storm Trooper w/ Flamer and 1 more']);
  });

  /** An "alternate" model picking from `slots`, beside a plain one that carries `carried`. */
  const loadouts = (slot: string[], carried: string[], counted = slot): string[] => {
    const offered = slot.map((name, i) =>
      link(`o${i}`, name, `w${i}`, counted.includes(name) ? cons(max(`c${i}`, 9)) : '')
    );
    const capped = `<selectionEntryGroup id="pick" name="Arm">${cons(one('gp'))}${links(...offered)}</selectionEntryGroup>`;
    const body = `<selectionEntries>${model('alt', 'Alternate', groups(capped))}${model(
      'plain',
      'Plain',
      links(...carried.map((name, i) => link(`p${i}`, name, `u${i}`, cons(one(`p${i}`)))))
    )}</selectionEntries>`;
    const pool = `<categoryEntry id="abc-cat" name="Up to 2">${cons(max('k', 2))}</categoryEntry>`;
    const weapons = slot
      .map((name, i) =>
        weapon(
          `w${i}`,
          name,
          counted.includes(name)
            ? '<categoryLinks><categoryLink id="cl' + i + '" targetId="abc-cat"/></categoryLinks>'
            : ''
        )
      )
      .join('');
    const others = carried.map((name, i) => weapon(`u${i}`, name)).join('');
    return run(body, weapons + others + pool, [
      { id: 'alt', node: 'alt', name: 'Marine w/ alternate weapons', max: 9 },
      { id: 'plain', node: 'plain', name: 'Marine w/ Rifle', max: 9 },
    ]).limits.map((l) => l.name);
  };

  it("says which loadout's items where another model carries one of them", () => {
    expect(loadouts(['Fist', 'Rifle'], ['Rifle'])).toContain(
      'Marine w/ alternate weapons, Fist / Rifle'
    );
  });
});

describe('readSharedLimits: names that cannot be built', () => {
  it('fails the run rather than use an untrue name', () => {
    // The only counted pick's name is also carried, and two types share no owner to say.
    const body = `<selectionEntries>${model('abc-a', 'A', links(link('l1', 'Axe', 'axe', cons(one('a')))))}${model(
      'abc-b',
      'B',
      links(link('l2', 'Axe', 'axe', cons(one('b'))))
    )}${model('abc-c', 'C', links(link('l3', 'Axe', 'axe', cons(one('c')))))}</selectionEntries>`;
    const pool = `<selectionEntryGroups><selectionEntryGroup id="abc-pool" name="Up to 2">${cons(max('p', 2, 'parent'))}<selectionEntries>${model('abc-d', 'D', links(link('l4', 'Axe', 'axe', cons(one('d')))))}${model('abc-e', 'E', links(link('l5', 'Axe', 'axe', cons(one('e')))))}</selectionEntries></selectionEntryGroup></selectionEntryGroups>`;
    const fixtures: Fixture[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
      id,
      node: `abc-${id}`,
      name: 'Twin',
      max: 3,
      wrapperPath: id > 'c' ? ['abc-pool'] : [],
    }));
    expect(() => run(body + pool, weapon('axe', 'Axe'), fixtures)).toThrow('no true name');
  });

  it("lists a slot's starting pick last", () => {
    const body = `<selectionEntries>${model(
      'leader',
      'Leader',
      groups(
        `<selectionEntryGroup id="pick" name="Arm" defaultSelectionEntryId="l1">${cons(one('gp') + max('c', 2))}${links(link('l1', 'Sword', 'sword'), link('l2', 'Axe', 'axe'), link('l3', 'Gun', 'gun'))}</selectionEntryGroup>`
      )
    )}</selectionEntries>`;
    const weapons = ['sword', 'axe', 'gun'].map((id) => weapon(id, id)).join('');
    const { limits } = run(body, weapons, [{ id: 'leader', node: 'leader', max: 9 }]);
    expect(limits.map((l) => l.name)).toEqual(['Axe / Gun / Sword']);
    expect(limits[0].id).toBe('sword-axe-gun');
  });
});

describe('readSharedLimits: covered and left out', () => {
  const pool = (own: number, poolMods = ''): string[] => {
    const body = groups(
      `<selectionEntryGroup id="abc-pool" name="Specials">${cons(max('p', 2, 'parent'))}${poolMods}<selectionEntries>${model('abc-a', 'Flamer', cons(max('m', own)))}${model('abc-b', 'Melta', '')}</selectionEntries></selectionEntryGroup>`
    );
    return run(body, '', [
      { id: 'flamer', node: 'abc-a', max: 5, wrapperPath: ['abc-pool'] },
      { id: 'melta', node: 'abc-b', max: 5, wrapperPath: ['abc-pool'] },
    ]).limits.map((l) => l.name);
  };

  it('drops a limit another covers at every size, and keeps a stricter one', () => {
    expect(pool(2)).toEqual(['flamer / melta']);
    expect(pool(1)).toEqual(['flamer / melta', 'flamer']);
    const rises = mods(mod('set', 'p', 3, when(atLeast('model', 5))));
    expect(pool(2, rises)).toEqual(['flamer / melta', 'flamer']);
  });

  const forms = (cap: number, modifiers: string): string[] => {
    const [body, shared] = launcherUnit(
      weapon('launcher', 'Launcher', cons(max('c', cap)) + modifiers)
    );
    return Array.from(run(body, shared, squad).diagnostics.sharedSkipped.keys());
  };

  it('counts the modifiers and maxima it does not read', () => {
    const army = mods(mod('set', 'c', 1, when(atLeast('abc-det', 1, 'roster'))));
    expect(forms(2, army)).toEqual(['unit-wide maximum: modifier on an army condition left out']);
    const tighter = mods(mod('set', 'c', 1, when(atLeast('abc-nothing', 1))));
    expect(forms(2, tighter)).toEqual([
      'unit-wide maximum: tightening modifier left out: condition not expressed',
    ]);
    expect(forms(-1, mods(mod('set', 'c', 1)))).toEqual([
      'unit-wide maximum: no base, a modifier sets one',
    ]);
    const error = mods(mod('add', 'error', 'too many', when(atLeast('launcher', 3))));
    expect(forms(2, error)).toEqual([]);
    const perN = mods(mod('add', 'error', 'Max 1 per 5 models', when(atLeast('launcher', 2))));
    expect(forms(2, perN)).toEqual([]);
    const badError = mods(
      mod('add', 'error', 'mixed', when(atLeast('launcher', 1), atLeast('abc-nothing', 2)))
    );
    expect(forms(2, badError)).toEqual(['add error over the unit not read']);
    const roster = mods(mod('add', 'error', 'x', when(atLeast('abc-det', 1, 'force'))));
    expect(forms(2, roster)).toEqual(['add error on the army, not a unit limit']);
  });
});

describe('readSharedLimits: 21.13 forms', () => {
  it('maps category links when reading error-message caps', () => {
    const body = `<selectionEntries>${model(
      'champ',
      'Champ',
      `<modifiers><modifier type="add" field="error" value="Max 1 swap">${when(
        `<condition type="greaterThan" value="1" field="selections" scope="abc-unit" childId="cat-swap"/>`
      )}</modifier></modifiers>` +
        groups(
          `<selectionEntryGroup id="p1" name="Swap" defaultSelectionEntryId="opt-a">${cons(
            max('c1', 2, 'parent')
          )}${links(
            link('opt-a', 'Sword', 'sw', '<categoryLinks><categoryLink targetId="cat-swap"/></categoryLinks>'),
            link('opt-b', 'Axe', 'ax', '<categoryLinks><categoryLink targetId="cat-swap"/></categoryLinks>')
          )}</selectionEntryGroup>`
        )
    )}</selectionEntries>`;
    const { limits } = run(body, weapon('sw', 'Sword') + weapon('ax', 'Axe'), [
      { id: 'champ', node: 'champ', max: 1 },
    ]);
    expect(limits).toHaveLength(1);
    expect(limits[0].max).toBe(1);
    expect(places(limits[0]).sort()).toEqual(['champ/swap-axe', 'champ/swap-sword']);
  });

  it('merges a plain constraint max with an unbased error cap on the same places', () => {
    const body =
      `<modifiers><modifier type="add" field="error" value="Max 3 per 5"><conditionGroups><conditionGroup type="or"><conditionGroups>` +
      `<conditionGroup type="and"><conditions><condition type="lessThan" value="10" field="selections" scope="abc-unit" childId="model"/><condition type="greaterThan" value="3" field="selections" scope="abc-unit" childId="wpn"/></conditions></conditionGroup>` +
      `<conditionGroup type="and"><conditions><condition type="lessThan" value="5" field="selections" scope="abc-unit" childId="model"/><condition type="greaterThan" value="0" field="selections" scope="abc-unit" childId="wpn"/></conditions></conditionGroup>` +
      `</conditionGroups></conditionGroup></conditionGroups></modifier></modifiers>` +
      `<selectionEntries>${model(
        'lead',
        'Lead',
        groups(group('g1', 'Ranged', links(link('l1', 'Combi-weapon', 'wpn'))))
      )}${model('troop', 'Troop', links(link('l2', 'Combi-weapon', 'wpn', cons('<constraint type="min" value="1" field="selections" scope="parent" id="m1"/>'))))}</selectionEntries>`;
    const shared = weapon('wpn', 'Combi-weapon', cons(max('u-cap', 6, 'abc-unit')));
    const { limits } = run(body, shared, [
      { id: 'lead', node: 'lead', max: 1 },
      { id: 'troop', node: 'troop', max: 9 },
    ]);
    const combi = limits.filter((l) => l.name === 'Combi-weapon');
    expect(combi).toHaveLength(1);
    expect(combi[0].max).toBe(6);
    expect(combi[0].limitModifiers?.map((m) => m.value)).toEqual([3, 0]);
  });

  it('treats a constraint scoped to a maxQuantity 1 model entry as unit-wide', () => {
    const body = `<selectionEntries>${model(
      'champ',
      'Champion',
      groups(
        group('g1', 'Hand 1', links(link('l1', 'Plasma', 'pp', cons(max('c-pp', 1, 'champ'))), link('b1', 'Bolt', 'bp'))),
        group('g2', 'Hand 2', links(link('l2', 'Plasma', 'pp'), link('b2', 'Bolt', 'bp')))
      )
    )}${model('troop', 'Troop', '')}</selectionEntries>`;
    const shared = weapon('pp', 'Plasma pistol') + weapon('bp', 'Bolt pistol');
    const { limits } = run(body, shared, [
      { id: 'champ', node: 'champ', max: 1 },
      { id: 'troop', node: 'troop', max: 4 },
    ]);
    expect(limits).toHaveLength(1);
    expect(limits[0].max).toBe(1);
    expect(places(limits[0]).sort()).toEqual(['champ/hand-1-plasma', 'champ/hand-2-plasma']);
  });

  it('emits a one-model Loadout max spanning multiple groups without a minimum', () => {
    const body = `<selectionEntries>${model(
      'hero',
      'Hero',
      groups(
        `<selectionEntryGroup id="load" name="Loadout">${cons(
          '<constraint type="min" value="2" field="selections" scope="parent" id="lm"/><constraint type="max" value="2" field="selections" scope="parent" id="lx"/>'
        )}${mods(mod('set', 'lx', 1, when(atLeast('cd5c-claws', 1, 'hero'))))}${groups(
          `<selectionEntryGroup id="g1" name="Pistols">${cons(max('p1', 1, 'parent'))}${links(link('a1', 'Pistol', 'pistol'))}</selectionEntryGroup>`,
          `<selectionEntryGroup id="g2" name="Melee">${cons(max('p2', 2, 'parent'))}${links(link('a2', 'Claws', 'cd5c-claws'))}</selectionEntryGroup>`
        )}</selectionEntryGroup>`
      )
    )}</selectionEntries>`;
    const { limits } = run(body, weapon('pistol', 'Bolt pistol') + weapon('cd5c-claws', 'Twin claws'), [
      { id: 'hero', node: 'hero', max: 1 },
    ]);
    expect(limits).toHaveLength(1);
    expect(limits[0].min).toBeUndefined();
    expect(limits[0].max).toBe(2);
    expect(limits[0].limitModifiers?.[0].value).toBe(1);
  });

  it('emits a binding pool minimum even when its max cannot be exceeded', () => {
    const body = groups(
      `<selectionEntryGroup id="core" name="Core">${cons(
        '<constraint type="min" value="5" field="selections" scope="parent" id="cmin"/><constraint type="max" value="10" field="selections" scope="parent" id="cmax"/>'
      )}<selectionEntries>${model('m1', 'Vet', '')}${model('m2', 'Vet Hammer', cons(max('hm', 4)))}</selectionEntries></selectionEntryGroup>`,
      `<selectionEntryGroup id="extra" name="Extra"><selectionEntries>${model('m3', 'Term', cons(max('tm', 4)))}</selectionEntries></selectionEntryGroup>`
    );
    const { limits } = run(
      body,
      '',
      [
        { id: 'vet', node: 'm1', max: 10, wrapperPath: ['core'], name: 'Vet' },
        { id: 'vet-h', node: 'm2', max: 4, wrapperPath: ['core'], name: 'Vet Hammer' },
        { id: 'term', node: 'm3', max: 4, wrapperPath: ['extra'], name: 'Term' },
      ],
      { largest: 10, smallest: 5 }
    );
    const core = limits.find((l) => l.min === 5);
    expect(core).toBeDefined();
    expect(core?.max).toBeUndefined();
    expect(places(core!).sort()).toEqual(['vet', 'vet-h']);
  });

  it('guards span() when max is undefined and modifiers is empty', () => {
    expect(span({ max: undefined, modifiers: [] })).toEqual({ low: 0, high: Infinity });
    expect(span({ max: undefined, modifiers: [{ field: 'max', op: 'set', value: 2 }] })).toEqual({
      low: 2,
      high: Infinity,
    });
  });
});
