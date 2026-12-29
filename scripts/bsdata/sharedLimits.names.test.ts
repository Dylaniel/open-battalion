import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import type {
  LimitCount,
  ModelGroup,
  SharedLimit,
  Unit,
  WargearOption,
} from '../../src/types/army';

/*
 * What `nameOf` (`sharedLimits.ts`) promises, over every limit in the public data: a name is true.
 * Everything it describes is counted, and every counted place is described or among its "N more".
 * Read from the output alone, apart from the parser's own check.
 */

const dir = path.join(__dirname, '../../src/data/public/factions-v3');
const limited = fs
  .readdirSync(dir)
  .filter((file) => file.endsWith('.json'))
  .flatMap((file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Unit[])
  .filter((unit) => unit.sharedLimits !== undefined);

/** A carried item, an option or a model group: the places a name can speak of. */
interface Thing {
  key: string;
  kind: 'carried' | 'option' | 'model';
  group?: ModelGroup;
  name: string;
}

const plainly = (text: string): string => text.replace(/\s+/g, '').toLowerCase();

const thingsOf = (unit: Unit): Thing[] => {
  const option = (groupId: string, o: WargearOption, group?: ModelGroup): Thing => ({
    key: `option ${groupId}/${o.id}`,
    kind: 'option',
    group,
    name: o.name ?? o.id,
  });
  const things = Object.values(unit.modelGroups ?? {}).flatMap((group): Thing[] => {
    const replaced = new Set((group.wargearGroups ?? []).flatMap((g) => g.replaces ?? []));
    return [
      { key: `model ${group.id}`, kind: 'model', group, name: group.name },
      ...group.equippedWargear
        .filter((id) => !replaced.has(id))
        .map(
          (id): Thing => ({
            key: `model ${group.id}`,
            kind: 'carried',
            group,
            name: group.wargearNames?.[id] ?? id,
          })
        ),
      ...group.availableOptions.map((o) => option(group.id, o, group)),
    ];
  });
  return [...things, ...(unit.unitWargearOptions ?? []).map((o) => option('', o))];
};

const countedKeys = (unit: Unit, count: LimitCount[]): Set<string> =>
  new Set(
    count.flatMap((c) => {
      if (c.kind === 'option') return c.refs.map((r) => `option ${r.modelGroupId}/${r.optionId}`);
      if (c.kind !== 'models') return [];
      return (c.modelGroupIds ?? Object.keys(unit.modelGroups ?? {})).map((id) => `model ${id}`);
    })
  );

const isType = (thing: Thing, name: string): boolean => {
  const type = thing.group?.typeName;
  return type !== undefined && [type, `${type}s`].some((t) => plainly(t) === plainly(name));
};

/** Whether one part of a name, on its own, speaks of a thing. */
const speaksOf = (part: string, thing: Thing, all: Thing[]): boolean => {
  if (thing.kind === 'model') {
    if (plainly(thing.name) === plainly(part) || isType(thing, part)) return true;
    // "Type w/ item": the models of that type that carry or can take the item.
    const [, head, item] = /^(.*?)\s*\bw\/\s*(.+)$/i.exec(part) ?? [];
    return (
      head !== undefined &&
      isType(thing, head) &&
      all.some(
        (o) => o.kind !== 'model' && o.group?.id === thing.group?.id && speaksOf(item, o, all)
      )
    );
  }
  return [thing.name, thing.name.replace(/\s*\bw\/.*$/i, '')].some(
    (n) => plainly(n) === plainly(part)
  );
};

/** The counted places a name leaves to nobody, and the uncounted ones it speaks of. */
const faults = (unit: Unit, limit: SharedLimit): string[] => {
  let things = thingsOf(unit);
  const counted = countedKeys(unit, limit.count);
  const [, listed, more] = /^(.*?)(?: and (\d+) more)?$/.exec(limit.name) ?? [];
  let rest = listed;
  // "Loadout, item / item": the items of that one loadout.
  const loadout = Object.values(unit.modelGroups ?? {}).find((g) => rest.startsWith(`${g.name}, `));
  if (loadout !== undefined) {
    rest = rest.slice(loadout.name.length + 2);
    things = things.filter((t) => t.group?.id === loadout.id && t.kind !== 'model');
  }
  let head = '';
  const parts = rest.split(' / ').map((part) => {
    const shared = /^(.*?\bw\/)\s*/i.exec(part);
    if (shared !== null) head = shared[1];
    // "X w/ a / b" says the head once.
    const owned = `${head} ${part}`;
    if (shared === null && head !== '' && things.some((t) => speaksOf(owned, t, things))) {
      return owned;
    }
    return part;
  });
  const spoken = (thing: Thing): boolean => parts.some((p) => speaksOf(p, thing, things));
  const wrong = things
    .filter((t) => !counted.has(t.key) && spoken(t))
    .map((t) => `speaks of uncounted ${t.kind} ${t.name} (${t.group?.name ?? 'unit'})`);

  // A group's label is no part of any item or model: it has to speak of loadouts only.
  if (loadout === undefined && !things.some(spoken)) {
    const plain = things.filter(
      (t) => t.kind === 'model' && counted.has(t.key) && t.name === t.group?.typeName
    );
    return more === undefined && parts.length === 1
      ? plain.map((t) => `a label over the plain model ${t.name}`)
      : ['speaks of nothing'];
  }
  // Each counted place, one per option or model group, is spoken of or among the "N more".
  const unsaid = Array.from(counted).filter(
    (key) => !things.some((t) => t.key === key && spoken(t))
  );
  if (unsaid.length > 0 && more === undefined) wrong.push(`leaves out ${unsaid.join(', ')}`);
  return wrong;
};

describe('shared limit names in the public data', () => {
  it('speak only of what each limit counts, and of all of it', () => {
    const wrong = limited.flatMap((unit) =>
      (unit.sharedLimits ?? []).flatMap((limit) =>
        faults(unit, limit).map((f) => `${unit.faction} / ${unit.name}: ${limit.name}: ${f}`)
      )
    );
    expect(limited.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });

  it('are at most 100 characters, and no two limits of a unit share one', () => {
    const wrong = limited.filter((unit) => {
      const names = (unit.sharedLimits ?? []).map((limit) => limit.name);
      return new Set(names).size !== names.length || names.some((n) => n.length > 100);
    });
    expect(wrong.map((unit) => unit.name)).toEqual([]);
  });
});
