/**
 * Limits over several options or model groups (task 21.12), read from BSData into
 * `Unit.sharedLimits` (evaluated by `src/utils/sharedLimits.ts`). No side effects.
 *
 * The walk goes over the datasheet once per model group. Every selection it meets is a "place": a
 * pick of an emitted option, or a model of a group (the model itself, or an item it must carry,
 * that many copies). A place counts for the maxima of its entry, of its categories and of the
 * groups between it and the entry above, so one BSData constraint ends up with every place that
 * counts against it. Forms read:
 *  - a `max` scoped to the unit (or the datasheet, a group of its models, or the model of a
 *    one-model unit), on an entry, a link, a group or a category: a link's counts every use of
 *    its target unless it says `shared="false"`;
 *  - a `max` on a group of model entries (a wrapper), scoped to its parent;
 *  - an `add error` over two entries of which the unit may hold one each: one of the two.
 * A limit that one option's `unitMax` or one model group's own bounds carry, or that the unit can
 * never pass, is not emitted, nor one that another covers at every size. What is left out (a
 * maximum, or one of its modifiers) is counted per unit in `sharedSkipped`.
 */

import type {
  LimitCount,
  LimitModifier,
  LimitWhen,
  ModelGroup,
  SharedLimit,
} from '../../src/types/army';
import { capModifiers, errorCapOf } from './errorCaps';
import {
  attr,
  listOf,
  newDiagnostics,
  resolve,
  slug,
  toNumber,
  uniqueId,
  META_SUBTREES,
} from './common';
import type { RunDiagnostics, SourceIndex, XmlNode } from './common';
import {
  bakeStaticBounds,
  conditionOf,
  countOf,
  rawModifiersOf,
  unitContextOf,
  whenOf,
} from './limits';
import type { CondTree, HostRef, LimitModelInput, RawModifier, UnitContext } from './limits';
import type { UnitWargearBuild, WargearSource } from './wargear';

/** A selection that counts against a constraint: an option's pick, or a model of a group. */
interface Place {
  modelGroupId: string;
  /** Absent: the models of `modelGroupId`. */
  optionId?: string;
  label: string;
}

interface Found {
  id: string;
  scope: string;
  value: number;
  /** `shared="false"`: only the link it sits on counts. */
  alone: boolean;
  /** The target a link constraint counts every use of. */
  target?: string;
  /** Whether the constraint sits on a group, and its name. */
  group?: string;
  /** The nodes whose modifiers may change the constraint. */
  holders: Set<XmlNode>;
  /** Per place, copies per node that put it there. */
  places: Map<string, { place: Place; by: Map<XmlNode, number> }>;
}

export interface SharedReadInput {
  index: SourceIndex;
  datasheet: XmlNode;
  unit: { name: string; faction: string };
  models: readonly LimitModelInput[];
  unitBuild?: UnitWargearBuild;
  branchUpgradeMins?: ReadonlyMap<string, number>;
  /** The largest legal size of the unit. */
  largest: number;
  /** Fewest models in any priced tier (to skip wrapper minimums that always hold). */
  smallest?: number;
  /** The unit has two prices at one size, so a pool of models needs its minimum too. */
  pricedByMix: boolean;
  /** Wrapper groups a composition choice holds (per-size limits) or `sharedMaxLimits` carries. */
  skipWrappers: ReadonlySet<string>;
  /** The error messages the limit modifiers already carry. */
  errorsRead?: ReadonlySet<XmlNode>;
  diagnostics: RunDiagnostics;
}

const MAX_NAME = 100;

const placeKey = (p: Place): string => p.modelGroupId + '|' + (p.optionId ?? '');

const modelOf = (
  models: readonly LimitModelInput[],
  modelGroupId: string
): LimitModelInput | undefined => models.find((m) => m.group.id === modelGroupId);

const idsOf = (node: XmlNode): string[] =>
  [attr(node, 'id'), attr(node, 'targetId')].filter((v): v is string => v !== undefined);

const isGroupNode = (node: XmlNode, tag: 'group' | 'entry'): boolean =>
  tag === 'group' || attr(node, 'type') === 'selectionEntryGroup';

const childrenOf = (node: XmlNode): { node: XmlNode; tag: 'group' | 'entry' }[] => [
  ...listOf(node, 'selectionEntries', 'selectionEntry').map((n) => ({
    node: n,
    tag: 'entry' as const,
  })),
  ...listOf(node, 'selectionEntryGroups', 'selectionEntryGroup').map((n) => ({
    node: n,
    tag: 'group' as const,
  })),
  ...listOf(node, 'entryLinks', 'entryLink').map((n) => ({ node: n, tag: 'entry' as const })),
];

/** How many copies of the entry its parent must hold, after its unconditional modifiers. */
const copiesIn = (nodes: XmlNode[]): number => {
  const bounds: { min?: number } = {};
  [...nodes].reverse().forEach((node) =>
    listOf(node, 'constraints', 'constraint').forEach((c) => {
      const scope = attr(c, 'scope');
      if (
        attr(c, 'field') === 'selections' &&
        attr(c, 'type') === 'min' &&
        (scope === 'parent' || scope === 'self')
      ) {
        bounds.min = toNumber(attr(c, 'value'));
      }
    })
  );
  return bakeStaticBounds(nodes, bounds, newDiagnostics(), '').bounds.min ?? 0;
};

/** The maxima of the walk, by constraint id, with the places of every BSData entry. */
const collectPlaces = (
  input: SharedReadInput
): {
  found: Map<XmlNode, Found>;
  byTarget: Map<string, Found['places']>;
  holders: Set<XmlNode>;
} => {
  const { index, datasheet, models, unitBuild } = input;
  /** Every node walked: any of them may carry an error message. */
  const holders = new Set<XmlNode>([datasheet]);
  const found = new Map<XmlNode, Found>();
  const byTarget = new Map<string, Found['places']>();

  const addPlace = (places: Found['places'], place: Place, by: XmlNode, copies: number): void => {
    const key = placeKey(place);
    const held = places.get(key) ?? { place, by: new Map<XmlNode, number>() };
    held.by.set(by, copies);
    places.set(key, held);
  };
  /** The maxima a node declares (or its categories do), each with the group's name when it is one. */
  const maximaOf = (nodes: XmlNode[], groupName?: string): Found[] => {
    const out: Found[] = [];
    const add = (holder: XmlNode, constraint: XmlNode, extra: Partial<Found>): void => {
      const id = attr(constraint, 'id');
      const value = toNumber(attr(constraint, 'value'));
      // A negative value is BSData's "no limit"; it is kept, for what a modifier sets on it.
      if (id === undefined || value === undefined) return;
      if (attr(constraint, 'field') !== 'selections' || attr(constraint, 'type') !== 'max') return;
      // Keyed by node: BSData copies entries with their constraint ids, and each copy caps its own.
      const entry = found.get(constraint) ?? {
        id,
        value,
        scope: attr(constraint, 'scope') ?? '?',
        alone: attr(constraint, 'shared') === 'false',
        holders: new Set<XmlNode>(),
        places: new Map(),
        ...extra,
      };
      entry.holders.add(holder);
      found.set(constraint, entry);
      out.push(entry);
    };
    nodes.forEach((node) => {
      holders.add(node);
      const link = attr(node, 'targetId');
      listOf(node, 'constraints', 'constraint').forEach((c) =>
        add(node, c, {
          ...(link === undefined ? {} : { target: link }),
          ...(groupName === undefined ? {} : { group: groupName }),
        })
      );
      listOf(node, 'categoryLinks', 'categoryLink').forEach((categoryLink) => {
        const category = resolve(index, attr(categoryLink, 'targetId'));
        if (category === undefined) return;
        listOf(category, 'constraints', 'constraint').forEach((c) =>
          add(category, c, { group: attr(category, 'name') })
        );
      });
    });
    return out;
  };

  const rootsOf = (sources: Record<string, WargearSource>): Map<XmlNode, string[]> => {
    const roots = new Map<XmlNode, string[]>();
    Object.keys(sources).forEach((optionId) => {
      const node = sources[optionId].nodes[0];
      roots.set(node, [...(roots.get(node) ?? []), optionId]);
    });
    return roots;
  };
  const unitRoots = new Map<XmlNode, { modelGroupId: string; optionId: string }[]>();
  const addUnitRoot = (node: XmlNode, ref: { modelGroupId: string; optionId: string }): void => {
    unitRoots.set(node, [...(unitRoots.get(node) ?? []), ref]);
  };
  const labelOf = new Map<string, string>();
  models.forEach(({ group, build }) => {
    build.options.forEach((o) => labelOf.set(group.id + '|' + o.id, o.name ?? o.id));
    rootsOf(build.sources.options).forEach((optionIds, node) =>
      optionIds
        .filter((optionId) => build.sources.options[optionId].unitScoped)
        .forEach((optionId) => addUnitRoot(node, { modelGroupId: group.id, optionId }))
    );
  });
  unitBuild?.options.forEach((o) => labelOf.set('|' + o.id, o.name ?? o.id));
  rootsOf(unitBuild?.sources.options ?? {}).forEach((optionIds, node) =>
    optionIds.forEach((optionId) => addUnitRoot(node, { modelGroupId: '', optionId }))
  );

  interface Walk {
    /** The model group being walked; `undefined` above the models. */
    model?: LimitModelInput;
    roots: Map<XmlNode, string[]>;
    /** The selection above: what an item that must be taken counts as. */
    parent?: { place: Place; copies: number };
    /** Maxima of the groups between the entry above and here, and the ids of those groups. */
    open: Found[];
    groups: string[];
    path: Set<XmlNode>;
  }

  const record = (
    walk: Walk,
    nodes: XmlNode[],
    place: Place,
    copies: number,
    by: XmlNode
  ): void => {
    [...maximaOf(nodes), ...walk.open].forEach((max) => addPlace(max.places, place, by, copies));
    const categoryIds = nodes.flatMap((n) =>
      listOf(n, 'categoryLinks', 'categoryLink')
        .map((c) => attr(c, 'targetId'))
        .filter((id): id is string => id !== undefined)
    );
    [...nodes.flatMap(idsOf), ...walk.groups, ...categoryIds].forEach((id) => {
      const places = byTarget.get(id) ?? new Map();
      addPlace(places, place, by, copies);
      byTarget.set(id, places);
    });
  };

  const visit = (node: XmlNode, tag: 'group' | 'entry', walk: Walk): void => {
    const name = attr(node, 'name');
    if (name !== undefined && META_SUBTREES.indexOf(name) !== -1) return;
    if (walk.path.has(node) || walk.path.size > 12) return;
    const target = resolve(index, attr(node, 'targetId'));
    const nodes = target === undefined ? [node] : [node, target];
    const path = new Set(walk.path).add(node);

    if (isGroupNode(node, tag)) {
      const groupName = name ?? attr(nodes[nodes.length - 1], 'name') ?? '';
      const open = [...walk.open, ...maximaOf(nodes, groupName)];
      const groups = [...walk.groups, ...nodes.flatMap(idsOf)];
      nodes.forEach((n) =>
        childrenOf(n).forEach((c) => visit(c.node, c.tag, { ...walk, open, groups, path }))
      );
      return;
    }

    const model = models.find((m) => m.linkNode === node || m.node === node);
    if (model !== undefined && walk.model === undefined) return; // Walked on its own, from its place in the tree.
    let place: Place | undefined;
    let copies = 1;
    const optionIds = walk.roots.get(node);
    const unitRefs = walk.model === undefined ? unitRoots.get(node) : undefined;
    const places: { place: Place; copies: number }[] = [];
    if (walk.model !== undefined && optionIds !== undefined) {
      const mg = walk.model.group.id;
      optionIds.forEach((optionId) =>
        places.push({
          place: {
            modelGroupId: mg,
            optionId,
            label: labelOf.get(mg + '|' + optionId) ?? optionId,
          },
          copies: 1,
        })
      );
    } else if (unitRefs !== undefined) {
      unitRefs.forEach((ref) =>
        places.push({
          place: {
            ...ref,
            label: labelOf.get(ref.modelGroupId + '|' + ref.optionId) ?? ref.optionId,
          },
          copies: 1,
        })
      );
    } else if (walk.parent !== undefined) {
      copies = walk.parent.copies * copiesIn(nodes);
      // A carried item a choice group replaces is one of that group's options.
      const replaced =
        walk.model !== undefined &&
        walk.parent.place.optionId === undefined &&
        (walk.model.group.wargearGroups ?? []).some((g) => g.replaces?.includes(slug(name ?? '')));
      if (copies > 0 && !replaced) {
        place =
          walk.parent.place.optionId === undefined
            ? { ...walk.parent.place, label: name ?? walk.parent.place.label }
            : walk.parent.place;
        places.push({ place, copies });
      }
    }
    places.forEach((p) => record(walk, nodes, p.place, p.copies, node));
    const first = places[0];
    nodes.forEach((n) =>
      childrenOf(n).forEach((c) =>
        visit(c.node, c.tag, { ...walk, parent: first, open: [], groups: [], path })
      )
    );
  };

  /** The groups above a model entry, from the datasheet down, and their maxima. */
  const groupsAbove = (input_: LimitModelInput): Found[] => {
    const open: Found[] = [];
    for (const id of input_.wrapperPath ?? []) {
      const hit = index.byId.get(id)?.node;
      if (hit !== undefined) open.push(...maximaOf([hit], attr(hit, 'name') ?? ''));
    }
    // A link to a group may carry a maximum of its own.
    const walkLinks = (node: XmlNode, depth: number): void => {
      if (depth > 6) return;
      listOf(node, 'entryLinks', 'entryLink').forEach((link) => {
        const linked = resolve(index, attr(link, 'targetId'));
        if (linked === undefined || attr(link, 'type') !== 'selectionEntryGroup') return;
        if ((input_.wrapperPath ?? []).includes(attr(linked, 'id') ?? '')) {
          open.push(...maximaOf([link], attr(link, 'name') ?? ''));
        }
        walkLinks(linked, depth + 1);
      });
      listOf(node, 'selectionEntryGroups', 'selectionEntryGroup').forEach((g) =>
        walkLinks(g, depth + 1)
      );
    };
    walkLinks(datasheet, 0);
    return open;
  };

  models.forEach((model) => {
    const nodes = model.linkNode === undefined ? [model.node] : [model.linkNode, model.node];
    const place: Place = { modelGroupId: model.group.id, label: model.group.name };
    const walk: Walk = {
      model,
      roots: rootsOf(model.build.sources.options),
      parent: { place, copies: 1 },
      open: groupsAbove(model),
      groups: model.wrapperPath ?? [],
      path: new Set(),
    };
    record(walk, nodes, place, 1, nodes[0]);
    // A merged copy of a linked entry holds the target's own children.
    childrenOf(model.node).forEach((c) => visit(c.node, c.tag, { ...walk, open: [], groups: [] }));
    if (model.linkNode !== undefined)
      childrenOf(model.linkNode).forEach((c) =>
        visit(c.node, c.tag, { ...walk, open: [], groups: [] })
      );
  });
  childrenOf(datasheet).forEach((c) =>
    visit(c.node, c.tag, { roots: new Map(), open: [], groups: [], path: new Set() })
  );
  return { found, byTarget, holders };
};

/** The modifiers of a constraint as `LimitModifier`s, or why the limit can't be carried. */
const modifiersOfMax = (
  input: SharedReadInput,
  ctx: UnitContext,
  max: Found,
  noted: (why: string) => void
): LimitModifier[] | string => {
  const host: HostRef = { modelGroupId: '', kind: 'unit' };
  const out: LimitModifier[] = [];
  const seen = new Set<string>();
  for (const holder of Array.from(max.holders)) {
    for (const mod of rawModifiersOf(holder)) {
      if (mod.field !== max.id) continue;
      const value = toNumber(attr(mod.node, 'value'));
      const repeats = listOf(mod.node, 'repeats', 'repeat');
      const raises =
        mod.type === 'set'
          ? value === undefined || value < 0 || value > max.value
          : mod.type !== 'decrement' && (value ?? 1) > 0;
      /** A modifier that can only tighten the limit is left out and counted; one that may loosen it takes the limit with it. */
      const left = (why: string): string | undefined => {
        if (!raises) noted('tightening modifier left out: ' + why);
        return raises ? why : undefined;
      };
      let failed: string | undefined;
      const planned: LimitModifier[] = [];
      const tree = conditionOf(mod);
      const converted = tree === undefined ? undefined : whenOf(ctx, host, tree);
      const when: LimitWhen | undefined = converted?.ok ? converted.value : undefined;
      if (converted !== undefined && !converted.ok) {
        // A detachment or army state is not read: the datasheet's own limit holds without it.
        if (converted.reason === 'army') noted('modifier on an army condition left out');
        failed = converted.reason === 'army' ? undefined : left('condition not expressed');
        if (failed !== undefined) return failed;
        continue;
      }
      if (
        value === undefined ||
        value < 0 ||
        !['set', 'increment', 'decrement'].includes(mod.type ?? '')
      ) {
        failed = left('modifier not expressed (' + String(mod.type) + ')');
      } else if (repeats.length === 0) {
        planned.push(
          mod.type === 'set'
            ? { field: 'max', op: 'set', value }
            : { field: 'max', op: 'add', value: mod.type === 'decrement' ? -value : value }
        );
      } else {
        for (const repeat of repeats) {
          const step = toNumber(attr(repeat, 'value')) ?? 0;
          const times = toNumber(attr(repeat, 'repeats')) ?? 0;
          const count = countOf(ctx, host, attr(repeat, 'scope'), attr(repeat, 'childId'));
          const amount = (mod.type === 'decrement' ? -value : value) * times;
          if (
            mod.type === 'set' ||
            !count.ok ||
            step < 1 ||
            times < 1 ||
            attr(repeat, 'field') !== 'selections'
          ) {
            failed = left('repeat not expressed');
          } else if (step === 1) {
            planned.push({ field: 'max', op: 'add', value: amount, perCount: count.value });
          } else if (
            when === undefined &&
            count.value.kind === 'models' &&
            count.value.modelGroupIds === undefined
          ) {
            // "Once per N models": one step at each multiple of N.
            const offset = attr(repeat, 'roundUp') === 'true' ? step - 1 : 0;
            for (let at = step - offset; at <= input.largest; at += step) {
              planned.push({
                field: 'max',
                op: 'add',
                value: amount,
                when: { count: count.value, op: 'atLeast', value: at },
              });
            }
          } else {
            failed = left('repeat with a step over part of the unit');
          }
        }
      }
      if (failed !== undefined) return failed;
      planned.forEach((p) => {
        const full: LimitModifier = when === undefined || p.when !== undefined ? p : { ...p, when };
        const key = JSON.stringify(full);
        if (!seen.has(key)) out.push(full);
        seen.add(key);
      });
    }
  }
  return out;
};

/** The most the plain changes can lift the maximum to; `undefined` when a repeat can too. */
const loosest = (max: Found): number | undefined => {
  let value = max.value;
  let added = 0;
  for (const holder of Array.from(max.holders)) {
    for (const mod of rawModifiersOf(holder)) {
      if (mod.field !== max.id) continue;
      const by = toNumber(attr(mod.node, 'value'));
      if (mod.type === 'decrement') continue;
      if (by === undefined || by < 0 || listOf(mod.node, 'repeats', 'repeat').length > 0)
        return undefined;
      if (mod.type === 'set') value = Math.max(value, by);
      else if (mod.type === 'increment') added += by;
      else return undefined;
    }
  }
  return value + added;
};

/** Whether a condition counts the models of some groups only, not the unit's size. */
const countsSomeModels = (when: LimitWhen): boolean => {
  if ('count' in when)
    return when.count.kind === 'models' && when.count.modelGroupIds !== undefined;
  return ('all' in when ? when.all : when.any).some(countsSomeModels);
};

/** The wrapper group's own minimum, where its members' minimums don't already give it. */
const poolMinimum = (
  input: SharedReadInput,
  max: Found,
  places: { place: Place }[]
): number | undefined => {
  const own = Array.from(max.holders)
    .flatMap((holder) => listOf(holder, 'constraints', 'constraint'))
    .find(
      (c) =>
        attr(c, 'type') === 'min' &&
        attr(c, 'field') === 'selections' &&
        attr(c, 'scope') === 'parent'
    );
  const value = own === undefined ? undefined : toNumber(attr(own, 'value'));
  const given = input.models
    .filter((m) => places.some((p) => p.place.modelGroupId === m.group.id))
    .reduce((sum, m) => sum + m.group.minQuantity, 0);
  return value !== undefined && value > given ? value : undefined;
};

/** The most a model group's option can be taken by, over every state. */
const potential = (
  base: number | null | undefined,
  modifiers: LimitModifier[] | undefined,
  field: LimitModifier['field']
): number => {
  if (base === undefined || base === null) return Infinity;
  const mine = (modifiers ?? []).filter((m) => m.field === field);
  if (mine.some((m) => m.perCount !== undefined && m.value > 0)) return Infinity;
  const sets = mine.filter((m) => m.op === 'set').map((m) => m.value);
  const adds = mine
    .filter((m) => m.op === 'add' && m.value > 0)
    .reduce((sum, m) => sum + m.value, 0);
  return Math.max(base, ...sets) + adds;
};

/** The fewest models a group ever holds. */
const fewest = (group: ModelGroup): number =>
  (group.limitModifiers ?? []).some((m) => m.field === 'min') ? 0 : group.minQuantity;

/** The most the places can add up to (an upper bound). */
const reachOf = (input: SharedReadInput, places: { place: Place; copies: number }[]): number => {
  const byModel = new Map<string, { place: Place; copies: number }[]>();
  places.forEach((p) =>
    byModel.set(p.place.modelGroupId, [...(byModel.get(p.place.modelGroupId) ?? []), p])
  );
  let total = 0;
  let per = 0;
  byModel.forEach((list, modelGroupId) => {
    const model = modelOf(input.models, modelGroupId);
    const count =
      model === undefined
        ? 1
        : Math.min(
            input.largest,
            potential(model.group.maxQuantity, model.group.limitModifiers, 'max')
          );
    const options = model === undefined ? (input.unitBuild?.options ?? []) : model.build.options;
    const groups = model === undefined ? (input.unitBuild?.groups ?? []) : model.build.groups;
    let sum = 0;
    let copies = 0;
    const picks = new Map<string, number>();
    list.forEach((p) => {
      copies += p.copies;
      if (p.place.optionId === undefined) {
        sum += count * p.copies;
        return;
      }
      const option = options.find((o) => o.id === p.place.optionId);
      if (option === undefined) return;
      const most = Math.min(
        count * potential(option.max, option.limitModifiers, 'max'),
        potential(option.unitMax, option.limitModifiers, 'unitMax')
      );
      const groupId = option.groupId ?? option.id;
      picks.set(groupId, (picks.get(groupId) ?? 0) + most * p.copies);
    });
    picks.forEach((most, groupId) => {
      const group = groups.find((g) => g.id === groupId);
      const cap =
        group === undefined ? Infinity : potential(group.max, group.limitModifiers, 'max') * count;
      sum += Math.min(most, cap);
    });
    total += sum;
    per = Math.max(per, copies);
  });
  // No unit holds more models than its largest size less those the others must have, each with
  // at most `per` of the places.
  const others = input.models
    .filter((m) => !byModel.has(m.group.id))
    .reduce((sum, m) => sum + fewest(m.group), 0);
  return byModel.has('') ? total : Math.min(total, (input.largest - others) * per);
};

const countsOf = (places: { place: Place; copies: number }[]): LimitCount[] => {
  const options: { modelGroupId: string; optionId: string }[] = [];
  const models: { modelGroupId: string; copies: number }[] = [];
  places.forEach(({ place, copies }) => {
    if (place.optionId === undefined) models.push({ modelGroupId: place.modelGroupId, copies });
    else
      for (let i = 0; i < copies; i += 1)
        options.push({ modelGroupId: place.modelGroupId, optionId: place.optionId });
  });
  const counts: LimitCount[] = [];
  if (options.length > 0) counts.push({ kind: 'option', refs: options });
  // A group a model carries two of is counted in a second entry.
  for (let copy = 1; models.some((m) => m.copies >= copy); copy += 1) {
    counts.push({
      kind: 'models',
      modelGroupIds: models.filter((m) => m.copies >= copy).map((m) => m.modelGroupId),
    });
  }
  return counts;
};

/** A group's name where it is a label, not an instruction ("Up to 2") or a size. */
const labelOfGroup = (group: string | undefined): string | undefined => {
  const label = group?.replace(/^\d+(\s*-\s*\d+)?\s+/, '');
  return label && /^(?!up to\b)[A-Za-z0-9 '’-]+$/i.test(label) && label.length <= MAX_NAME
    ? label
    : undefined;
};

const joined = (names: string[]): string => Array.from(new Set(names)).join(' / ');

/**
 * What a limit's id is made of. Ids must not move when the naming rule does, so this stays apart
 * from `nameOf`; `undefined` leaves the limit out.
 */
const idSeedOf = (
  input: SharedReadInput,
  places: { place: Place }[],
  group: string | undefined
): string | undefined => {
  const full = joined(places.map((p) => p.place.label));
  if (full.length <= MAX_NAME) return full;
  const types = joined(
    places.map((p) => modelOf(input.models, p.place.modelGroupId)?.group.typeName ?? p.place.label)
  );
  return labelOfGroup(group) ?? (types.length <= MAX_NAME ? types : undefined);
};

/** "X w/ a / b" for "X w/ a / X w/ b"; names without "w/" first, so none reads as a weapon. */
const factored = (labels: string[]): string[] => {
  const plain: string[] = [];
  const heads = new Map<string, string[]>();
  labels.forEach((label) => {
    const hit = /^(.*?\bw\/)\s*(.+)$/i.exec(label);
    if (hit === null) plain.push(label);
    else heads.set(hit[1], [...(heads.get(hit[1]) ?? []), hit[2]]);
  });
  heads.forEach((tails, head) =>
    tails.forEach((tail, i) => plain.push(i === 0 ? head + ' ' + tail : tail))
  );
  return plain;
};

/** A name or item as compared: case and spaces don't count. */
const plainly = (text: string): string => text.replace(/\s+/g, '').toLowerCase();

/** Whether a name is that of a model type, or its plural. */
const namesType = (name: string, type: string | undefined): boolean =>
  type !== undefined && [type, type + 's'].some((t) => plainly(t) === plainly(name));

/** Whether an item is one a name describes; a "w/" tail does not make it another item. */
const namesItem = (name: string, item: string): boolean =>
  [item, item.replace(/\s*\bw\/.*$/i, '')].some((i) => plainly(i) === plainly(name));

/**
 * Whether everything `name` describes among `scope` (absent: the whole unit) is counted: the model
 * groups of that name or type, the items carried under it and the options offering it.
 */
const isTrue = (
  input: SharedReadInput,
  places: { place: Place }[],
  name: string,
  scope?: ReadonlySet<string>
): boolean => {
  const counted = new Set(places.map((p) => placeKey(p.place)));
  const owners = input.models.filter((m) => scope === undefined || scope.has(m.group.id));
  const optionsCounted = (
    modelGroupId: string,
    options: { id: string; name?: string }[]
  ): boolean =>
    options.every(
      (o) =>
        !namesItem(name, o.name ?? o.id) ||
        counted.has(placeKey({ modelGroupId, optionId: o.id, label: name }))
    );
  const modelsTrue = owners.every(({ group, build }) => {
    if (!optionsCounted(group.id, build.options)) return false;
    if (counted.has(placeKey({ modelGroupId: group.id, label: name }))) return true;
    // A carried item a choice group replaces is one of that group's options, judged above.
    const replaced = new Set((group.wargearGroups ?? []).flatMap((g) => g.replaces ?? []));
    return !(
      plainly(group.name) === plainly(name) ||
      namesType(name, group.typeName) ||
      group.equippedWargear.some(
        (id) => !replaced.has(id) && namesItem(name, group.wargearNames?.[id] ?? id)
      )
    );
  });
  return modelsTrue && (scope !== undefined || optionsCounted('', input.unitBuild?.options ?? []));
};

/** Whose the items are, where they alone say too much: the models' type, or the one loadout. */
const ownerOf = (
  input: SharedReadInput,
  places: { place: Place }[]
): { head: string; scope: Set<string> } | undefined => {
  const ids = new Set(places.map((p) => p.place.modelGroupId));
  const owners = Array.from(ids).map((id) => modelOf(input.models, id)?.group);
  if (places.every((p) => p.place.optionId !== undefined)) {
    const [only] = owners;
    return owners.length === 1 && only !== undefined
      ? { head: only.name + ', ', scope: ids }
      : undefined;
  }
  // A group without a `typeName` is its own type.
  const typeOf = (g: ModelGroup | undefined): string | undefined => g?.typeName ?? g?.name;
  const type = typeOf(owners[0]);
  const itemsOfOneType =
    type !== undefined &&
    owners.every((g) => typeOf(g) === type) &&
    places.every(
      (p) =>
        p.place.optionId === undefined &&
        p.place.label !== modelOf(input.models, p.place.modelGroupId)?.group.name
    );
  return itemsOfOneType
    ? {
        head: type + ' w/ ',
        scope: new Set(input.models.filter((m) => typeOf(m.group) === type).map((m) => m.group.id)),
      }
    : undefined;
};

/**
 * The name a player reads in warnings and on blocked buttons: the counted picks and models, a
 * slot's starting pick last. Everything it describes is counted (`isTrue`), and every counted
 * place is described by it or by its "and N more". A list too long gives way to the BSData group's
 * label (only where that describes every counted place), then shares its "X w/" heads, then names
 * the model types it counts whole, then ends in "and N more". Where the bare items describe more
 * than is counted, it says whose they are instead ("Type w/ item"; "Loadout, item / item").
 */
const nameOf = (
  input: SharedReadInput,
  places: { place: Place }[],
  group: string | undefined,
  taken: ReadonlySet<string>
): string | undefined => {
  const starts = ({ modelGroupId, optionId }: Place): boolean => {
    const build = modelOf(input.models, modelGroupId)?.build ?? input.unitBuild;
    return (build?.groups ?? []).some((g) => g.defaultOptionIds?.includes(optionId ?? ''));
  };
  const labels = Array.from(
    new Set(
      [...places]
        .sort((a, b) => Number(starts(a.place)) - Number(starts(b.place)))
        .map((p) => p.place.label.replace(/\s+/g, ' ').trim())
    )
  );
  /** The whole list after `head`, then ever shorter ones ending in "and N more". */
  const listed = (
    head: string,
    scope?: ReadonlySet<string>
  ): { whole: string[]; cut: string[] } => {
    const sayable = labels.filter((l) => isTrue(input, places, l, scope));
    const items = factored(sayable);
    const cut: string[] = [];
    for (let shown = Math.min(items.length, labels.length - 1); shown > 0; shown -= 1) {
      const more = String(labels.length - shown);
      cut.push(head + joined(items.slice(0, shown)) + ' and ' + more + ' more');
    }
    return { whole: sayable.length === labels.length ? [head + joined(items)] : [], cut };
  };
  const bare = listed('');
  const clear = bare.whole.length > 0;
  const label = labelOfGroup(group);
  const types = places.map((p) =>
    p.place.optionId === undefined
      ? modelOf(input.models, p.place.modelGroupId)?.group.typeName
      : undefined
  );
  const whole = types.every((t): t is string => t !== undefined && isTrue(input, places, t));
  // A group's label speaks of loadouts, not of a plain model (one named as its type is); a label
  // that is a type's name, or its plural, must count that type and nothing else.
  const describesAll = (name: string): boolean => {
    const typed = input.models.some((m) => namesType(name, m.group.typeName));
    return places.every(({ place }) => {
      const own = modelOf(input.models, place.modelGroupId)?.group;
      if (typed) return namesType(name, own?.typeName);
      return place.optionId !== undefined || own?.name !== own?.typeName;
    });
  };
  const owner = clear ? undefined : ownerOf(input, places);
  const owned = owner === undefined ? undefined : listed(owner.head, owner.scope);
  const candidates = [
    ...(clear ? [joined(labels)] : []),
    // Before the group's label, which over one slot is often an instruction ("Replace ...").
    ...(owned === undefined ? [] : [...owned.whole, ...owned.cut]),
    ...(label !== undefined && isTrue(input, places, label) && describesAll(label) ? [label] : []),
    ...bare.whole,
    ...(whole ? [joined(types as string[])] : []),
    ...bare.cut,
  ];
  return candidates.find((name) => name.length <= MAX_NAME && !taken.has(name));
};

/** A limit as read, before the covered ones go and the rest are named. */
interface Candidate {
  id: string;
  places: { place: Place; copies: number }[];
  /** Absent: no limit until a modifier sets one. */
  max: number | undefined;
  modifiers: LimitModifier[];
  group: string | undefined;
  form: string;
  min?: number;
}

/** The lowest and the highest a candidate's maximum can stand at (bounds). */
export const span = ({
  max,
  modifiers,
}: Pick<Candidate, 'max' | 'modifiers'>): { low: number; high: number } => {
  if (max === undefined && modifiers.length === 0) return { low: 0, high: Infinity };
  return {
    low:
      max === undefined
        ? Math.min(...modifiers.map((m) => m.value))
        : modifiers.some((m) => (m.op === 'set' ? m.value < max : m.value < 0))
          ? 0
          : max,
    high: potential(max, modifiers, 'max'),
  };
};

/** Whether `wide` alone already refuses everything `narrow` does, in every state. */
const covers = (wide: Candidate, narrow: Candidate): boolean => {
  const held = new Map(wide.places.map((p) => [placeKey(p.place), p.copies]));
  return (
    narrow.min === undefined &&
    narrow.places.every((p) => (held.get(placeKey(p.place)) ?? 0) >= p.copies) &&
    (span(wide).high <= span(narrow).low ||
      ((wide.max ?? Infinity) <= (narrow.max ?? Infinity) &&
        JSON.stringify(wide.modifiers) === JSON.stringify(narrow.modifiers)))
  );
};

/**
 * The form an `add error` that is no "cannot have both" is counted under. One that asks about the
 * force or the roster (Boarding Actions, Warlord) rules on an army, not on a unit's wargear, so it
 * is no loss here. A "per N models" message is a cap the limit modifiers read, or count. The rest
 * is a loss: a rule over one unit's picks that nothing reads.
 */
const errorForm = (tree: CondTree | undefined, message: string): string => {
  const army = (t: CondTree): boolean =>
    'test' in t
      ? ['force', 'roster'].includes(attr(t.test, 'scope') ?? '')
      : ('all' in t ? t.all : t.any).some(army);
  if (tree !== undefined && army(tree)) return 'add error on the army, not a unit limit';
  return /per\s+\d+\s+models?/i.test(message)
    ? 'add error with a per-N-models message not read'
    : 'add error over the unit not read';
};

/** Every shared limit of a unit. Call after `attachLimits` and once the types are assigned. */
export const readSharedLimits = (input: SharedReadInput): SharedLimit[] => {
  const { datasheet, models, diagnostics } = input;
  const unitKey = input.unit.faction + ' / ' + input.unit.name;
  const skip = (form: string): void => {
    const units = diagnostics.sharedSkipped.get(form) ?? new Set<string>();
    units.add(unitKey);
    diagnostics.sharedSkipped.set(form, units);
  };
  const datasheetId = attr(datasheet, 'id');
  const ctx = unitContextOf(datasheetId, models, input.branchUpgradeMins, input.unitBuild, input.index);
  const { found, byTarget, holders } = collectPlaces(input);
  const groups: ModelGroup[] = models.map((m) => m.group);
  const oneModel = groups.length === 1 && groups[0].maxQuantity === 1;

  let kept: Candidate[] = [];
  const seen = new Set<string>();
  const ids = new Set<string>();
  const unnamed = 'no name within ' + MAX_NAME + ' characters';
  const emit = (
    places: { place: Place; copies: number }[],
    max: number | undefined,
    modifiers: LimitModifier[],
    group: string | undefined,
    form: string,
    min?: number
  ): void => {
    const key = JSON.stringify([
      places.map((p) => placeKey(p.place) + 'x' + p.copies).sort(),
      max,
      modifiers,
    ]);
    if (seen.has(key)) return;
    seen.add(key);
    const seed = idSeedOf(input, places, group);
    if (seed === undefined) return skip(unnamed);
    const id = uniqueId(slug(seed).slice(0, 60), ids);
    kept.push({ id, places, max, modifiers, group, form, min });
  };

  for (const max of Array.from(found.values())) {
    const everyUse =
      max.target !== undefined && !max.alone && max.scope !== 'parent' && max.scope !== 'self';
    let places = Array.from(
      (everyUse ? (byTarget.get(max.target as string) ?? max.places) : max.places).values()
    ).map((p) => ({
      place: p.place,
      copies: Array.from(p.by.values()).reduce((a, b) => a + b, 0),
    }));
    if (places.length === 0) continue;
    const scope = max.scope;
    let form = 'unit-wide maximum';
    let groupFloorOnly = false;
    if (scope === 'parent' || scope === 'self') {
      const wrapperId = Array.from(max.holders).flatMap(idsOf);
      if (wrapperId.some((id) => input.skipWrappers.has(id))) continue;
      const modelPool = max.group !== undefined && places.every((p) => p.place.optionId === undefined);
      const groupIds = new Set(
        places.flatMap((p) => {
          if (p.place.optionId === undefined) return [];
          const model = modelOf(models, p.place.modelGroupId);
          const opt = model?.build.options.find((o) => o.id === p.place.optionId);
          return opt === undefined ? [] : [opt.groupId ?? opt.id];
        })
      );
      const singleUnitLoadout =
        oneModel && max.group !== undefined && places.every((p) => p.place.optionId !== undefined) && groupIds.size > 1;
      if (!modelPool && !singleUnitLoadout) continue;
      form = modelPool ? 'maximum on a group of model entries' : 'maximum of a one-model unit';
    } else if (scope === 'force' || scope === 'roster') {
      continue;
    } else if (scope === 'model' || scope === 'model-or-unit') {
      if (!oneModel) {
        skip('maximum per model');
        continue;
      }
      form = 'maximum of a one-model unit';
    } else if (scope !== 'unit' && scope !== 'root-entry' && scope !== datasheetId) {
      const under = models.filter(
        (m) =>
          (m.wrapperPath ?? []).includes(scope) ||
          idsOf(m.node).includes(scope) ||
          (m.linkNode !== undefined && idsOf(m.linkNode).includes(scope))
      );
      // Another datasheet's scope says nothing about this unit.
      if (under.length === 0) continue;
      const isGroup = under.some((m) => (m.wrapperPath ?? []).includes(scope));
      const singleGroup =
        under.length === 1 &&
        potential(under[0].group.maxQuantity, under[0].group.limitModifiers, 'max') === 1;
      if (!isGroup && !oneModel && !singleGroup) {
        skip('maximum per model');
        continue;
      }
      places = places.filter((p) => under.some((m) => m.group.id === p.place.modelGroupId));
      if (places.length === 0) continue;
    }
    if (max.value < 0) {
      const set = Array.from(max.holders)
        .flatMap(rawModifiersOf)
        .some((mod) => mod.field === max.id);
      if (set) skip(form + ': no base, a modifier sets one');
      continue;
    }
    let modifiers = modifiersOfMax(input, ctx, max, (why) => skip(form + ': ' + why));
    let value = max.value;
    // A cap on models that rises with other models is the squad's composition, which the point
    // tiers carry; where BSData's is tighter than print, print holds.
    const composition =
      typeof modifiers !== 'string' &&
      form === 'maximum on a group of model entries' &&
      modifiers.some((m) => m.when !== undefined && countsSomeModels(m.when));
    if (typeof modifiers === 'string' || composition) {
      const why = typeof modifiers === 'string' ? modifiers : 'squad composition';
      const most = loosest(max);
      // Held at the most the source ever allows, which no state can exceed rightly.
      skip(form + ': ' + why + (most === undefined ? '' : ', held at its loosest'));
      if (most === undefined) continue;
      modifiers = [];
      value = most;
    }
  const floor =
      form === 'maximum on a group of model entries'
        ? (() => {
            const raw = poolMinimum(input, max, places);
            if (raw === undefined) return undefined;
            const mgIds = new Set(places.map((p) => p.place.modelGroupId));
            const outsideMax = models
              .filter((m) => !mgIds.has(m.group.id))
              .reduce((sum, m) => sum + potential(m.group.maxQuantity, m.group.limitModifiers, 'max'), 0);
            return input.smallest !== undefined
              ? input.smallest - outsideMax < raw
                ? raw
                : undefined
              : input.pricedByMix
                ? raw
                : undefined;
          })()
        : undefined;
    // Never passed: below what every state allows.
    const lowest = modifiers.some((m) => (m.op === 'set' ? m.value < value : m.value < 0))
      ? 0
      : value;
    if (reachOf(input, places) <= lowest) {
      if (floor === undefined) continue;
      groupFloorOnly = true;
    }
    // `unitMax` counts an option id over every model group, and a model group has bounds of its
    // own: either may carry the limit already.
    const optionIds = new Set(places.map((p) => p.place.optionId));
    if (!groupFloorOnly && optionIds.size === 1 && places.every((p) => p.copies === 1)) {
      const [optionId] = Array.from(optionIds);
      const carriesIt = ({ place }: { place: Place }): boolean => {
        const model = modelOf(models, place.modelGroupId);
        const options = model === undefined ? input.unitBuild?.options : model.build.options;
        return options?.find((o) => o.id === optionId)?.unitMax !== undefined;
      };
      if (optionId !== undefined && places.every(carriesIt)) continue;
      const model = modelOf(models, places[0].place.modelGroupId);
      if (
        optionId === undefined &&
        places.length === 1 &&
        model !== undefined &&
        potential(model.group.maxQuantity, model.group.limitModifiers, 'max') <= value
      ) {
        continue;
      }
    }
    emit(places, groupFloorOnly ? undefined : value, groupFloorOnly ? [] : modifiers, max.group, form, floor);
  }

  // "Cannot have both": an error over two entries of which the unit may hold one of each.
  const unitScope = (s: string | undefined): boolean => s === 'unit' || s === datasheetId;
  const holdsOne = (id: string): boolean =>
    Array.from(found.values()).some(
      (m) =>
        m.value === 1 &&
        (unitScope(m.scope) || (oneModel && m.scope === 'model')) &&
        Array.from(m.holders).some((h) => idsOf(h).includes(id))
    );
  const placesOf = (id: string): { place: Place; copies: number }[] =>
    Array.from(byTarget.get(id)?.values() ?? []).map((p) => ({
      place: p.place,
      copies: Array.from(p.by.values()).reduce((a, b) => a + b, 0),
    }));
  const mostOf = (id: string): number => reachOf(input, placesOf(id));
  const exclusion = (tree: CondTree | undefined): { place: Place; copies: number }[] | undefined => {
    const tests: XmlNode[] = [];
    let plain = true;
    const flat = (t: CondTree): void => {
      if ('test' in t) tests.push(t.test);
      else if ('all' in t) t.all.forEach(flat);
      else plain = false;
    };
    if (tree !== undefined) flat(tree);
    const both = tests.map((t) => attr(t, 'childId') ?? '');
    if (
      !plain ||
      tests.length !== 2 ||
      both[0] === both[1] ||
      tests.some(
        (t) =>
          attr(t, 'type') !== 'atLeast' || attr(t, 'value') !== '1' || !unitScope(attr(t, 'scope'))
      ) ||
      !both.every(holdsOne)
    ) {
      return undefined;
    }
    return both.flatMap((id) => placesOf(id).map((p) => ({ place: p.place, copies: 1 })));
  };

  /** A message that states a cap on one entry, whatever that entry is (`errorCaps.ts`). */
  const isWrapperOrModelId = (id: string | undefined): boolean =>
    id !== undefined &&
    models.some(
      (m) =>
        (m.wrapperPath ?? []).includes(id) ||
        idsOf(m.node).includes(id) ||
        (m.linkNode !== undefined && idsOf(m.linkNode).includes(id))
    );
  const capScopeOk = (scope: string | undefined): boolean =>
    unitScope(scope) ||
    scope === 'parent' ||
    scope === 'self' ||
    isWrapperOrModelId(scope) ||
    (oneModel && (scope === 'model' || scope === 'model-or-unit'));
  const countsModels = (test: XmlNode): boolean => {
    const cid = attr(test, 'childId');
    return cid === 'model' || isWrapperOrModelId(cid);
  };
  const cap = (mod: RawModifier, tree: CondTree | undefined): boolean => {
    const read = errorCapOf(tree, mostOf, capScopeOk, countsModels);
    if (read === undefined) return false;
    const places = placesOf(read.childId);
    if (places.length === 0) return false;
    // What `limits.ts` carries on one option or one model group needs no second copy.
    const one = places.length === 1 && places[0].copies === 1;
    if (input.errorsRead?.has(mod.node) && one) return true;
    const steps: { max: number; when?: LimitWhen }[] = [];
    for (const step of read.steps) {
      if (step.when.length === 0) {
        steps.push({ max: step.max });
        continue;
      }
      const tests = step.when.map((test) => ({ test }));
      const converted = whenOf(
        ctx,
        { modelGroupId: '', kind: 'unit' },
        tests.length === 1 ? tests[0] : { all: tests }
      );
      if (!converted.ok) return false;
      steps.push({ max: step.max, when: converted.value });
    }
    // Never passed: no state holds more than the tightest step allows.
    if (reachOf(input, places) <= Math.min(...steps.map((s) => s.max))) return true;
    const { max, modifiers } = capModifiers(steps);
    emit(places, max, modifiers, undefined, 'error message read as a cap');
    return true;
  };

  holders.forEach((holder) =>
    rawModifiersOf(holder)
      .filter((mod) => mod.field === 'error' && mod.type === 'add')
      .forEach((mod) => {
        const tree = conditionOf(mod);
        const places = exclusion(tree);
        if (places !== undefined) {
          if (places.length > 1 && reachOf(input, places) > 1)
            emit(places, 1, [], undefined, 'two entries that exclude each other');
          return;
        }
        if (!cap(mod, tree) && !input.errorsRead?.has(mod.node))
          skip(errorForm(tree, attr(mod.node, 'value') ?? ''));
      })
  );

  // Combine a plain constraint max with an unbased error-cap modifier list on the exact same
  // places (e.g. Blightlord Terminators' Combi-weapon: max 6, set 3 under 10, set 0 under 5).
  const placeSig = (places: { place: Place; copies: number }[]): string =>
    JSON.stringify(places.map((p) => placeKey(p.place) + 'x' + p.copies).sort());
  const merged: Candidate[] = [];
  for (const cand of kept) {
    if (cand.min === undefined && cand.max === undefined && cand.modifiers.every((m) => m.op === 'set')) {
      const sig = placeSig(cand.places);
      const base = merged.find(
        (b) =>
          b.min === undefined &&
          b.max !== undefined &&
          b.modifiers.length === 0 &&
          placeSig(b.places) === sig &&
          cand.modifiers.every((m) => m.value <= (b.max as number))
      );
      if (base !== undefined) {
        base.modifiers = cand.modifiers.filter((m) => m.value < (base.max as number));
        base.form = cand.form;
        continue;
      }
    }
    merged.push(cand);
  }
  kept = merged;
  kept.forEach((narrow) => {
    if (kept.some((wide) => wide !== narrow && covers(wide, narrow)))
      kept = kept.filter((c) => c !== narrow);
  });
  const out: SharedLimit[] = [];
  const names = new Set<string>();
  kept.forEach(({ id, places, max, modifiers, group, form, min }) => {
    const name = nameOf(input, places, group, names);
    if (name === undefined) {
      throw new Error(unitKey + ': no true name within ' + MAX_NAME + ' characters for ' + id);
    }
    names.add(name);
    out.push({
      id,
      name,
      count: countsOf(places),
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
      ...(modifiers.length > 0 ? { limitModifiers: modifiers } : {}),
    });
    diagnostics.sharedCarried.set(
      form,
      (diagnostics.sharedCarried.get(form) ?? new Set<string>()).add(unitKey)
    );
  });
  return out;
};
