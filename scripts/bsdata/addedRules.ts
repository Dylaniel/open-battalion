/**
 * Rule-name normalisation, BSData rule-link value modifiers, and the hand-maintained tables of
 * rules BSData lacks, gets wrong, or lists without print giving them (task 21.32). No game text
 * lives here: only BSData ids, names, values, suffixes and short reasons.
 *
 * Every table is checked strictly: a row that matches nothing, or an `ADDED_RULES` row whose rule
 * BSData now provides on the datasheet, fails the parser run with nothing written.
 */

import { attr, listOf, resolve } from './common';
import type { SourceIndex, XmlNode } from './common';
import { conditionState } from './hidden';
import type { Forces, PathStep } from './hidden';

/* ------------------------------------------------------------------ */
/* Normaliser                                                          */
/* ------------------------------------------------------------------ */

/**
 * Turns BSData's bracketed `[Aura]` / `[Psychic]` tags into print's parentheses `(Aura)` /
 * `(Psychic)`, trims surrounding whitespace, and removes trailing colons. Leaves tags such as
 * `[Legends]` and `[Makari]` alone.
 */
export const normaliseRuleName = (name: string): string =>
  name
    .replace(/\[((?:Aura|Psychic)(?:, (?:Aura|Psychic))*)\]/g, '($1)')
    .trim()
    .replace(/:\s*$/, '')
    .trim();

/**
 * Strips raw BSData emphasis markup (`^^**`, `**^^`, `^^`, `**`, stray `^**`, stray `^`) from
 * ability descriptions while preserving `<FACTION>` placeholders and single `*` markers.
 */
export const stripAbilityMarkup = (text: string): string =>
  text.replace(/\^\^\*\*|\*\*\^\^|\^\^|\*\*|\^/g, '').trim();

/* ------------------------------------------------------------------ */
/* Rule-link value modifiers and overrides                             */
/* ------------------------------------------------------------------ */

export interface RuleValueOverride {
  /** BSData `infoLink` id. */
  linkId: string;
  /** Value appended to the base name (marks the candidate as valued). */
  value?: string;
  /** Full display name replacing the base name and any modifiers on the link. */
  displayName?: string;
  /** Why BSData's link differs from print. */
  reason: string;
}

/**
 * Link-id overrides where BSData's `field="name"` modifier has the wrong value, an unusual join,
 * a roster condition that evaluates false with an empty roster, or omits a printed "(X only)" tag.
 */
export const RULE_VALUE_OVERRIDES: readonly RuleValueOverride[] = [
  { linkId: 'f450-4f3d-a9-6b89', value: 'D6', reason: 'Phoenix: BSData says D3, print says D6' },
  { linkId: 'd988-97be-26cf-a0a3', value: 'D6', reason: "Aetaos'rau'keres: BSData says D6+2, print says D6" },
  { linkId: '1d4b-e780-ccea-323f', value: 'D6+2', reason: 'Chaos Thunderhawk: BSData says D6, print says D6+2' },
  { linkId: '7e80-1260-2629-fa6a', value: '1', reason: 'Grey Knights Dreadnought [Legends]: BSData says D3, print says 1' },
  { linkId: '807e-1e1a-9f6e-2fd9', value: '6+', reason: 'Hearthkyn Warriors: BSData joins with ", "' },
  { linkId: '4373-92ca-2883-2efe', value: '6"', reason: 'Sergeant Telion: BSData uses set "6\\"" instead of append' },
  { linkId: '2896-d4b4-a766-d0a9', value: '6+', reason: 'Lemartes: condition "atLeast 1 any in roster" is true for any army' },
  { linkId: '3f19-ad75-4250-55f6', value: '20', reason: 'Fortress of Redemption [Legends]: BSData says 15, print says 20' },
  {
    linkId: '058e-5e13-c803-3861',
    displayName: 'Shadow In The Warp (Ravener Prime only)',
    reason: 'Hyperadapted Raveners: print limits the rule to the Ravener Prime',
  },
  {
    linkId: '50a5-04e1-2872-4485',
    displayName: 'Cabal of Sorcerers (Aspiring Sorcerer only)',
    reason: 'Rubric Marines (Thousand Sons): print limits the rule to the Aspiring Sorcerer',
  },
  {
    linkId: '0dd3-9364-23ec-5fff',
    displayName: 'Cabal of Sorcerers (Scarab Occult Sorcerer only)',
    reason: 'Scarab Occult Terminators: print limits the rule to the Scarab Occult Sorcerer',
  },
];

export interface NameModifierResult {
  displayName: string;
  /** True when a value suffix was applied (from a modifier or override). */
  valued: boolean;
  /** Conditions that could not be evaluated (their modifier was not applied). */
  unknownConditions: XmlNode[];
  /** Unsupported modifier types encountered (not applied). */
  unsupportedTypes: string[];
}

interface RawNameModifier {
  modifier: XmlNode;
  groups: XmlNode[];
}

const nameModifiersOf = (node: XmlNode, groups: XmlNode[] = []): RawNameModifier[] =>
  listOf(node, 'modifierGroups', 'modifierGroup').reduce<RawNameModifier[]>(
    (out, group) => out.concat(nameModifiersOf(group, groups.concat([group]))),
    listOf(node, 'modifiers', 'modifier')
      .filter((m) => attr(m, 'field') === 'name')
      .map((modifier) => ({ modifier, groups }))
  );

const evalHolder = (
  holder: XmlNode,
  mode: 'and' | 'or',
  scene: { catalogueId?: string; path: PathStep[]; forces: Forces },
  unknown: XmlNode[]
): boolean | undefined => {
  if (holder.repeats !== undefined || holder.localConditionGroups !== undefined) {
    unknown.push(holder);
    return undefined;
  }
  const states: (boolean | undefined)[] = listOf(holder, 'conditions', 'condition').map((c) => {
    const s = conditionState(c, scene);
    if (s === undefined) unknown.push(c);
    return s;
  });
  listOf(holder, 'conditionGroups', 'conditionGroup').forEach((g) => {
    states.push(evalHolder(g, attr(g, 'type') === 'or' ? 'or' : 'and', scene, unknown));
  });
  if (states.length === 0) return true;
  const decisive = mode === 'or';
  if (states.includes(decisive)) return decisive;
  return states.includes(undefined) ? undefined : !decisive;
};

const modifierApplies = (
  entry: RawNameModifier,
  scene: { catalogueId?: string; path: PathStep[]; forces: Forces },
  unknown: XmlNode[]
): boolean => {
  const holders = entry.groups.concat([entry.modifier]);
  const results = holders.map((h) => evalHolder(h, 'and', scene, unknown));
  if (results.includes(false)) return false;
  return !results.includes(undefined);
};

/**
 * Computes a rule link's display name from its `field="name"` modifiers (`append` with normalised
 * whitespace join, `set`) and `RULE_VALUE_OVERRIDES`. Unknown conditional modifiers are skipped
 * and returned for diagnostics.
 */
export const applyRuleNameModifiers = (
  baseName: string,
  link: XmlNode | undefined,
  scene: { catalogueId?: string; path: PathStep[]; forces: Forces },
  overrides: readonly RuleValueOverride[] = RULE_VALUE_OVERRIDES,
  usedOverrides?: Set<string>
): NameModifierResult => {
  const unknownConditions: XmlNode[] = [];
  const unsupportedTypes: string[] = [];
  if (link === undefined) return { displayName: baseName, valued: false, unknownConditions, unsupportedTypes };

  const linkId = attr(link, 'id');
  const override = linkId === undefined ? undefined : overrides.find((o) => o.linkId === linkId);
  if (override !== undefined) {
    usedOverrides?.add(override.linkId);
    if (override.displayName !== undefined) {
      return { displayName: override.displayName, valued: false, unknownConditions, unsupportedTypes };
    }
    if (override.value !== undefined) {
      return { displayName: baseName + ' ' + override.value, valued: true, unknownConditions, unsupportedTypes };
    }
  }

  const mods = nameModifiersOf(link);
  let displayName = baseName;
  let valued = false;
  for (const entry of mods) {
    const type = attr(entry.modifier, 'type') ?? '';
    if (type !== 'append' && type !== 'set') {
      unsupportedTypes.push(type);
      continue;
    }
    const localUnknown: XmlNode[] = [];
    if (!modifierApplies(entry, scene, localUnknown)) {
      unknownConditions.push(...localUnknown);
      continue;
    }
    const rawVal = (attr(entry.modifier, 'value') ?? '').trim();
    if (rawVal === '') continue;
    if (type === 'set') {
      displayName = rawVal;
      valued = false;
    } else {
      const rawJoin = attr(entry.modifier, 'join');
      const join = rawJoin === undefined ? ' ' : rawJoin.replace(/\u00a0/g, ' ');
      displayName = displayName + join + rawVal;
      valued = true;
    }
  }
  return { displayName, valued, unknownConditions, unsupportedTypes };
};

export const unusedRuleValueOverrides = (
  used: ReadonlySet<string>,
  table: readonly RuleValueOverride[] = RULE_VALUE_OVERRIDES
): string[] => table.filter((o) => !used.has(o.linkId)).map((o) => o.linkId);

/* ------------------------------------------------------------------ */
/* Rules BSData lacks on a datasheet (rule or profile exists in BSData)*/
/* ------------------------------------------------------------------ */

export interface AddedRuleRow {
  datasheetId: string;
  /** Optional catalogue file when a shared library datasheet only gets this rule in one faction. */
  catalogueFile?: string;
  /** BSData rule id (shared rule). Provide either `ruleId` or `profileId`. */
  ruleId?: string;
  /** BSData `Abilities` profile id when no shared rule exists. */
  profileId?: string;
  /** Value suffix appended with a space (marks the candidate as valued). */
  value?: string;
  /** Extra non-value suffix appended directly to the name (e.g. " (Aspiring Sorcerer only)"). */
  suffix?: string;
  reason: string;
}

export const addedRuleKey = (row: AddedRuleRow): string =>
  row.datasheetId +
  '|' +
  (row.catalogueFile ?? '') +
  '|' +
  (row.ruleId ?? row.profileId ?? '') +
  '|' +
  (row.value ?? '') +
  '|' +
  (row.suffix ?? '');

const assignedAgents = (datasheetId: string, unit: string): AddedRuleRow => ({
  datasheetId,
  ruleId: '58c1-ec7a-74f5-26b9',
  reason: unit + ': print lists Assigned Agents',
});

export const ADDED_RULES: readonly AddedRuleRow[] = [
  // Faction rules
  { datasheetId: '06df-2fb2-8dfa-2fce', ruleId: 'e348-7090-3aff-ee2c', reason: "Pallas Grav-attack: Martial Ka'tah" },
  { datasheetId: 'a896-3e21-1319-c86', ruleId: '7a21-a958-e47d-5c0d', reason: 'X-101 [Legends]: Doctrina Imperatives' },
  { datasheetId: 'dac1-6a7f-a06a-82cf', ruleId: '10d8-3547-47ae-baab', reason: 'Troupe: Disparate Paths' },
  assignedAgents('fac5-a242-951a-e1b2', 'Daemonhost [Legends]'),
  assignedAgents('0b74-440c-ee1d-ca50', 'Deathwatch Terminator Squad'),
  assignedAgents('edce-f61c-8029-897f', 'Fortis Kill Team'),
  assignedAgents('24d5-9987-4d2-b42b', 'Imperial Navy Breachers'),
  assignedAgents('c538-aaf0-5788-5c07', 'Indomitor Kill Team [Legends]'),
  assignedAgents('4469-7239-717e-9abd', 'Inquisitorial Agents'),
  assignedAgents('bd54-3e9f-3f7d-ad5a', 'Jokaero Weaponsmith [Legends]'),
  assignedAgents('88af-6e47-7162-b1be', 'Kill Team Cassius [Legends] (Agents)'),
  assignedAgents('7554-37de-cd68-68a7', 'Ministorum Priest'),
  assignedAgents('4681-2af4-acf9-2bce', 'Proteus Kill Team [Legends]'),
  assignedAgents('9360-d8b2-cd92-9e7f', 'Rogue Trader Entourage'),
  assignedAgents('a5c9-2cb7-d874-8169', 'Sisters of Battle Immolator'),
  assignedAgents('73fc-a193-7da1-d9c4', 'Sisters of Battle Squad'),
  assignedAgents('f527-0a42-15b4-1924', 'Spectrus Kill Team [Legends]'),
  assignedAgents('50a9-30aa-e03a-847d', 'Veteran Bike Squad [Legends]'),
  assignedAgents('4042-67ce-8d45-ed33', 'Kill Team Cassius [Legends] (Deathwatch)'),
  { datasheetId: 'c538-aaf0-5788-5c07', ruleId: 'adc1-e09a-fcd4-8d77', reason: 'Indomitor Kill Team [Legends]: Kill Team' },
  { datasheetId: '88af-6e47-7162-b1be', ruleId: 'adc1-e09a-fcd4-8d77', reason: 'Kill Team Cassius [Legends] (Agents): Kill Team' },
  { datasheetId: '4042-67ce-8d45-ed33', ruleId: 'adc1-e09a-fcd4-8d77', reason: 'Kill Team Cassius [Legends] (Deathwatch): Kill Team' },
  // Core rules with values
  { datasheetId: 'fac5-a242-951a-e1b2', ruleId: 'b68a-5ded-65ac-98c', value: '1', reason: 'Daemonhost [Legends]: Deadly Demise 1' },
  { datasheetId: '28d1-70b2-70be-c998', ruleId: 'b68a-5ded-65ac-98c', value: 'D3', reason: 'Stygies Destroyer Tank Hunter [Legends]: Deadly Demise D3' },
  // Oath of Moment
  { datasheetId: '4743-6dc9-fda7-0a8c', ruleId: '3b76-4053-ece9-6e7d', reason: 'Death Company Captain: Oath of Moment' },
  { datasheetId: '2574-a949-ae3f-58c2', ruleId: '3b76-4053-ece9-6e7d', reason: 'Death Company Captain with Jump Pack: Oath of Moment' },
  { datasheetId: '3b6e-cc3e-c2a4-0cbd', ruleId: '3b76-4053-ece9-6e7d', reason: 'Death Company Dreadnought: Oath of Moment' },
  { datasheetId: 'b793-b77e-9e49-d397', ruleId: '3b76-4053-ece9-6e7d', reason: 'Wardens of Ultramar: Oath of Moment' },
  // Deep Strike
  { datasheetId: 'fa13-ba8a-8711-87b6', ruleId: '7cb5-dd6b-dd87-ad3b', reason: 'Sanguinary Priest with Jump Pack [Legends]: Deep Strike' },
  { datasheetId: '45af-a02e-e8e2-49f', ruleId: '7cb5-dd6b-dd87-ad3b', reason: 'Librarian with Jump Pack [Legends]: Deep Strike' },
  { datasheetId: 'a341-f355-7305-58bb', ruleId: '7cb5-dd6b-dd87-ad3b', reason: 'Wolf Guard Pack Leader in Terminator Armour [Legends]: Deep Strike' },
  { datasheetId: 'a60f-7d3a-d2f8-60cd', ruleId: '7cb5-dd6b-dd87-ad3b', reason: 'Wolf Guard Pack Leader with Jump Pack [Legends]: Deep Strike' },
  // Feel No Pain
  { datasheetId: '8577-8a5d-75f6-a630', ruleId: '9bf4-280f-bbe2-6fbb', value: '6+', reason: 'Tycho the Lost [Legends]: Feel No Pain 6+' },
  { datasheetId: 'b180-3cac-9124-b818', ruleId: '9bf4-280f-bbe2-6fbb', value: '5+', reason: 'Chaplain Cassius [Legends]: Feel No Pain 5+' },
  // Infiltrators, Blessings of Khorne, Thrill Seekers, Nurgle's Gift, Hover
  { datasheetId: '464a-b548-355f-2058', ruleId: 'c05d-f4c3-f091-4938', reason: 'Skull Altar: Infiltrators' },
  { datasheetId: '3832-4208-11e9-ca22', ruleId: 'e68b-b42f-6f7c-4670', reason: 'Khorne Berzerkers (CSM): Blessings of Khorne' },
  { datasheetId: '3006-ffe-2b0c-6b1b', catalogueFile: 'Chaos - World Eaters.cat', ruleId: 'e68b-b42f-6f7c-4670', reason: 'Land Raider Achilles [Legends] (WE): Blessings of Khorne' },
  { datasheetId: '34c8-1025-33f7-baaf', catalogueFile: 'Chaos - World Eaters.cat', ruleId: 'e68b-b42f-6f7c-4670', reason: 'Land Raider Proteus [Legends] (WE): Blessings of Khorne' },
  { datasheetId: '14d4-8062-f090-6719', catalogueFile: 'Chaos - World Eaters.cat', ruleId: 'e68b-b42f-6f7c-4670', reason: 'Leviathan Dreadnought [Legends] (WE): Blessings of Khorne' },
  { datasheetId: '371f-09ee-951e-88b3', ruleId: '1674-23e6-eacf-9624', reason: 'Noise Marines (CSM): Thrill Seekers' },
  { datasheetId: '9030-f62d-417-fc92', ruleId: 'ea42-7d15-fd81-73d6', reason: "Plague Marines (CSM): Nurgle's Gift (Aura)" },
  { datasheetId: 'd38d-c3a2-f753-efea', catalogueFile: 'Chaos - Death Guard.cat', ruleId: 'ea42-7d15-fd81-73d6', reason: "Deredeo Dreadnought [Legends] (DG): Nurgle's Gift (Aura)" },
  { datasheetId: '3d36-e9d7-54c5-deb7', catalogueFile: 'Chaos - Death Guard.cat', ruleId: 'ea42-7d15-fd81-73d6', reason: "Terrax-pattern Termite [Legends] (DG): Nurgle's Gift (Aura)" },
  { datasheetId: 'a80f-8343-85f3-716a', ruleId: 'eec5-5f54-9c03-c305', reason: 'Sokar-pattern Stormbird [Legends]: Hover' },
  // Cabal of Sorcerers & Dark Pacts
  { datasheetId: 'dc89-ef5-e91d-b155', ruleId: 'b280-6105-5358-ba2e', value: '1', reason: 'Chaos Lord on Disc of Tzeentch [Legends]: Cabal of Sorcerers 1' },
  {
    datasheetId: 'f2e7-80c9-853d-2c6c',
    ruleId: 'b280-6105-5358-ba2e',
    suffix: ' (Aspiring Sorcerer only)',
    reason: 'Rubric Marines (CSM): Cabal of Sorcerers (Aspiring Sorcerer only)',
  },
  { datasheetId: 'ef19-b2dd-72ae-4f96', ruleId: 'fd69-68cc-5d63-c84d', reason: 'Sorcerer on Disc of Tzeentch [Legends] (TS): Dark Pacts' },
  // Synapse & Shadow in the Warp
  { datasheetId: 'afd0-a0ca-68c3-d912', ruleId: '86aa-437f-260b-5cad', reason: 'Barbed Hierodule [Legends]: Synapse' },
  { datasheetId: '78ca-3743-c254-4404', ruleId: '86aa-437f-260b-5cad', reason: 'Dimachaeron [Legends]: Synapse' },
  { datasheetId: 'c17f-f55f-a3cb-530b', ruleId: '86aa-437f-260b-5cad', reason: 'Malanthrope [Legends]: Synapse' },
  { datasheetId: '218c-639e-22e0-59ce', ruleId: '86aa-437f-260b-5cad', reason: 'Scythed Hierodule [Legends]: Synapse' },
  { datasheetId: 'f46f-9d2b-1f97-aaf6', ruleId: '86aa-437f-260b-5cad', reason: 'Sky-slasher Swarms [Legends]: Synapse' },
  { datasheetId: 'c17f-f55f-a3cb-530b', ruleId: '395b-a159-b293-27aa', reason: 'Malanthrope [Legends]: Shadow in the Warp' },
  // Profile-only rule (Primed and Ready differs in wording from Reductus Saboteur, so it uses stat-corrections.json)
  { datasheetId: '8a25-2a0c-87d2-3ea6', profileId: '885d-bd4e-142b-a062', reason: 'Death Korps Grenadier Squad [Legends]: Vox-caster' },
];

export const resolveAddedRules = (
  index: SourceIndex,
  datasheetId: string | undefined,
  table: readonly AddedRuleRow[] = ADDED_RULES,
  catalogueFile?: string
): { row: AddedRuleRow; name: string; displayName: string; valued: boolean; description: string; node?: XmlNode }[] => {
  if (datasheetId === undefined) return [];
  return table
    .filter(
      (row) =>
        row.datasheetId === datasheetId &&
        (row.catalogueFile === undefined || row.catalogueFile === catalogueFile)
    )
    .map((row) => {
      const targetId = row.ruleId ?? row.profileId;
      const node = resolve(index, targetId);
      if (node === undefined) return { row, name: '', displayName: '', valued: false, description: '' };
      const name = attr(node, 'name') ?? '';
      let description = '';
      if (row.ruleId !== undefined) {
        description = typeof node.description === 'string' ? node.description.trim() : '';
      } else {
        const descNode = listOf(node, 'characteristics', 'characteristic').find((c) => attr(c, 'name') === 'Description');
        description = typeof descNode?.['#text'] === 'string' ? descNode['#text'].trim() : '';
      }
      const valued = row.value !== undefined;
      const displayName = name + (row.value !== undefined ? ' ' + row.value : '') + (row.suffix ?? '');
      return { row, name, displayName, valued, description, node };
    });
};

export const unusedAddedRules = (
  used: ReadonlySet<string>,
  table: readonly AddedRuleRow[] = ADDED_RULES
): string[] => table.filter((row) => !used.has(addedRuleKey(row))).map((row) => addedRuleKey(row) + ' (' + row.reason + ')');

/* ------------------------------------------------------------------ */
/* Rules print doesn't give                                            */
/* ------------------------------------------------------------------ */

export interface RemovedRuleRow {
  datasheetId: string;
  /** Base ability name (as BSData names it before value/normalising). */
  name: string;
  reason: string;
}

export const removedRuleKey = (row: RemovedRuleRow): string => row.datasheetId + '|' + row.name;

/** Rules print never lists on a datasheet. */
export const GENERAL_EXCLUDED_RULES: ReadonlySet<string> = new Set(['Unit Composition']);

export const REMOVED_RULES: readonly RemovedRuleRow[] = [
  { datasheetId: '8a25-2a0c-87d2-3ea6', name: 'Grenadiers', reason: 'Death Korps Grenadier Squad [Legends]: replaced by Primed and Ready' },
  { datasheetId: 'eade-6ec7-7236-bfdb', name: 'Assigned Agents', reason: 'Sanctifiers: print does not list Assigned Agents' },
  { datasheetId: '551b-900c-3681-8f11', name: 'Battle Focus', reason: 'Hemlock Wraithfighter: print does not list Battle Focus' },
  { datasheetId: '2f21-23a3-48e0-5788', name: 'Battle Focus', reason: 'Webway Gate [Legends]: print does not list Battle Focus' },
  { datasheetId: '673b-111b-6dcb-352', name: 'Leader', reason: 'Tormentbringer: print does not list Leader' },
  { datasheetId: '4042-67ce-8d45-ed33', name: 'Mission Tactics', reason: 'Kill Team Cassius [Legends] (Deathwatch): print does not list Mission Tactics' },
  { datasheetId: '4042-67ce-8d45-ed33', name: 'Oath of Moment', reason: 'Kill Team Cassius [Legends] (Deathwatch): print does not list Oath of Moment' },
  { datasheetId: '74c4-82d0-4c98-2fa8', name: 'Oath of Moment', reason: 'Astartes Servitors [Legends]: print does not list Oath of Moment' },
  { datasheetId: '74c4-82d0-4c98-2fa8', name: 'Templar Vows', reason: 'Astartes Servitors [Legends]: print does not list Templar Vows' },
  { datasheetId: '6a7a-9078-8af1-c02e', name: 'Templar Vows', reason: 'Tarantula Air Defense Battery [Legends]: print does not list Templar Vows' },
  { datasheetId: '2598-d700-9952-e439', name: 'Infiltrators', reason: 'Pathfinder Team: print does not list Infiltrators' },
  { datasheetId: 'd213-efd8-a2b4-42d2', name: 'Shadow in the Warp', reason: 'Parasite of Mortrex: print does not list Shadow in the Warp' },
  { datasheetId: 'de16-2476-9749-b603', name: 'Crisis Bodyguard', reason: 'Crisis Battlesuits [Legends]: print does not list Crisis Bodyguard' },
  { datasheetId: 'dd17-8cb8-ed8c-f6c8', name: 'Lone Operative', reason: 'Chaos Spawn (Thousand Sons): print does not list Lone Operative' },
  { datasheetId: '3832-ad97-2b3b-8775', name: 'Invulnerable Save (4+)', reason: 'Wazbom Blastajet: Blastajet Force Field already states the 6+ save' },
];

export const unusedRemovedRules = (
  used: ReadonlySet<string>,
  table: readonly RemovedRuleRow[] = REMOVED_RULES
): string[] => table.filter((row) => !used.has(removedRuleKey(row))).map((row) => removedRuleKey(row) + ' (' + row.reason + ')');
