/**
 * Applies BSData's weapon profile modifiers (task 21.81) that are true for a datasheet with
 * nothing picked, plus true conditional entry-level `affects=` modifiers targeting profiles on
 * the same entry, and `<infoLink type="profile">` modifiers pointing to weapon profiles.
 *
 * Shared by `weapons.ts` (via `collectWeaponModifiers`) and `crucibleProfiles.ts` (via
 * `profileModifiersOf` + `applyProfileModifier`) so nothing applies twice. Pure; no side effects.
 */

import { isEnhancementGroup, pathStepOf } from './abilities';
import {
  CTAN_POWERS_PROFILE,
  MELEE_PROFILE,
  META_SUBTREES,
  RANGED_PROFILE,
  attr,
  listOf,
  resolve,
} from './common';
import type { SourceIndex, XmlNode } from './common';
import { categoryAdds, conditionState } from './hidden';
import type { Forces, PathStep, Scene, Tri } from './hidden';
import { characteristics } from './modelEntries';

/** A modifier element together with the modifierGroups that enclose it. */
export interface ProfileModifier {
  node: XmlNode;
  groups: XmlNode[];
}

/** Collects every modifier on `holder`, including those nested inside modifierGroups. */
export const profileModifiersOf = (holder: XmlNode, groups: XmlNode[] = []): ProfileModifier[] =>
  listOf(holder, 'modifiers', 'modifier')
    .map((node) => ({ node, groups }))
    .concat(
      listOf(holder, 'modifierGroups', 'modifierGroup').flatMap((group) =>
        profileModifiersOf(group, groups.concat([group]))
      )
    );

/** Fields on a weapon profile that say whether/how it is listed, not its stats or keywords. */
const IGNORED_MODIFIER_FIELDS = new Set(['hidden', 'name', 'annotation']);

/** Appends comma-separated keywords without duplicating ones already present (case-insensitive). */
const appendKeywords = (current: string, added: string): string => {
  const existing =
    current === '' || current === '-'
      ? []
      : current
          .split(',')
          .map((k) => k.trim())
          .filter((k) => k !== '' && k !== '-');
  const seen = new Set(existing.map((k) => k.toLowerCase()));
  const next = [...existing];
  added
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k !== '' && k !== '-')
    .forEach((k) => {
      const lower = k.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        next.push(k);
      }
    });
  return next.join(', ');
};

/**
 * Applies one true modifier to a weapon profile's characteristic map. Throws if the modifier is
 * not `set` (unless `allowAppendKeywords` is true for an entry-level `affects=` keyword append)
 * or names an unknown/absent characteristic.
 */
export const applyProfileModifier = (
  index: SourceIndex,
  profileName: string,
  modifier: ProfileModifier,
  values: Map<string, string>,
  context: string,
  allowAppendKeywords = false
): void => {
  const field = attr(modifier.node, 'field') ?? '';
  if (IGNORED_MODIFIER_FIELDS.has(field)) return;
  const node = resolve(index, field);
  const characteristic = node === undefined ? undefined : attr(node, 'name');
  const modType = attr(modifier.node, 'type');
  const modValue = attr(modifier.node, 'value') ?? '';
  if (modType === 'append' && allowAppendKeywords && characteristic === 'Keywords' && values.has('Keywords')) {
    values.set('Keywords', appendKeywords(values.get('Keywords') ?? '', modValue));
    return;
  }
  if (modType !== 'set' || characteristic === undefined || !values.has(characteristic)) {
    throw new Error(context + ': weapon profile modifier not read: ' + profileName);
  }
  values.set(characteristic, modValue);
};

const combine = (states: Tri[], mode: 'and' | 'or'): Tri => {
  const decisive = mode === 'or';
  if (states.indexOf(decisive) !== -1) return decisive;
  return states.indexOf(undefined) !== -1 ? undefined : !decisive;
};

const holderState = (holder: XmlNode, mode: 'and' | 'or', scene: Scene): Tri => {
  if (holder.repeats !== undefined || holder.localConditionGroups !== undefined) return undefined;
  const states: Tri[] = listOf(holder, 'conditions', 'condition').map((c) => conditionState(c, scene));
  listOf(holder, 'conditionGroups', 'conditionGroup').forEach((group) => {
    states.push(holderState(group, attr(group, 'type') === 'or' ? 'or' : 'and', scene));
  });
  return states.length === 0 ? true : combine(states, mode);
};

const modifierState = (modifier: ProfileModifier, scene: Scene): Tri =>
  combine(
    modifier.groups.concat([modifier.node]).map((holder) => holderState(holder, 'and', scene)),
    'and'
  );

const hasConditions = (modifier: ProfileModifier): boolean =>
  modifier.groups
    .concat([modifier.node])
    .some(
      (holder) =>
        listOf(holder, 'conditions', 'condition').length > 0 ||
        listOf(holder, 'conditionGroups', 'conditionGroup').length > 0
    );

/** Matches an entry-level `affects=` attribute targeting profiles directly on the entry. */
const AFFECTS_PROFILE_RE = /^(?:entries\.)?profiles\.(Ranged Weapons|Melee Weapons|C'tan Powers)$/;

const WEAPON_TYPES = [RANGED_PROFILE, MELEE_PROFILE, CTAN_POWERS_PROFILE] as const;

interface LinkedProfile {
  profile: XmlNode;
  typeName: string;
  linkModifiers: ProfileModifier[];
}

const ANY_DATASHEET: Scene = { path: [], forces: { ids: new Set<string>() } };
const isHiddenLinkOrGroup = (node: XmlNode): boolean =>
  listOf(node, 'modifiers', 'modifier').length === 0 && attr(node, 'hidden') === 'true';

/**
 * Mirrors `profilesOf` for weapon profiles while preserving any modifiers attached to the
 * `<infoLink type="profile">` referencing the profile (e.g. Adepta Sororitas Palatine).
 */
const weaponProfilesWithLinks = (node: XmlNode, index: SourceIndex): LinkedProfile[] => {
  const out: LinkedProfile[] = [];
  listOf(node, 'profiles', 'profile').forEach((profile) => {
    const typeName = attr(profile, 'typeName') ?? '';
    if ((WEAPON_TYPES as readonly string[]).includes(typeName)) {
      out.push({ profile, typeName, linkModifiers: [] });
    }
  });
  const open = new Set<XmlNode>();
  const read = (holder: XmlNode, inGroup: boolean): void => {
    const groups: XmlNode[] = [];
    listOf(holder, 'infoLinks', 'infoLink').forEach((link) => {
      const type = attr(link, 'type');
      if (type !== 'profile' && type !== 'infoGroup') return;
      const target = resolve(index, attr(link, 'targetId'));
      if (target === undefined) return;
      if ((inGroup || type === 'infoGroup') && isHiddenLinkOrGroup(link)) return;
      if (type === 'infoGroup') {
        groups.push(target);
      } else {
        const typeName = attr(target, 'typeName') ?? '';
        if ((WEAPON_TYPES as readonly string[]).includes(typeName)) {
          out.push({ profile: target, typeName, linkModifiers: profileModifiersOf(link) });
        }
      }
    });
    listOf(holder, 'infoGroups', 'infoGroup').forEach((group) => groups.push(group));
    groups.forEach((group) => {
      if (open.has(group) || (isHiddenLinkOrGroup(group) && ANY_DATASHEET.path.length === 0)) return;
      open.add(group);
      listOf(group, 'profiles', 'profile').forEach((profile) => {
        const typeName = attr(profile, 'typeName') ?? '';
        if ((WEAPON_TYPES as readonly string[]).includes(typeName)) {
          out.push({ profile, typeName, linkModifiers: [] });
        }
      });
      read(group, true);
      open.delete(group);
    });
  };
  read(node, false);
  return out;
};

const signatureOf = (values: ReadonlyMap<string, string>): string =>
  JSON.stringify(Array.from(values.entries()).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Second, path-carrying pass over a datasheet's weapon profiles (leaving `walkSubtree` order
 * untouched). Returns the modified characteristic map for each profile id encountered. If two
 * paths within the same datasheet produce different values for the same profile id, throws
 * listing both.
 */
export const collectWeaponModifiers = (
  index: SourceIndex,
  datasheet: XmlNode,
  rootLinks: readonly XmlNode[],
  catalogueId: string,
  forces: Forces,
  context: string,
  maxDepth = 8
): Map<string, Map<string, string>> => {
  const results = new Map<string, { values: Map<string, string>; sig: string; name: string }>();

  const walk = (
    node: XmlNode,
    links: XmlNode[],
    depth: number,
    pathSteps: PathStep[],
    onPath: ReadonlySet<string>
  ): void => {
    if (depth > maxDepth) return;
    const nodeName = attr(node, 'name') ?? '';
    if (META_SUBTREES.includes(nodeName) || isEnhancementGroup(nodeName)) return;
    const nodeId = attr(node, 'id');
    if (nodeId !== undefined && onPath.has(nodeId)) return;
    const nextOnPath = nodeId !== undefined ? new Set(onPath).add(nodeId) : onPath;

    const step = pathStepOf(node, links);
    const sceneBase: Scene = { catalogueId, path: pathSteps.concat([step]), forces };
    step.addedCategories = categoryAdds(node, sceneBase);
    const scene: Scene = { catalogueId, path: pathSteps.concat([step]), forces };

    const entryAffects = [node, ...links]
      .flatMap((holder) => profileModifiersOf(holder))
      .filter((modifier) => {
        const affects = attr(modifier.node, 'affects') ?? '';
        if (!AFFECTS_PROFILE_RE.test(affects)) return false;
        if (!hasConditions(modifier)) return false;
        return modifierState(modifier, scene) === true;
      });

    weaponProfilesWithLinks(node, index).forEach(({ profile, typeName, linkModifiers }) => {
      const profileId = attr(profile, 'id');
      if (profileId === undefined) return;
      const profileName = attr(profile, 'name') ?? profileId;
      const values = characteristics(profile);
      let changed = false;

      profileModifiersOf(profile).forEach((modifier) => {
        if (modifierState(modifier, scene) !== true) return;
        applyProfileModifier(index, profileName, modifier, values, context);
        changed = true;
      });
      linkModifiers.forEach((modifier) => {
        if (modifierState(modifier, scene) !== true) return;
        applyProfileModifier(index, profileName, modifier, values, context);
        changed = true;
      });
      entryAffects.forEach((modifier) => {
        const affects = attr(modifier.node, 'affects') ?? '';
        const targetType = AFFECTS_PROFILE_RE.exec(affects)?.[1];
        if (targetType !== typeName) return;
        applyProfileModifier(index, profileName, modifier, values, context, true);
        changed = true;
      });

      if (!changed && !results.has(profileId)) return;
      const sig = signatureOf(values);
      const existing = results.get(profileId);
      if (existing !== undefined && existing.sig !== sig) {
        throw new Error(
          context +
            ': weapon profile ' +
            profileName +
            ' (' +
            profileId +
            ') gets different values along two paths: ' +
            existing.sig +
            ' vs ' +
            sig
        );
      }
      if (existing === undefined) {
        results.set(profileId, { values, sig, name: profileName });
      }
    });

    const children = listOf(node, 'selectionEntries', 'selectionEntry')
      .concat(listOf(node, 'selectionEntryGroups', 'selectionEntryGroup'))
      .concat(listOf(node, 'sharedSelectionEntries', 'selectionEntry'));
    for (let i = 0; i < children.length; i += 1) {
      walk(children[i], [], depth + 1, scene.path, nextOnPath);
    }

    const childLinks = listOf(node, 'entryLinks', 'entryLink');
    for (let i = 0; i < childLinks.length; i += 1) {
      const link = childLinks[i];
      const linkName = attr(link, 'name') ?? '';
      if (META_SUBTREES.includes(linkName) || isEnhancementGroup(linkName)) continue;
      const target = resolve(index, attr(link, 'targetId'));
      if (target === undefined) continue;
      walk(target, [link], depth + 1, scene.path, nextOnPath);
      if (depth + 1 <= maxDepth) {
        const linkChildren = listOf(link, 'selectionEntries', 'selectionEntry')
          .concat(listOf(link, 'selectionEntryGroups', 'selectionEntryGroup'));
        for (let j = 0; j < linkChildren.length; j += 1) {
          walk(linkChildren[j], [], depth + 2, scene.path, nextOnPath);
        }
      }
    }
  };

  walk(datasheet, [...rootLinks], 0, [], new Set());

  const out = new Map<string, Map<string, string>>();
  results.forEach((entry, id) => {
    out.set(id, entry.values);
  });
  return out;
};
