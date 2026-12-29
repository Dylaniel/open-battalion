/**
 * The modifiers BSData puts on a weapon profile of a [Crucible] datasheet (task 20.20). One that
 * holds with nothing picked changes the weapon, e.g. a number set for a Crucible character only.
 * The others count a pick (its text says what the weapons gain) or Crusade content. Anything
 * else fails the run. Pure; importable by tests.
 */

import { attr } from './common';
import type { SourceIndex, XmlNode } from './common';
import { applies } from './crucibleState';
import type { HeldState } from './crucibleState';
import { characteristics } from './modelEntries';
import { applyProfileModifier, profileModifiersOf } from './weaponModifiers';

export const crucibleProfileReader = (
  index: SourceIndex,
  datasheet: XmlNode,
  context: string,
  catalogueId = ''
): ((profile: XmlNode) => Map<string, string>) => {
  const state: HeldState = {
    index,
    context,
    catalogueId,
    ownIds: new Set([attr(datasheet, 'id') ?? '']),
    held: [],
    keywords: new Set(),
  };
  return (profile) => {
    const out = characteristics(profile);
    const profileName = attr(profile, 'name') ?? '';
    profileModifiersOf(profile).forEach((modifier) => {
      const owners = modifier.groups.concat([modifier.node]);
      if (!applies({ node: modifier.node, owners }, state)) return;
      applyProfileModifier(index, profileName, modifier, out, context);
    });
    return out;
  };
};
