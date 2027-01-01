/**
 * Hand fixes to a datasheet's gear where BSData differs from print and no parser rule can tell
 * (task 21.24). Keyed by the datasheet's BSData id; each entry says why. The parse fails when an
 * entry is never used: `unusedGearFixes` lists each datasheet id, patch, carried model id, locked id,
 * rename and notOffered id that the run did not reach (each use marks its entry as
 * it applies it). Not checked: the item names in `carried`, which are added as gear exactly as
 * written, so a misspelt name is not reported; and a rename's new name.
 *
 * `patches` change the datasheet's own BSData nodes before anything reads them; a shared node is
 * changed for that datasheet only. The other fields are read by `buildWargear` and `buildUnit`.
 */
import type {
  LimitCount,
  LimitModifier,
  LimitWhen,
  ModelGroup,
  SharedLimit,
  Unit,
  WargearChoiceGroup,
  WargearOption,
} from '../../src/types/army';
import { attr, isNode, listOf, resolve } from './common';
import type { IndexedNode, SourceIndex, XmlNode } from './common';

export type NodePatch = { id: string } & (
  | /** The node's `selections` minimum and maximum in its parent. */ {
      op: 'bounds';
      min?: number;
      max?: number;
    }
  | /** The model or choice a group starts with. */ { op: 'default'; entryId: string }
  | /** The node allows none while the named entry is taken (`scope`: the datasheet's id). */ {
      op: 'closedWhile';
      childId: string;
      scope: string;
    }
  | /** The node's modifiers are wrong as a whole. */ { op: 'dropModifiers' }
  | /** Links and entries of the node print does not give: neither gear nor weapon. */ {
      op: 'drop';
      childIds: string[];
    }
  | /** Links, entries and groups BSData leaves out of the node. */ {
      op: 'append';
      links?: XmlNode[];
      entries?: XmlNode[];
      groups?: XmlNode[];
    }
);

/** A `notOffered` entry: either an option id on every model group, or scoped to one model group. */
export type NotOfferedOption = string | { modelGroupId: string; optionId: string };

/** A fixed upper bound on an option's `max` (optionally scoped to one model group). */
export interface OptionMaxFix {
  modelGroupId?: string;
  optionId: string;
  max: number;
}

/** A hand-added `SharedLimit`, or one replacing a parsed limit with the same `id`. */
export type HandSharedLimit = SharedLimit & { replaces?: true };

export interface GearFix {
  datasheetId: string;
  /** For messages only. */
  unit: string;
  why: string;
  /** Items a model carries that BSData gives it nowhere: model entry id and item names. */
  carried?: { modelId: string; items: string[] }[];
  /** Optional items (link or entry id) every such model has: their group takes a minimum of 1. */
  locked?: string[];
  patches?: NodePatch[];
  /** Built options renamed, keeping their ids: a default bundle that holds one item more. */
  renames?: { modelGroupId: string; optionId: string; name: string }[];
  /** Model group display names renamed without changing their ids (saved armies key on id). */
  groupRenames?: { modelGroupId: string; name: string }[];
  /** Carried items renamed in `wargearNames` by id without changing the id (optional `modelGroupId`). */
  itemRenames?: { modelGroupId?: string; id: string; name: string }[];
  /**
   * What print does not give the datasheet. An option (by built id, on every model group that has it,
   * or scoped to one `modelGroupId`) keeps its id with `max: 0`: not offered, while a pick saved
   * earlier stays and is warned about. Deleting it would drop that pick on load. `weapons` are the
   * profiles only such an option brought.
   */
  notOffered?: { options: NotOfferedOption[]; weapons?: string[] };
  /** Lower per-option maxima that BSData does not state on the option node itself. */
  optionMax?: OptionMaxFix[];
  /** Shared limits BSData lacks or gets wrong; `replaces: true` swaps a parsed limit by `id`. */
  sharedLimits?: HandSharedLimit[];
}

const link = (id: string, name: string, targetId: string, extra: XmlNode = {}): XmlNode => ({
  '@_id': id,
  '@_name': name,
  '@_type': 'selectionEntry',
  '@_targetId': targetId,
  ...extra,
});

const bound = (id: string, type: 'min' | 'max', value: number): XmlNode => ({
  '@_id': id,
  '@_type': type,
  '@_value': String(value),
  '@_field': 'selections',
  '@_scope': 'parent',
});

/** A BSData list wrapper (`{ constraints: { constraint: [...] } }`). */
const list = (wrapper: string, item: string, nodes: XmlNode[]): XmlNode => ({ [wrapper]: { [item]: nodes } });

/**
 * The Deathwatch Sergeant as print starts him: BSData has only the loadouts that change something.
 * The weapons, category and statline are the ones its other Sergeant entries use.
 */
const plainSergeant: XmlNode = {
  '@_id': 'fix-deathwatch-sergeant',
  '@_type': 'model',
  '@_name': 'Sgt w/ boltgun and power weapon',
  ...list('entryLinks', 'entryLink', [
    link('fix-deathwatch-sergeant-gun', 'Boltgun', '4d-5d79-b348-19ee', list('constraints', 'constraint', [bound('fix-deathwatch-sergeant-gun-min', 'min', 1)])),
    link('fix-deathwatch-sergeant-blade', 'Power weapon', 'eca6-624b-8c87-5d69', list('constraints', 'constraint', [bound('fix-deathwatch-sergeant-blade-min', 'min', 1)])),
  ]),
  ...list('constraints', 'constraint', [bound('fix-deathwatch-sergeant-max', 'max', 1)]),
  ...list('categoryLinks', 'categoryLink', [{ '@_id': 'fix-deathwatch-sergeant-category', '@_targetId': 'ecbb-2557-ffeb-7a49' }]),
  ...list('infoLinks', 'infoLink', [
    {
      '@_id': 'fix-deathwatch-sergeant-profile',
      '@_name': 'Deathwatch Veterans',
      '@_type': 'profile',
      '@_targetId': '8cfe-ed9f-bf3e-4335',
      ...list('modifiers', 'modifier', [{ '@_type': 'set', '@_field': 'name', '@_value': 'Watch Sergeant' }]),
    },
  ]),
};

/**
 * The Command Squad veteran who has traded his bolt pistol and boltgun for twin lightning claws:
 * a loadout of his own, so one veteran's claws leave the other's weapons alone (task 21.24).
 * BSData has one link on the veteran that closes both weapon groups for the pair. The statline is
 * the veterans' own.
 */
const clawsVeteran: XmlNode = {
  '@_id': 'fix-command-squad-claws-veteran',
  '@_type': 'model',
  '@_name': 'Company Veterans w/ twin lightning claws',
  ...list('entryLinks', 'entryLink', [
    link('fix-command-squad-claws', 'Twin lightning claws', '8bd8-a0de-a0b9-a72e', list('constraints', 'constraint', [bound('fix-command-squad-claws-min', 'min', 1)])),
  ]),
  ...list('constraints', 'constraint', [bound('fix-command-squad-claws-veteran-max', 'max', 2)]),
  ...list('infoLinks', 'infoLink', [
    { '@_id': 'fix-command-squad-claws-profile', '@_name': 'Command Squad', '@_type': 'profile', '@_targetId': '829e-39a5-30b7-e772' },
  ]),
};

/**
 * The Custodian Guard vexilla bearer without a praesidium shield (W3, OC3): print allows the
 * vexilla with Misericordia alone or with the shield (+1 W). BSData has only the shielded entry.
 */
const shieldlessVexilla: XmlNode = {
  '@_id': 'fix-custodian-guard-vexilla-misericordia',
  '@_type': 'model',
  '@_name': 'Custodian Guard (Vexilla & Misericordia)',
  ...list('constraints', 'constraint', [bound('fix-custodian-guard-vexilla-misericordia-max', 'max', 1)]),
  ...list('profiles', 'profile', [
    {
      '@_id': 'fix-custodian-guard-vexilla-misericordia-profile',
      '@_name': 'Custodian Guard (Vexilla)',
      '@_hidden': 'false',
      '@_typeId': 'c547-1836-d8a-ff4f',
      '@_typeName': 'Unit',
      ...list('characteristics', 'characteristic', [
        { '#text': '6"', '@_name': 'M', '@_typeId': 'e703-ecb6-5ce7-aec1' },
        { '#text': '6', '@_name': 'T', '@_typeId': 'd29d-cf75-fc2d-34a4' },
        { '#text': '2+', '@_name': 'SV', '@_typeId': '450-a17e-9d5e-29da' },
        { '#text': '3', '@_name': 'W', '@_typeId': '750a-a2ec-90d3-21fe' },
        { '#text': '6+', '@_name': 'LD', '@_typeId': '58d2-b879-49c7-43bc' },
        { '#text': '3', '@_name': 'OC', '@_typeId': 'bef7-942a-1a23-59f8' },
      ]),
    },
  ]),
  ...list('entryLinks', 'entryLink', [
    link(
      'fix-custodian-guard-vexilla-misericordia-weapon',
      'Misericordia',
      'd7ff-997-fc78-bac',
      list('constraints', 'constraint', [
        bound('fix-custodian-guard-vexilla-misericordia-weapon-min', 'min', 1),
        bound('fix-custodian-guard-vexilla-misericordia-weapon-max', 'max', 1),
      ])
    ),
  ]),
};

/** A T'au datasheet print gives fewer drones than BSData. `losesPod`: the Missile Drone's weapon goes too. */
const fewerDrones = (
  datasheetId: string,
  unit: string,
  drones: readonly ('guardian' | 'missile' | 'shield')[],
  losesPod = false,
  extra: Pick<GearFix, 'optionMax' | 'sharedLimits'> = {}
): GearFix => ({
  datasheetId,
  unit,
  why: "print's option list does not have these drones",
  notOffered: {
    options: drones.map((drone) => 'drones-0-2-' + drone + '-drone'),
    ...(losesPod ? { weapons: ['missile-pod'] } : {}),
  },
  ...extra,
});

const addAt = (value: number, models: number): LimitModifier => ({
  field: 'max',
  op: 'add',
  value,
  when: { count: { kind: 'models' }, op: 'atLeast', value: models },
});

const setMaxBelow = (value: number, models: number): LimitModifier => ({
  field: 'max',
  op: 'set',
  value,
  when: { count: { kind: 'models' }, op: 'lessThan', value: models },
});

const twoDifferentWeapons = (
  modelGroupId: string,
  firstPrefix: string,
  secondPrefix: string,
  owner?: string
): HandSharedLimit[] =>
  (
    [
      ['astartes-chainsword', 'Astartes chainsword'],
      ['power-fist', 'Power fist'],
      ['power-weapon', 'Power weapon'],
      ['thunder-hammer', 'Thunder hammer'],
    ] as const
  ).map(([item, label]) => ({
    id: item,
    name: owner === undefined ? label : owner + ', ' + label,
    count: [
      {
        kind: 'option',
        refs: [
          { modelGroupId, optionId: firstPrefix + item },
          { modelGroupId, optionId: secondPrefix + item },
        ],
      },
    ],
    max: 1,
  }));

const crisisDroneMax: OptionMaxFix[] = (['gun', 'marker', 'shield'] as const).map((drone) => ({
  optionId: 'drones-0-2-' + drone + '-drone',
  max: 1,
}));

const broadsideLimit = (modelGroupId: string, label: string, perModel: boolean): HandSharedLimit => ({
  id: modelGroupId + '-support-and-secondary',
  name: label,
  count: [
    {
      kind: 'option',
      refs: [
        { modelGroupId, optionId: 'support-systems-0-2-weapon-support-system' },
        { modelGroupId, optionId: 'support-systems-0-2-seeker-missile' },
        { modelGroupId, optionId: 'secondary-weapons-twin-plasma-rifle' },
        { modelGroupId, optionId: 'secondary-weapons-twin-smart-missile-system' },
      ],
    },
  ],
  max: perModel ? 0 : 2,
  ...(perModel
    ? { limitModifiers: [{ field: 'max', op: 'add', value: 2, perCount: { kind: 'models', modelGroupIds: [modelGroupId] } }] }
    : {}),
});

const CORSAIR_SPECIALS = [
  'aeldari-missile-launcher',
  'blaster',
  'dark-lance',
  'flamer',
  'fusion-gun',
  'shredder',
  'shuriken-cannon',
  'splinter-cannon',
] as const;

const corsairSpecialLimit = (
  id: string,
  felarchGroup: string,
  modelPrefix: string
): HandSharedLimit => ({
  replaces: true,
  id,
  name: 'Special or heavy weapon',
  count: [
    {
      kind: 'option',
      refs: CORSAIR_SPECIALS.map((w) => ({ modelGroupId: felarchGroup, optionId: 'main-weapon-' + w })),
    },
    {
      kind: 'models',
      modelGroupIds: CORSAIR_SPECIALS.map((w) => modelPrefix + w),
    },
  ],
  max: 1,
  limitModifiers: [addAt(1, 10)],
});

/** Every group of the Death Korps Grenadiers: the base loadout and one per special weapon. */
const KORPS_GRENADIERS = [
  'grenadier',
  'grenadier-w-grenade-launcher',
  'grenadier-w-heavy-stubber',
  'grenadier-w-meltagun',
  'grenadier-w-plasma-gun',
  'grenadier-w-sniper-rifle',
  'grenadier-w-flamer',
];

const korpsWithTeam: LimitWhen = {
  count: { kind: 'models', modelGroupIds: ['heavy-weapons-team'] },
  op: 'atLeast',
  value: 1,
};

const berzerkerSteps: LimitModifier[] = [setMaxBelow(3, 20), setMaxBelow(2, 15)];

export const GEAR_FIXES: readonly GearFix[] = [
  fewerDrones('de16-2476-9749-b603', 'Crisis Battlesuits [Legends]', ['guardian', 'missile']),
  fewerDrones('9373-d0b3-94c9-e47', 'Crisis Fireknife Battlesuits', ['guardian', 'missile'], false, {
    optionMax: crisisDroneMax,
  }),
  fewerDrones('fb32-c683-b38f-d339', 'Crisis Starscythe Battlesuits', ['guardian', 'missile'], true, {
    optionMax: crisisDroneMax,
  }),
  fewerDrones('e88f-bc7a-c3f5-8e47', 'Crisis Sunforge Battlesuits', ['guardian', 'missile'], true, {
    optionMax: crisisDroneMax,
  }),
  fewerDrones('afc0-2b21-8ddc-3b2a', 'Breacher Team', ['missile'], true),
  fewerDrones('a594-317-b90a-a226', 'Broadside Battlesuits', ['guardian'], false, {
    sharedLimits: [
      broadsideLimit('broadside-shasvre', "Broadside Shas'vre support & secondary", false),
      broadsideLimit('broadside-shasui', "Broadside Shas'ui support & secondary", true),
    ],
  }),
  fewerDrones('8f32-9697-ed41-6e3', 'Cadre Fireblade', ['guardian', 'missile'], true),
  fewerDrones('3a73-7255-c639-e89e', 'Commander in Coldstar Battlesuit', ['guardian', 'missile']),
  fewerDrones('6de0-279f-b471-65ca', 'Commander in Crisis Battlesuit [Legends]', ['guardian', 'missile']),
  fewerDrones('99fa-35-ba6e-5354', 'Commander in Enforcer Battlesuit', ['guardian', 'missile']),
  fewerDrones('5e66-6f0-a181-cc4d', 'Ethereal', ['guardian', 'missile'], true),
  fewerDrones('2598-d700-9952-e439', 'Pathfinder Team', ['guardian', 'missile'], true),
  fewerDrones('5d3a-803e-7cbc-b2f1', 'Stealth Battlesuits', ['guardian', 'missile', 'shield'], true, {
    optionMax: [
      { modelGroupId: 'stealth-shasvre', optionId: 'drones-0-2-gun-drone', max: 1 },
      { modelGroupId: 'stealth-shasvre', optionId: 'drones-0-2-marker-drone', max: 1 },
    ],
  }),
  fewerDrones('acdd-2901-1a75-99f4', 'Strike Team', ['missile'], true),
  {
    datasheetId: 'f260-c746-b662-cc6c',
    unit: 'Heavy Gun Drones [Legends]',
    why: 'print starts the burst cannon and markerlight drone with a markerlight, which BSData omits from its gear',
    carried: [{ modelId: 'f9ab-8176-da08-de83', items: ['Markerlight'] }],
  },
  {
    datasheetId: '4b94-c22e-84f9-8d32',
    unit: 'Aestred Thurga and Agathae Dolan',
    why: 'BSData gives Agathae Dolan no pistol',
    carried: [{ modelId: '2ac6-3fa1-5a7e-73d8', items: ['Bolt pistol'] }],
  },
  {
    datasheetId: '551b-900c-3681-8f11',
    unit: 'Hemlock Wraithfighter',
    why: 'the hull is a weapon of the unit that no entry of BSData carries',
    carried: [{ modelId: '551b-900c-3681-8f11', items: ['Wraithbone Hull'] }],
  },
  {
    datasheetId: '1224-8735-46d-1919',
    unit: 'Hornet [Legends]',
    why: 'the hull is a weapon of the unit that no entry of BSData carries',
    carried: [{ modelId: '1224-8735-46d-1919', items: ['Wraithbone Hull'] }],
  },
  {
    datasheetId: '4269-a229-1461-67d0',
    unit: 'Sisters Novitiate Squad',
    why: 'BSData gives the Superior no close combat weapon',
    carried: [{ modelId: '18ec-e67b-f093-e599', items: ['Close combat weapon'] }],
  },
  {
    datasheetId: '4681-2af4-acf9-2bce',
    unit: 'Proteus Kill Team [Legends]',
    why:
      'BSData gives a Kill Team Veteran no close combat weapon; other bundles of its group ' +
      'already hold one, so it goes into the bundles that lack it, not beside them; BSData names ' +
      'the Terminator thunder hammer a plain thunder hammer',
    carried: [{ modelId: '64ea-9061-6196-a72b', items: ['Close combat weapon'] }],
    renames: [
      {
        modelGroupId: 'kill-team-veteran',
        optionId: 'veteran-weapons-boltgun-long-vigil-melee-weapon',
        name: 'Boltgun, Long Vigil melee weapon & close combat weapon',
      },
      {
        modelGroupId: 'kill-team-veteran',
        optionId: 'veteran-weapons-astartes-shield-long-vigil-melee-weapon',
        name: 'Astartes shield, Long Vigil melee weapon & close combat weapon',
      },
      {
        modelGroupId: 'kill-team-terminator',
        optionId: 'terminator-weapons-thunder-hammer-storm-shield',
        name: 'Terminator thunder hammer & storm shield',
      },
    ],
  },
  {
    datasheetId: '8a25-2a0c-87d2-3ea6',
    unit: 'Death Korps Grenadier Squad [Legends]',
    why:
      'print takes two Grenadiers out for a Heavy Weapons Team, so their number is 9, or 7 beside ' +
      "the Team; BSData's minimum of 9 counts the Team among them, which would refuse that squad",
    sharedLimits: [
      {
        id: 'unit-composition',
        replaces: true,
        name: 'Grenadiers',
        count: [{ kind: 'models', modelGroupIds: KORPS_GRENADIERS }],
        min: 9,
        max: 9,
        limitModifiers: [
          { field: 'min', op: 'set', value: 7, when: korpsWithTeam },
          { field: 'max', op: 'set', value: 7, when: korpsWithTeam },
        ],
      },
    ],
  },
  {
    datasheetId: '2da2-ad08-6057-5a1c',
    unit: 'Crusader Squad [Legends]',
    why: 'BSData gives an Initiate no close combat weapon, and leaves the Sword Brother free to pick one weapon twice',
    carried: ['9c32-3649-fecb-f0e5', 'a2f6-3946-52df-35f5', '91ac-edc7-b6b0-a0cb', '12dc-5d6c-abcf-1fd'].map(
      (modelId) => ({ modelId, items: ['Close combat weapon'] })
    ),
    sharedLimits: twoDifferentWeapons('sword-brother', 'weapon-option-1-', 'weapon-option-2-', 'Sword Brother'),
  },
  {
    datasheetId: '78ae-14b4-56d0-cc9d',
    unit: 'Command Squad [Legends]',
    why:
      "BSData's claws link on the veterans has no limits, so it read as carried gear, and it " +
      "closes both weapon groups for the pair: each veteran trades their own, so the claws are " +
      'a second loadout; the veterans also lack a close combat weapon',
    carried: [
      ...['7fda-f23f-c551-4bfd', 'fix-command-squad-claws-veteran'].map((modelId) => ({
        modelId,
        items: ['Close combat weapon'],
      })),
      { modelId: '2c78-106f-a2c9-23c9', items: ['Astartes Shield'] },
    ],
    patches: [
      // Five models: the three named ones and two veterans, of either loadout.
      { id: '3b0b-ae33-ba2e-a2e8', op: 'bounds', min: 5, max: 5 },
      { id: '3b0b-ae33-ba2e-a2e8', op: 'append', entries: [clawsVeteran] },
      { id: '7fda-f23f-c551-4bfd', op: 'bounds', min: 0 },
      { id: '7fda-f23f-c551-4bfd', op: 'drop', childIds: ['7285-2871-2264-e8f1'] },
      // Their only modifiers close them while the claws are taken.
      { id: '2ec4-e203-332b-f30a', op: 'dropModifiers' },
      { id: '4c04-51ad-3658-7582', op: 'dropModifiers' },
    ],
  },
  {
    datasheetId: '699f-a59e-baa6-ba8b',
    unit: 'Scout Bike Squad [Legends]',
    why: 'BSData gives only the Sergeant a bolt pistol',
    carried: ['81cb-dfdf-f1fe-9501', '6c92-6680-fbe1-642f'].map((modelId) => ({ modelId, items: ['Bolt pistol'] })),
  },
  {
    datasheetId: '128d-5011-8e6-45a6',
    unit: 'Vindicator Laser Destroyer [Legends]',
    why: 'the storm bolter is carried gear, optional in BSData',
    locked: ['2385-ccf2-8f52-769c'],
  },
  {
    datasheetId: 'b899-92e2-693a-975f',
    unit: 'Chaos Rhino (Death Guard)',
    why: 'the combi weapon the Rhino starts with is carried gear, optional in BSData',
    locked: ['89f5-6acd-ac06-573'],
  },
  {
    datasheetId: 'e849-ce40-ee43-7623',
    unit: 'Chaos Rhino (World Eaters)',
    why: 'the combi weapon the Rhino starts with is carried gear, optional in BSData',
    locked: ['39ae-e537-ab68-108f'],
  },
  {
    datasheetId: '91fa-49ac-5b0a-c155',
    unit: 'Wulfen Dreadnought',
    why:
      'the storm bolter BSData hangs under the great wolf claw is one the model starts with and ' +
      'gives up with the blizzard shield',
    locked: ['fix-wulfen-storm-bolter-link'],
    patches: [
      {
        id: '91fa-49ac-5b0a-c155',
        op: 'append',
        groups: [
          {
            '@_id': 'fix-wulfen-storm-bolter',
            '@_name': 'Storm bolter',
            '@_defaultSelectionEntryId': 'fix-wulfen-storm-bolter-link',
            ...list('constraints', 'constraint', [bound('fix-wulfen-storm-bolter-max', 'max', 1)]),
            ...list('entryLinks', 'entryLink', [
              link('fix-wulfen-storm-bolter-link', 'Storm bolter', '2fb0-97d5-262d-b992'),
            ]),
          },
        ],
      },
      {
        id: 'fix-wulfen-storm-bolter',
        op: 'closedWhile',
        childId: 'e49d-8428-8127-abac',
        scope: '91fa-49ac-5b0a-c155',
      },
    ],
  },
  {
    datasheetId: 'faf9-bf62-8eb5-a3cb',
    unit: 'Captain on Bike [Legends]',
    why:
      "BSData's claws link allows none while either group it replaces is filled, which is " +
      'always; the groups it replaces close instead',
    patches: [
      { id: '648f-ecc6-5e0b-3018', op: 'dropModifiers' },
      { id: 'ff9b-7d31-69e6-1ef0', op: 'closedWhile', childId: 'fd43-829-68bc-b28f', scope: 'faf9-bf62-8eb5-a3cb' },
      { id: '9024-1cd9-2377-3627', op: 'closedWhile', childId: 'fd43-829-68bc-b28f', scope: 'faf9-bf62-8eb5-a3cb' },
    ],
  },
  {
    datasheetId: '3f4c-1e67-66dc-ffa5',
    unit: 'Devastator Squad',
    why: 'a new squad starts with boltguns (BSData fills the heavy weapon model first), and BSData leaves the Sergeant free to pick one weapon twice',
    patches: [{ id: '2cdd-be22-d95d-aacb', op: 'default', entryId: '9724-313-f5d0-e06c' }],
    sharedLimits: twoDifferentWeapons('devastator-sergeant', 'weapon-1-', 'weapon-2-'),
  },
  {
    datasheetId: 'cc68-ad19-7285-7a11',
    unit: 'Corsair Voidreavers',
    why: 'a new squad starts with sword and pistol; BSData starts it with rifles',
    patches: [{ id: 'b3ab-c0f4-3253-859c', op: 'default', entryId: '184e-6116-54ec-5804' }],
  },
  {
    datasheetId: 'd9ea-2965-24-d3a3',
    unit: 'Lokhust Heavy Destroyers',
    why: 'a new unit starts with gauss destructors; BSData starts it with the other weapon',
    patches: [{ id: '5355-4513-4f12-f69e', op: 'default', entryId: 'a184-1eed-7423-2f21' }],
  },
  {
    datasheetId: 'b369-a813-75ac-2dc6',
    unit: 'Wraithseer [Legends]',
    why: 'the weapon is one the model may take; BSData requires it',
    patches: [{ id: '323e-b1bf-3926-a8f5', op: 'bounds', min: 0 }],
  },
  {
    datasheetId: '5e59-657b-5c85-1d92',
    unit: 'Malcador Infernus [Legends]',
    why: 'the sponsons it starts with are missing from BSData\'s choices',
    patches: [
      {
        id: 'dd4b-ed79-565b-bde5',
        op: 'append',
        links: [link('fix-malcador-stubbers', 'Two heavy stubbers', '1f48-ec31-db66-1f74')],
      },
    ],
  },
  {
    datasheetId: '66ab-476a-134e-ec7b',
    unit: 'Deathwatch Veterans',
    why:
      'the unit has exactly one Sergeant, who starts with the squad weapons; BSData leaves the ' +
      'Sergeant group unbounded and has no such loadout',
    patches: [
      { id: '544d-f8d0-c66e-c1ea', op: 'bounds', min: 1, max: 1 },
      { id: '544d-f8d0-c66e-c1ea', op: 'append', entries: [plainSergeant] },
      { id: '544d-f8d0-c66e-c1ea', op: 'default', entryId: 'fix-deathwatch-sergeant' },
    ],
  },
  {
    datasheetId: '6c50-7486-7c0d-52d0',
    unit: 'Wasp Assault Walker [Legends]',
    why: 'the walker carries two heavy weapons; the shared group allows one',
    patches: [{ id: 'b2d3-242d-968b-12c9', op: 'bounds', min: 2, max: 2 }],
  },
  {
    datasheetId: '2a2b-643e-860e-b524',
    unit: 'Helbrute (Death Guard)',
    why: 'the fist can be had without a combi weapon; BSData offers it only inside the two bundles',
    patches: [
      {
        id: '72f-ccf8-308d-8c94',
        op: 'append',
        links: [link('fix-helbrute-fist', 'Helbrute fist', '081b-f5d1-3eec-f58b')],
      },
    ],
  },
  {
    datasheetId: 'a60f-7d3a-d2f8-60cd',
    unit: 'Wolf Guard Pack Leader with Jump Pack [Legends]',
    why: 'BSData gives the Pack Leader a close combat weapon and boltgun print does not',
    patches: [{ id: '9667-cfaf-767f-1cee', op: 'drop', childIds: ['e34e-ce3a-7eec-aa5b'] }],
    notOffered: { options: ['ranged-weapons-boltgun'], weapons: ['boltgun'] },
  },
  // Task 21.14: limits BSData lacks or gets wrong (checked against print).
  {
    datasheetId: 'ca4e-47d5-a704-8e5a',
    unit: 'Assault Squad [Legends]',
    why:
      'BSData lets the eviscerator marine take a plain plasma pistol, counts the sergeant eviscerator ' +
      'separately from the squad cap, and omits close combat weapon on the three special-weapon bundles',
    patches: (
      [
        ['d4de-5f48-22f5-7eb0', 'fix-assault-flamer-ccw'],
        ['203b-8760-8d4e-63ed', 'fix-assault-plasma-ccw'],
        ['33d0-4370-9637-4b37', 'fix-assault-melta-ccw'],
      ] as const
    ).map(([id, linkId]) => ({
      id,
      op: 'append' as const,
      links: [
        link(linkId, 'Close combat weapon', 'b3b-a615-f023-94ef', list('constraints', 'constraint', [bound(linkId + '-min', 'min', 1), bound(linkId + '-max', 'max', 1)])),
      ],
    })),
    renames: [
      { modelGroupId: 'assault-marine-w-special-weapon', optionId: 'weapon-option-flamer', name: 'Flamer & close combat weapon' },
      { modelGroupId: 'assault-marine-w-special-weapon', optionId: 'weapon-option-plasma-gun', name: 'Plasma gun & close combat weapon' },
      { modelGroupId: 'assault-marine-w-special-weapon', optionId: 'weapon-option-meltagun', name: 'Meltagun & close combat weapon' },
    ],
    notOffered: { options: [{ modelGroupId: 'assault-marine-w-eviscerator', optionId: 'pistol-option-plasma-pistol' }] },
    sharedLimits: [
      {
        id: 'eviscerator',
        name: 'Eviscerator',
        count: [
          { kind: 'option', refs: [{ modelGroupId: 'assault-sergeant', optionId: 'melee-option-eviscerator' }] },
          { kind: 'models', modelGroupIds: ['assault-marine-w-eviscerator'] },
        ],
        max: 1,
        limitModifiers: [addAt(1, 10)],
      },
    ],
  },
  {
    datasheetId: 'bfe7-b726-9158-d5ad',
    unit: 'Assault Squad with Jump Packs [Legends]',
    why:
      'BSData lets the eviscerator marine take a plain plasma pistol, counts the sergeant eviscerator ' +
      'separately from the squad cap, and omits close combat weapon on the three special-weapon bundles',
    patches: (
      [
        ['6ba9-ebb5-c58f-5355', 'fix-assault-jp-flamer-ccw'],
        ['111a-d081-2b0d-9291', 'fix-assault-jp-plasma-ccw'],
        ['1d0c-fb7a-2e38-ed99', 'fix-assault-jp-melta-ccw'],
      ] as const
    ).map(([id, linkId]) => ({
      id,
      op: 'append' as const,
      links: [
        link(linkId, 'Close combat weapon', 'b3b-a615-f023-94ef', list('constraints', 'constraint', [bound(linkId + '-min', 'min', 1), bound(linkId + '-max', 'max', 1)])),
      ],
    })),
    renames: [
      { modelGroupId: 'assault-marine-with-jump-pack-w-special-weapon', optionId: 'weapon-option-flamer', name: 'Flamer & close combat weapon' },
      { modelGroupId: 'assault-marine-with-jump-pack-w-special-weapon', optionId: 'weapon-option-plasma-gun', name: 'Plasma gun & close combat weapon' },
      { modelGroupId: 'assault-marine-with-jump-pack-w-special-weapon', optionId: 'weapon-option-meltagun', name: 'Meltagun & close combat weapon' },
    ],
    notOffered: {
      options: [{ modelGroupId: 'assault-marine-with-jump-pack-w-eviscerator', optionId: 'pistol-option-plasma-pistol' }],
    },
    sharedLimits: [
      {
        id: 'eviscerator',
        name: 'Eviscerator',
        count: [
          {
            kind: 'option',
            refs: [{ modelGroupId: 'assault-sergeant-with-jump-pack', optionId: 'melee-option-eviscerator' }],
          },
          { kind: 'models', modelGroupIds: ['assault-marine-with-jump-pack-w-eviscerator'] },
        ],
        max: 1,
        limitModifiers: [addAt(1, 10)],
      },
    ],
  },
  {
    datasheetId: 'c09a-6504-d25f-477',
    unit: 'Tactical Squad',
    why: 'BSData leaves the Sergeant free to pick the same weapon in both hand slots',
    sharedLimits: twoDifferentWeapons('tactical-marine-sergeant', 'weapon-1-', 'weapon-2-'),
  },
  {
    datasheetId: '7a50-3722-8195-5877',
    unit: 'Thunderwolf Cavalry',
    why: 'BSData caps the plasma pistol model only at the largest squad size instead of scaling by unit size',
    sharedLimits: [
      {
        id: 'plasma-pistol',
        name: 'Plasma pistol',
        count: [{ kind: 'models', modelGroupIds: ['thunderwolf-w-plasma-pistol'] }],
        max: 1,
        limitModifiers: [addAt(1, 6)],
      },
    ],
  },
  {
    datasheetId: 'c679-f252-32b1-ebcc',
    unit: 'Talonstrike Kill Team',
    why: 'BSData omits the zero cap on the non-sergeant plasma pistol model below five models',
    sharedLimits: [
      {
        id: 'intercessor-plasma-pistol',
        name: 'Intercessor plasma pistol',
        count: [{ kind: 'models', modelGroupIds: ['intercessor-w-plasma-pistol-and-jump-pack'] }],
        max: 1,
        limitModifiers: [setMaxBelow(0, 5), addAt(1, 10)],
      },
    ],
  },
  {
    datasheetId: 'a077-e1c9-f8f0-d38',
    unit: 'Fortis Kill Team',
    why:
      'BSData omits the zero cap on the grenade launcher model below five models, and names the ' +
      'two rocket launchers missile launchers',
    groupRenames: [
      {
        modelGroupId: 'kill-team-intercessor-w-superfrag-missile-launcher',
        name: 'Kill Team Intercessor w/ superfrag rocket launcher',
      },
      {
        modelGroupId: 'kill-team-intercessor-w-superkrak-missile-launcher',
        name: 'Kill Team Intercessor w/ superkrak rocket launcher',
      },
    ],
    itemRenames: [
      {
        modelGroupId: 'kill-team-intercessor-w-superfrag-missile-launcher',
        id: 'superfrag-missile-launcher',
        name: 'Superfrag rocket launcher',
      },
      {
        modelGroupId: 'kill-team-intercessor-w-superkrak-missile-launcher',
        id: 'superkrak-missile-launcher',
        name: 'Superkrak rocket launcher',
      },
    ],
    sharedLimits: [
      {
        replaces: true,
        id: 'astartes-grenade-launcher',
        name: 'Astartes grenade launcher',
        count: [{ kind: 'models', modelGroupIds: ['kill-team-intercessor-w-grenade-launcher'] }],
        max: 1,
        limitModifiers: [setMaxBelow(0, 5), addAt(1, 10)],
      },
    ],
  },
  {
    datasheetId: '758b-bfd2-96ed-52b',
    unit: 'Corsair Reaver Band [Legends]',
    why: 'BSData excludes the Felarch special or heavy weapon pick from the squad cap',
    sharedLimits: [corsairSpecialLimit('reaver', 'reaver-felarch', 'reaver-w-')],
  },
  {
    datasheetId: '4146-4127-52f7-5786',
    unit: 'Corsair Skyreaver Band [Legends]',
    why: 'BSData excludes the Felarch special or heavy weapon pick from the squad cap',
    sharedLimits: [corsairSpecialLimit('skyreaver', 'skyreaver-felarch', 'skyreaver-w-')],
  },
  {
    datasheetId: '0744-61ce-619d-ffe1',
    unit: 'Deathwatch Kill Team',
    why: 'BSData scopes the shared infernus heavy bolter cap with an army condition the parser skips',
    sharedLimits: [
      {
        id: 'infernus-heavy-bolter',
        name: 'Infernus heavy bolter / Infernus heavy bolter and close combat weapon',
        count: [
          {
            kind: 'option',
            refs: [{ modelGroupId: 'watch-sergeant', optionId: 'wargear-infernus-heavy-bolter-and-close-combat-weapon' }],
          },
          { kind: 'models', modelGroupIds: ['veteran-w-infernus-heavy-bolter-and-ccw'] },
        ],
        max: 1,
        limitModifiers: [addAt(1, 10)],
      },
    ],
  },
  {
    datasheetId: '3832-4208-11e9-ca22',
    unit: 'Khorne Berzerkers',
    why: 'the Chaos Space Marines allied copy lacks the size steps carried on the World Eaters datasheet',
    sharedLimits: [
      {
        replaces: true,
        id: 'plasma-pistol',
        name: 'Khorne Berzerker w/ Plasma pistol',
        count: [
          {
            kind: 'models',
            modelGroupIds: ['berzerker-w-chainblade-and-plasma-pistol', 'berzerker-w-eviscerator-and-plasma-pistol'],
          },
        ],
        max: 4,
        limitModifiers: berzerkerSteps,
      },
      {
        replaces: true,
        id: 'khornate-eviscerator',
        name: 'Khornate eviscerator',
        count: [
          {
            kind: 'models',
            modelGroupIds: ['berzerker-w-eviscerator-and-plasma-pistol', 'berzerker-w-eviscerator-and-bolt-pistol'],
          },
        ],
        max: 4,
        limitModifiers: berzerkerSteps,
      },
    ],
  },
  {
    datasheetId: '2078-97ce-8793-3382',
    unit: 'Red Corsairs Raiders',
    why: 'BSData omits the shared squad cap across single-weapon and combined-weapon loadout models',
    sharedLimits: [
      {
        id: 'meltagun',
        name: 'Meltagun',
        count: [
          {
            kind: 'models',
            modelGroupIds: ['red-corsairs-raider-w-meltagun', 'red-corsairs-raider-w-power-fist-and-meltagun'],
          },
        ],
        max: 1,
        limitModifiers: [addAt(1, 10)],
      },
      {
        id: 'power-fist',
        name: 'Power fist',
        count: [
          {
            kind: 'models',
            modelGroupIds: ['red-corsairs-raider-w-power-fist', 'red-corsairs-raider-w-power-fist-and-meltagun'],
          },
        ],
        max: 1,
        limitModifiers: [addAt(1, 10)],
      },
    ],
  },
  {
    datasheetId: '5704-ffe4-4a53-8789',
    unit: 'Gladiator Valiant',
    why: 'BSData encodes the two carried multi-meltas and the optional third inside one 0-3 pintle group',
    carried: [{ modelId: '5704-ffe4-4a53-8789', items: ['Multi-melta', 'Multi-melta'] }],
    patches: [
      { id: '9b10-aced-7aeb-ba29', op: 'bounds', max: 1 },
      { id: '3144-17de-9e9c-18fe', op: 'bounds', min: 0, max: 1 },
    ],
  },
  {
    datasheetId: '6f81-4538-a414-251e',
    unit: 'Jakhals',
    why: 'BSData gates the Dishonoured and Jakhals counts on branch upgrade ids that sharedLimits cannot express',
    sharedLimits: [
      {
        replaces: true,
        id: 'dishonoured-w-skullsmasher-and-mangler-dishonoured-w-paired-',
        name: 'Dishonoured w/ skullsmasher and mangler / Dishonoured w/ paired manglers',
        count: [
          {
            kind: 'models',
            modelGroupIds: ['dishonoured-w-skullsmasher-and-mangler', 'dishonoured-w-paired-manglers'],
          },
        ],
        min: 1,
        max: 2,
        limitModifiers: [
          { field: 'min', op: 'set', value: 2, when: { count: { kind: 'models' }, op: 'atLeast', value: 11 } },
          setMaxBelow(1, 11),
        ],
      },
      {
        id: 'jakhals',
        name: 'Jakhals',
        count: [
          {
            kind: 'models',
            modelGroupIds: ['jakhal', 'jakhal-w-mauler-chainblade'],
          },
        ],
        max: 17,
        limitModifiers: [setMaxBelow(8, 11)],
      },
    ],
  },
  // Task 21.83: missing, extra, and misnamed gear (checked against print).
  {
    datasheetId: '3006-ffe-2b0c-6b1b',
    unit: 'Land Raider Achilles [Legends]',
    why: "print's option list does not have the additional-weapon slot choices",
    notOffered: {
      options: [
        'additional-weapon-heavy-bolter',
        'additional-weapon-multi-melta',
        'additional-weapon-twin-heavy-bolter',
        'additional-weapon-twin-heavy-flamer',
      ],
      weapons: ['heavy-bolter', 'multi-melta', 'twin-heavy-bolter', 'twin-heavy-flamer'],
    },
  },
  {
    datasheetId: 'd324-8119-7bf-d5e1',
    unit: 'Repressor [Legends]',
    why: 'BSData carries armoured tracks that print omits',
    patches: [{ id: 'f2ce-83a9-f033-732b', op: 'drop', childIds: ['d6f3-b5d0-b9ef-ac6f'] }],
  },
  {
    datasheetId: 'f1b9-b2e8-4ccf-d6cb',
    unit: 'Vanguard Veteran Squad [Legends]',
    why: 'BSData gives the Sergeant Vanguard Veteran Weapon instead of Heirloom Weapon',
    patches: [
      { id: '6942-e38d-5ae0-be75', op: 'drop', childIds: ['6dc9-3494-9724-c104'] },
      {
        id: '6942-e38d-5ae0-be75',
        op: 'append',
        links: [
          link(
            'fix-vv-sgt-heirloom',
            'Heirloom Weapon',
            'e3ca-6948-bb6f-1919',
            list('constraints', 'constraint', [
              bound('fix-vv-sgt-heirloom-min', 'min', 1),
              bound('fix-vv-sgt-heirloom-max', 'max', 1),
            ])
          ),
        ],
      },
    ],
  },
  {
    datasheetId: '60cb-cc1-c820-86f5',
    unit: 'Venerable Dreadnought [Legends]',
    why: 'BSData pairs a close combat weapon with the missile launcher arm; print offers only the missile launcher',
    patches: [{ id: '2325-d78f-1336-1d5f', op: 'drop', childIds: ['5288-f362-ca57-bdfd'] }],
    renames: [
      {
        modelGroupId: 'venerable-dreadnought-legends',
        optionId: 'dreadnought-arm-weapons-close-combat-weapon-w-missile-launcher',
        name: 'Missile Launcher',
      },
    ],
  },
  {
    datasheetId: '790d-9fdf-b359-62ba',
    unit: 'Corsair Cloud Dancer Band [Legends]',
    why: 'BSData omits scatter laser from both twin shuriken catapult replacement groups',
    patches: [
      {
        id: '34d9-48b3-99cf-eaa0',
        op: 'append',
        links: [link('fix-cloud-dancer-felarch-scatter-laser', 'Scatter laser', '2eb5-9b87-8e66-ed1a')],
      },
      {
        id: '90c4-781f-c656-ad97',
        op: 'append',
        links: [link('fix-cloud-dancer-scatter-laser', 'Scatter laser', '2eb5-9b87-8e66-ed1a')],
      },
    ],
  },
  {
    datasheetId: '4b76-f049-77b1-38bf',
    unit: 'Macharius Omega [Legends]',
    why: 'BSData omits the optional hunter-killer missile',
    patches: [
      {
        id: '4682-8f91-a273-0d0e',
        op: 'append',
        groups: [
          {
            '@_id': 'fix-macharius-omega-hkm-group',
            '@_name': 'Hunter-killer missile',
            ...list('constraints', 'constraint', [bound('fix-macharius-omega-hkm-max', 'max', 1)]),
            ...list('entryLinks', 'entryLink', [
              link('fix-macharius-omega-hkm', 'Hunter-killer missile', '37aa-e4f5-30bd-c59c'),
            ]),
          },
        ],
      },
    ],
  },
  {
    datasheetId: '5c5f-8f23-7f13-2af6',
    unit: 'Munitorum Servitors [Legends]',
    why:
      'print lists a close combat weapon that only a servitor without its servo-arm can hold; ' +
      'BSData gives the heavy weapon servitor none',
    patches: [
      {
        id: '7d97-1421-c456-d7b8',
        op: 'append',
        links: [
          link(
            'fix-servitor-ccw',
            'Close combat weapon',
            '259f-465a-2f71-4dd0',
            list('constraints', 'constraint', [
              bound('fix-servitor-ccw-min', 'min', 1),
              bound('fix-servitor-ccw-max', 'max', 1),
            ])
          ),
        ],
      },
    ],
  },
  {
    datasheetId: '7e7a-96f6-cad0-50ec',
    unit: 'Decimator [Legends]',
    why: 'BSData omits the armoured feet carried by the Decimator',
    patches: [
      {
        id: '7e7a-96f6-cad0-50ec',
        op: 'append',
        links: [
          link(
            'fix-decimator-armoured-feet',
            'Armoured feet',
            'ca07-6ba0-e864-2d6e',
            list('constraints', 'constraint', [
              bound('fix-decimator-armoured-feet-min', 'min', 1),
              bound('fix-decimator-armoured-feet-max', 'max', 1),
            ])
          ),
        ],
      },
    ],
  },
  {
    datasheetId: 'd298-eb55-5779-f90e',
    unit: 'Tarantula Sentry Battery [Legends]',
    why: 'BSData omits the armoured hull; the linked profile is corrected to print in the data repo',
    patches: [
      {
        id: 'd298-eb55-5779-f90e',
        op: 'append',
        links: [link('fix-tarantula-armoured-hull', 'Armoured hull', 'e5b8-6658-2888-3f56')],
      },
    ],
  },
  {
    datasheetId: '3d36-e9d7-54c5-deb7',
    unit: 'Terrax-pattern Termite [Legends]',
    why: 'BSData names the combi-bolters as storm bolters',
    renames: [
      {
        modelGroupId: 'terrax-pattern-termite-legends',
        optionId: 'weapons-two-storm-bolters',
        name: 'Two combi-bolters',
      },
    ],
  },
  {
    datasheetId: '8569-2390-d4db-30fd',
    unit: 'Daemonifuge',
    why: "BSData names The Outcast's Weapons as The Outcast's Blades",
    itemRenames: [{ modelGroupId: 'kyganil-of-the-bloody-tears', id: 'the-outcasts-blades', name: "The Outcast's Weapons" }],
  },
  {
    datasheetId: '1d1-f0d2-b810-12fe',
    unit: 'Goliath Truck',
    why: 'BSData names armoured hull as Goliath wheels',
    itemRenames: [{ modelGroupId: 'goliath-truck', id: 'goliath-wheels', name: 'Armoured hull' }],
  },
  {
    datasheetId: '4f4-2157-2cb5-8bb',
    unit: 'Magus',
    why: 'BSData names Magus stave as force stave',
    itemRenames: [{ modelGroupId: 'magus', id: 'force-stave', name: 'Magus stave' }],
  },
  {
    datasheetId: '5b7d-54ea-f7a8-9688',
    unit: 'Chronomancer',
    why: "BSData names aeonstave as Chronomancer's stave",
    itemRenames: [{ modelGroupId: 'chronomancer', id: 'chronomancers-stave', name: 'Aeonstave' }],
  },
  {
    datasheetId: 'de8f-24f9-c543-92b7',
    unit: 'Gretchin',
    why: 'BSData names Runtherd tools as Grot-smacka',
    itemRenames: [{ modelGroupId: 'runtherd', id: 'grot-smacka', name: 'Runtherd tools' }],
  },
  {
    datasheetId: 'b803-bafc-2b52-160d',
    unit: 'Kustom Boosta-blasta',
    why: 'BSData names spiked ram as spiked wheels',
    itemRenames: [{ modelGroupId: 'kustom-boosta-blasta', id: 'spiked-wheels', name: 'Spiked ram' }],
  },
  {
    datasheetId: 'ce45-db08-3795-18a9',
    unit: 'Zodgrod Wortsnagga',
    why: 'BSData names slugga as Squigstoppa',
    itemRenames: [{ modelGroupId: 'zodgrod-wortsnagga', id: 'squigstoppa', name: 'Slugga' }],
  },
  {
    datasheetId: '303-267f-e45c-6aa9',
    unit: 'Kommandos',
    why: 'BSData names speshul Kommando shoota as kustom shoota',
    groupRenames: [
      {
        modelGroupId: 'kommandos-w-kustom-shoota',
        name: 'Kommandos w/ Speshul Kommando shoota',
      },
    ],
    itemRenames: [{ modelGroupId: 'kommandos-w-kustom-shoota', id: 'kustom-shoota', name: 'Speshul Kommando shoota' }],
  },
  {
    datasheetId: '6844-986c-b0ea-6dd5',
    unit: 'Chaos Thunderhawk [Legends]',
    why: 'BSData names hellstrike missile battery as hellstrike missile array',
    renames: [
      {
        modelGroupId: 'chaos-thunderhawk-legends',
        optionId: 'bombs-or-missiles-hellstrike-missile-array',
        name: 'Hellstrike missile battery',
      },
    ],
  },
  {
    datasheetId: '9030-f62d-417-fc92',
    unit: 'Plague Marines',
    why: 'BSData names the Plague Champion bolt pistol as plague bolt pistol',
    renames: [{ modelGroupId: 'plague-champion', optionId: 'boltgun-plague-bolt-pistol', name: 'Bolt pistol' }],
  },
  {
    datasheetId: '5134-5fe9-e489-43c4',
    unit: 'Bastion [Legends]',
    why: 'BSData makes the heavy bolters optional; print equips the Bastion with them all',
    patches: [{ id: '5db6-55c1-807b-6be', op: 'bounds', min: 4 }],
  },
  {
    datasheetId: 'f39-fc54-f95a-8395',
    unit: 'Primaris Redoubt [Legends]',
    why:
      "BSData's heavy bolters link sits on the model with only a maximum, which is not offered; " +
      'a group as on the Fortress of Redemption offers print’s up to four',
    patches: [
      { id: 'f39-fc54-f95a-8395', op: 'drop', childIds: ['f271-c70e-dbf1-bb1c'] },
      {
        id: 'f39-fc54-f95a-8395',
        op: 'append',
        groups: [
          {
            '@_id': 'fix-primaris-heavy-bolters',
            '@_name': 'Heavy Bolters',
            ...list('constraints', 'constraint', [bound('fix-primaris-heavy-bolters-max', 'max', 4)]),
            ...list('entryLinks', 'entryLink', [
              link(
                'fix-primaris-heavy-bolter',
                'Heavy bolter',
                '9772-d936-9e34-8549',
                list('constraints', 'constraint', [bound('fix-primaris-heavy-bolter-max', 'max', 4)])
              ),
            ]),
          },
        ],
      },
    ],
  },
  {
    datasheetId: '64b7-a2df-416a-9963',
    unit: 'Wall of Martyrs Defence Line [Legends]',
    why: 'print sells one or two models; BSData has one, so the second is the same entry linked again',
    patches: [
      {
        id: '64b7-a2df-416a-9963',
        op: 'append',
        links: [
          link(
            'fix-defence-line-second',
            'Wall of Martyrs Defence Line [Legends]',
            '64b7-a2df-416a-9963',
            list('constraints', 'constraint', [bound('fix-defence-line-second-max', 'max', 1)])
          ),
        ],
      },
    ],
  },
  // Task 27.10: fixed shields/fields carried on the model group instead of ITEM_HOLDERS.
  {
    datasheetId: '24d5-9987-4d2-b42b',
    unit: 'Imperial Navy Breachers',
    why: 'the armsman w/ heavy shotgun always carries the Endurant shield, which BSData omits as gear',
    carried: [{ modelId: 'ee2d-f163-bc31-a90f', items: ['Endurant shield'] }],
  },
  {
    datasheetId: 'b793-b77e-9e49-d397',
    unit: 'Wardens of Ultramar',
    why: 'Gaius Silva carries a Refractor Field and Veteran Sergeant Metaurus carries a Storm Shield',
    carried: [
      { modelId: 'd8dd-5401-5ac7-5922', items: ['Refractor Field'] },
      { modelId: '4b4d-ba83-4eba-ba61', items: ['Storm Shield'] },
    ],
  },
  {
    datasheetId: '5452-c4a7-59fb-f05c',
    unit: 'Storm Guardians',
    why: "the Serpent's Scale Platform always carries the Serpent Shield, which BSData omits as gear",
    carried: [{ modelId: 'efed-ef67-bd12-2330', items: ['Serpent Shield'] }],
  },
  {
    datasheetId: '91b3-2e1c-e642-d213',
    unit: 'Custodian Guard',
    why: 'print allows a vexilla bearer with Misericordia and no Praesidium Shield (W3, OC3); at most one vexilla per unit',
    patches: [{ id: 'a293-9470-77c1-c8da', op: 'append', entries: [shieldlessVexilla] }],
    sharedLimits: [
      {
        id: 'vexilla',
        name: 'Custodian Guard (Vexilla, Praesidium Shield & Misericordia) and 1 more',
        count: [
          {
            kind: 'models',
            modelGroupIds: [
              'custodian-guard-vexilla-praesidium-shield-misericordia',
              'custodian-guard-vexilla-misericordia',
            ],
          },
        ],
        max: 1,
      },
    ],
  },
];

const CHILD_LISTS: readonly (readonly [string, string])[] = [
  ['selectionEntries', 'selectionEntry'],
  ['selectionEntryGroups', 'selectionEntryGroup'],
  ['entryLinks', 'entryLink'],
];

const withBounds = (node: XmlNode, id: string, min: number | undefined, max: number | undefined): XmlNode => {
  let constraints = listOf(node, 'constraints', 'constraint');
  (['min', 'max'] as const).forEach((type) => {
    const value = type === 'min' ? min : max;
    if (value === undefined) return;
    const own = (c: XmlNode): boolean =>
      attr(c, 'type') === type && attr(c, 'field') === 'selections' && attr(c, 'scope') === 'parent';
    constraints = constraints.some(own)
      ? constraints.map((c) => (own(c) ? { ...c, '@_value': String(value) } : c))
      : constraints.concat(bound('fix-' + id + '-' + type, type, value));
  });
  return { ...node, constraints: { constraint: constraints } };
};

/** Whether the node has the entry or link itself, as BSData names a group's default. */
const holds = (node: XmlNode, id: string): boolean =>
  listOf(node, 'selectionEntries', 'selectionEntry')
    .concat(listOf(node, 'entryLinks', 'entryLink'))
    .some((child) => attr(child, 'id') === id);

/**
 * What `root` reaches, itself included: its own tree and, through links, their targets. `nodes` is
 * every node by id; `linked` the ids a link leads to, the only shared nodes a reader gets by id.
 */
const reachedFrom = (index: SourceIndex, root: XmlNode): { nodes: Map<string, XmlNode>; linked: Set<string> } => {
  const nodes = new Map<string, XmlNode>();
  const linked = new Set<string>();
  const seen = new Set<XmlNode>();
  const walk = (node: XmlNode): void => {
    if (seen.has(node)) return;
    seen.add(node);
    const id = attr(node, 'id');
    if (id !== undefined && !nodes.has(id)) nodes.set(id, node);
    const targetId = attr(node, 'targetId');
    const target = resolve(index, targetId);
    if (targetId !== undefined && target !== undefined) {
      linked.add(targetId);
      walk(target);
    }
    CHILD_LISTS.forEach(([wrapper, item]) => listOf(node, wrapper, item).forEach(walk));
  };
  walk(root);
  return { nodes, linked };
};

/** Throws where an appended node links to nothing, or a group defaults to what it does not hold. */
const checkAppended = (index: SourceIndex, value: unknown, fail: (what: string) => never): void => {
  if (Array.isArray(value)) value.forEach((item) => checkAppended(index, item, fail));
  if (Array.isArray(value) || !isNode(value)) return;
  const targetId = attr(value, 'targetId');
  if (targetId !== undefined && !index.byId.has(targetId)) fail('links to missing ' + targetId);
  const fallback = attr(value, 'defaultSelectionEntryId');
  if (fallback !== undefined && !holds(value, fallback)) fail('holds no entry ' + fallback);
  Object.values(value).forEach((child) => checkAppended(index, child, fail));
};

/** Throws where a patch names an id that is not where the patch needs it. */
const checkPatch = (index: SourceIndex, sheet: XmlNode, fix: GearFix, patch: NodePatch): void => {
  const fail = (what: string): never => {
    throw new Error('gear fix: ' + fix.unit + ': ' + patch.id + ' ' + what);
  };
  if (patch.op === 'append') {
    checkAppended(index, [patch.links ?? [], patch.entries ?? [], patch.groups ?? []], fail);
    return;
  }
  if (patch.op !== 'default' && patch.op !== 'closedWhile') return;
  const { nodes } = reachedFrom(index, sheet);
  if (patch.op === 'default') {
    const node = nodes.get(patch.id);
    if (node === undefined || !holds(node, patch.entryId)) fail('holds no entry ' + patch.entryId);
    return;
  }
  const scope = patch.scope === fix.datasheetId ? sheet : nodes.get(patch.scope);
  if (scope === undefined) fail('has a scope the datasheet does not hold: ' + patch.scope);
  else if (!reachedFrom(index, scope).nodes.has(patch.childId)) {
    fail('closes on an entry its scope does not reach: ' + patch.childId);
  }
};

const canonicalKey = (value: unknown): string => {
  if (Array.isArray(value)) return '[' + value.map(canonicalKey).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return (
      '{' +
      Object.keys(record)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonicalKey(record[key]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(value);
};

const patched = (node: XmlNode, patch: NodePatch): XmlNode => {
  if (patch.op === 'bounds') return withBounds(node, patch.id, patch.min, patch.max);
  if (patch.op === 'default') return { ...node, '@_defaultSelectionEntryId': patch.entryId };
  if (patch.op === 'dropModifiers') {
    const copy = { ...node };
    delete copy.modifiers;
    delete copy.modifierGroups;
    return copy;
  }
  if (patch.op === 'drop') {
    const copy = { ...node };
    const found = new Set<string>();
    CHILD_LISTS.forEach(([wrapper, item]) => {
      const children = listOf(node, wrapper, item);
      const kept = children.filter((child) => {
        const id = attr(child, 'id');
        if (id === undefined || !patch.childIds.includes(id)) return true;
        found.add(id);
        return false;
      });
      if (kept.length !== children.length) copy[wrapper] = { [item]: kept };
    });
    const missing = patch.childIds.filter((id) => !found.has(id));
    if (missing.length > 0) throw new Error(patch.id + ' holds no entry ' + missing.join(', '));
    return copy;
  }
  if (patch.op === 'append') {
    const copy = { ...node };
    if (patch.links !== undefined) {
      const seen = [...listOf(node, 'entryLinks', 'entryLink')];
      for (const item of patch.links) {
        const targetId = attr(item, 'targetId');
        const id = attr(item, 'id');
        if (targetId !== undefined && seen.some((c) => attr(c, 'targetId') === targetId)) {
          throw new Error(patch.id + ' already holds link to ' + targetId);
        }
        if (id !== undefined && seen.some((c) => attr(c, 'id') === id)) {
          throw new Error(patch.id + ' already holds link ' + id);
        }
        if (targetId === undefined && id === undefined) {
          const itemKey = canonicalKey(item);
          if (
            seen.some(
              (c) =>
                attr(c, 'targetId') === undefined &&
                attr(c, 'id') === undefined &&
                canonicalKey(c) === itemKey
            )
          ) {
            throw new Error(patch.id + ' already holds duplicate link ' + itemKey);
          }
        }
        seen.push(item);
      }
      copy.entryLinks = { entryLink: seen };
    }
    if (patch.entries !== undefined) {
      const seen = [...listOf(node, 'selectionEntries', 'selectionEntry')];
      for (const item of patch.entries) {
        const id = attr(item, 'id');
        if (id !== undefined && seen.some((c) => attr(c, 'id') === id)) {
          throw new Error(patch.id + ' already holds entry ' + id);
        }
        seen.push(item);
      }
      copy.selectionEntries = { selectionEntry: seen };
    }
    if (patch.groups !== undefined) {
      const seen = [...listOf(node, 'selectionEntryGroups', 'selectionEntryGroup')];
      for (const item of patch.groups) {
        const id = attr(item, 'id');
        if (id !== undefined && seen.some((c) => attr(c, 'id') === id)) {
          throw new Error(patch.id + ' already holds group ' + id);
        }
        seen.push(item);
      }
      copy.selectionEntryGroups = { selectionEntryGroup: seen };
    }
    return copy;
  }
  const cap = listOf(node, 'constraints', 'constraint').find((c) => attr(c, 'type') === 'max');
  const field = cap === undefined ? undefined : attr(cap, 'id');
  if (field === undefined) throw new Error(patch.id + ' has no maximum to close');
  const closing: XmlNode = {
    '@_type': 'set',
    '@_value': '0',
    '@_field': field,
    ...list('conditions', 'condition', [
      {
        '@_type': 'atLeast',
        '@_value': '1',
        '@_field': 'selections',
        '@_scope': patch.scope,
        '@_childId': patch.childId,
        '@_shared': 'true',
      },
    ]),
  };
  return { ...node, modifiers: { modifier: listOf(node, 'modifiers', 'modifier').concat(closing) } };
};

export const gearFixKey = (fix: GearFix, kind: string, id: string): string => fix.datasheetId + '/' + kind + '/' + id;

/**
 * The datasheet (and the index, where a shared node changes) with the fix's patches applied.
 * Each patch applied is noted in `used`; several patches on one node apply in order.
 */
export const applyGearPatches = (
  index: SourceIndex,
  sheet: XmlNode,
  fix: GearFix | undefined,
  used: Set<string>
): { index: SourceIndex; sheet: XmlNode } => {
  if (fix === undefined) return { index, sheet };
  used.add(fix.datasheetId);
  const patches = fix.patches ?? [];
  const inline = new Set<string>();
  const apply = (node: XmlNode, id: string | undefined): XmlNode =>
    patches
      .map((patch, at) => ({ patch, at }))
      .filter(({ patch }) => patch.id === id)
      .reduce((next, { patch, at }) => {
        used.add(gearFixKey(fix, 'patch', String(at)));
        try {
          return patched(next, patch);
        } catch (error) {
          throw new Error('gear fix: ' + fix.unit + ': ' + (error instanceof Error ? error.message : String(error)));
        }
      }, node);
  const rewrite = (node: XmlNode): XmlNode => {
    const id = attr(node, 'id');
    if (id !== undefined && patches.some((patch) => patch.id === id)) inline.add(id);
    const next = apply(node, id);
    let copy = next;
    CHILD_LISTS.forEach(([wrapper, item]) => {
      const children = listOf(next, wrapper, item);
      const rewritten = children.map(rewrite);
      if (rewritten.every((child, i) => child === children[i])) return;
      const holder = next[wrapper];
      copy = { ...copy, [wrapper]: { ...(isNode(holder) ? holder : {}), [item]: rewritten } };
    });
    return copy;
  };
  const nextSheet = rewrite(sheet);
  // A shared node sits outside the datasheet's own tree: change it in a copy of the index.
  let byId: Map<string, IndexedNode> | undefined;
  // Only one a link of this datasheet leads to: a change anywhere else would never be read.
  patches.forEach((patch) => {
    if (inline.has(patch.id)) return;
    const hit = index.byId.get(patch.id);
    if (hit === undefined) return;
    const current = byId === undefined ? index : { ...index, byId };
    if (!reachedFrom(current, nextSheet).linked.has(patch.id)) return;
    if (byId === undefined) byId = new Map(index.byId);
    byId.set(patch.id, { ...hit, node: apply(hit.node, patch.id) });
    inline.add(patch.id);
  });
  const result = { index: byId === undefined ? index : { ...index, byId }, sheet: nextSheet };
  patches.forEach((patch, at) => {
    if (used.has(gearFixKey(fix, 'patch', String(at)))) checkPatch(result.index, result.sheet, fix, patch);
  });
  return result;
};

/**
 * A locked item's group takes no minimum where its cap is 0: BSData-shaped caps say when the
 * item goes, and the minimum goes with it.
 */
export const openLockedWhereClosed = (group: WargearChoiceGroup): void => {
  const closing = (group.limitModifiers ?? []).filter((m) => m.field === 'max' && m.op === 'set' && m.value === 0);
  if (closing.length === 0) return;
  group.limitModifiers = (group.limitModifiers ?? []).concat(closing.map((m) => ({ ...m, field: 'min' as const })));
};

/** Renames the fix's options and carried items on the built model groups, keeping their ids. */
export const applyGearRenames = (
  modelGroups: Record<string, ModelGroup>,
  fix: GearFix | undefined,
  used: Set<string>
): void => {
  (fix?.renames ?? []).forEach((rename) => {
    const option: WargearOption | undefined = modelGroups[rename.modelGroupId]?.availableOptions.find(
      (o) => o.id === rename.optionId
    );
    if (fix === undefined || option === undefined) return;
    option.description = option.description.replace(option.name ?? '', rename.name);
    option.name = rename.name;
    // Where the option is its group's default, the carried item is the same thing under the same name.
    const { wargearGroups, wargearNames } = modelGroups[rename.modelGroupId];
    const carried = (wargearGroups ?? []).find((w) => (w.defaultOptionIds ?? []).includes(rename.optionId))?.replaces;
    if (carried?.length === 1 && wargearNames?.[carried[0]] !== undefined) wargearNames[carried[0]] = rename.name;
    used.add(gearFixKey(fix, 'rename', rename.modelGroupId + '/' + rename.optionId));
  });
  (fix?.groupRenames ?? []).forEach((rename) => {
    if (fix === undefined || !Object.prototype.hasOwnProperty.call(modelGroups, rename.modelGroupId)) return;
    modelGroups[rename.modelGroupId].name = rename.name;
    used.add(gearFixKey(fix, 'groupRename', rename.modelGroupId));
  });
  (fix?.itemRenames ?? []).forEach((rename) => {
    if (fix === undefined) return;
    const targets =
      rename.modelGroupId === undefined
        ? Object.values(modelGroups)
        : Object.prototype.hasOwnProperty.call(modelGroups, rename.modelGroupId)
          ? [modelGroups[rename.modelGroupId]]
          : [];
    let matched = false;
    targets.forEach((group) => {
      if (group.wargearNames?.[rename.id] === undefined) return;
      group.wargearNames[rename.id] = rename.name;
      matched = true;
    });
    if (matched) used.add(gearFixKey(fix, 'itemRename', (rename.modelGroupId ?? '*') + '/' + rename.id));
  });
};

const notOfferedKey = (entry: NotOfferedOption): string =>
  typeof entry === 'string' ? entry : entry.modelGroupId + '/' + entry.optionId;

const optionMaxKey = (entry: OptionMaxFix): string => (entry.modelGroupId ?? '*') + '/' + entry.optionId;

const countSignature = (counts: readonly LimitCount[]): string => {
  const places = new Set<string>();
  counts.forEach((count) => {
    if (count.kind === 'models') {
      (count.modelGroupIds ?? []).forEach((id) => places.add('m:' + id));
    } else if (count.kind === 'option') {
      count.refs.forEach((r) => places.add('o:' + r.modelGroupId + '/' + r.optionId));
    } else {
      count.refs.forEach((r) => places.add('g:' + r.modelGroupId + '/' + r.groupId));
    }
  });
  return Array.from(places).sort().join('|');
};

const checkLimitTargets = (
  unit: Pick<Unit, 'modelGroups'>,
  fix: GearFix,
  limit: SharedLimit
): void => {
  const groups = unit.modelGroups ?? {};
  limit.count.forEach((count) => {
    if (count.kind === 'models') {
      (count.modelGroupIds ?? []).forEach((id) => {
        if (!Object.prototype.hasOwnProperty.call(groups, id)) {
          throw new Error('gear fix: ' + fix.unit + ': sharedLimit ' + limit.id + ' names missing model group ' + id);
        }
      });
    } else if (count.kind === 'option') {
      count.refs.forEach(({ modelGroupId, optionId }) => {
        const group = Object.prototype.hasOwnProperty.call(groups, modelGroupId) ? groups[modelGroupId] : undefined;
        if (group === undefined || !group.availableOptions.some((o) => o.id === optionId)) {
          throw new Error(
            'gear fix: ' + fix.unit + ': sharedLimit ' + limit.id + ' names missing option ' + modelGroupId + '/' + optionId
          );
        }
      });
    } else {
      count.refs.forEach(({ modelGroupId, groupId }) => {
        const group = Object.prototype.hasOwnProperty.call(groups, modelGroupId) ? groups[modelGroupId] : undefined;
        if (group === undefined || !(group.wargearGroups ?? []).some((g) => g.id === groupId)) {
          throw new Error(
            'gear fix: ' + fix.unit + ': sharedLimit ' + limit.id + ' names missing group ' + modelGroupId + '/' + groupId
          );
        }
      });
    }
  });
};

/** Applies the fix's `notOffered` to the built unit. A cap a rule could raise can't be locked. */
export const applyNotOffered = (
  unit: Pick<Unit, 'modelGroups' | 'weapons'>,
  fix: GearFix | undefined,
  used: Set<string>
): void => {
  if (fix?.notOffered === undefined) return;
  const groupsById = unit.modelGroups ?? {};
  const allGroups = Object.values(groupsById);
  fix.notOffered.options.forEach((entry) => {
    const optionId = typeof entry === 'string' ? entry : entry.optionId;
    const key = notOfferedKey(entry);
    const targets =
      typeof entry === 'string'
        ? allGroups
        : Object.prototype.hasOwnProperty.call(groupsById, entry.modelGroupId)
          ? [groupsById[entry.modelGroupId]]
          : [];
    targets.forEach((group) => {
      const option = group.availableOptions.find((o) => o.id === optionId);
      if (option === undefined) return;
      if ((option.limitModifiers ?? []).some((m) => m.field !== 'min')) {
        throw new Error('gear fix: ' + fix.unit + ': ' + key + ' has a cap a rule changes');
      }
      option.max = 0;
      used.add(gearFixKey(fix, 'notOffered', key));
    });
  });
  (fix.notOffered.weapons ?? []).forEach((weaponId) => {
    const kept = unit.weapons.filter((w) => w.id !== weaponId);
    if (kept.length === unit.weapons.length) return;
    unit.weapons = kept;
    used.add(gearFixKey(fix, 'weapon', weaponId));
  });
};

/** Applies the fix's `optionMax` caps to the built unit, failing loudly on stale or conflicting rows. */
export const applyOptionMax = (
  unit: Pick<Unit, 'modelGroups'>,
  fix: GearFix | undefined,
  used: Set<string>
): void => {
  if (fix?.optionMax === undefined) return;
  const groupsById = unit.modelGroups ?? {};
  const allGroups = Object.values(groupsById);
  fix.optionMax.forEach((entry) => {
    const key = optionMaxKey(entry);
    const targets =
      entry.modelGroupId === undefined
        ? allGroups
        : Object.prototype.hasOwnProperty.call(groupsById, entry.modelGroupId)
          ? [groupsById[entry.modelGroupId]]
          : [];
    let matched = 0;
    targets.forEach((group) => {
      const option = group.availableOptions.find((o) => o.id === entry.optionId);
      if (option === undefined) return;
      if (option.max !== undefined && option.max <= entry.max) {
        throw new Error(
          'gear fix: ' + fix.unit + ': optionMax ' + key + ' already has max ' + String(option.max)
        );
      }
      if ((option.limitModifiers ?? []).some((m) => m.field === 'max')) {
        throw new Error('gear fix: ' + fix.unit + ': optionMax ' + key + ' has a max modifier');
      }
      option.max = entry.max;
      matched += 1;
    });
    if (matched === 0) {
      throw new Error('gear fix: ' + fix.unit + ': optionMax ' + key + ' matches no option');
    }
    used.add(gearFixKey(fix, 'optionMax', key));
  });
};

/** Adds or replaces hand-written `sharedLimits` after `readSharedLimits`, failing loudly when stale. */
export const applyHandLimits = (
  unit: Pick<Unit, 'modelGroups' | 'sharedLimits'>,
  fix: GearFix | undefined,
  used: Set<string>
): void => {
  if (fix?.sharedLimits === undefined || fix.sharedLimits.length === 0) return;
  const list = [...(unit.sharedLimits ?? [])];
  fix.sharedLimits.forEach((entry) => {
    const { replaces, ...limit } = entry;
    checkLimitTargets(unit, fix, limit);
    if (replaces === true) {
      const at = list.findIndex((existing) => existing.id === limit.id);
      if (at === -1) {
        throw new Error('gear fix: ' + fix.unit + ': sharedLimit ' + limit.id + ' replaces no parsed limit');
      }
      list[at] = limit;
    } else {
      const sig = countSignature(limit.count);
      const conflict = list.find((existing) => existing.id === limit.id || countSignature(existing.count) === sig);
      if (conflict !== undefined) {
        throw new Error(
          'gear fix: ' + fix.unit + ': sharedLimit ' + limit.id + ' conflicts with parsed limit ' + conflict.id
        );
      }
      list.push(limit);
    }
    used.add(gearFixKey(fix, 'sharedLimit', limit.id));
  });
  unit.sharedLimits = list;
};

/** Every datasheet and every id of the table that the run never found, as `unit: kind id`. */
export const unusedGearFixes = (fixes: readonly GearFix[], used: ReadonlySet<string>): string[] =>
  fixes.flatMap((fix) => {
    if (!used.has(fix.datasheetId)) return [fix.unit + ': datasheet ' + fix.datasheetId];
    /** Kind, the id in the key, and the words for the message where they differ from it. */
    const expected: [string, string, string?][] = [
      ...(fix.patches ?? []).map((p, at): [string, string, string] => ['patch', String(at), at + ' on ' + p.id]),
      ...(fix.carried ?? []).map((c): [string, string] => ['carried', c.modelId]),
      ...(fix.locked ?? []).map((id): [string, string] => ['locked', id]),
      ...(fix.renames ?? []).map((r): [string, string] => ['rename', r.modelGroupId + '/' + r.optionId]),
      ...(fix.groupRenames ?? []).map((r): [string, string] => ['groupRename', r.modelGroupId]),
      ...(fix.itemRenames ?? []).map((r): [string, string] => ['itemRename', (r.modelGroupId ?? '*') + '/' + r.id]),
      ...(fix.notOffered?.options ?? []).map((opt): [string, string] => ['notOffered', notOfferedKey(opt)]),
      ...(fix.notOffered?.weapons ?? []).map((id): [string, string] => ['weapon', id]),
      ...(fix.optionMax ?? []).map((entry): [string, string] => ['optionMax', optionMaxKey(entry)]),
      ...(fix.sharedLimits ?? []).map((limit): [string, string] => ['sharedLimit', limit.id]),
    ];
    return expected
      .filter(([kind, id]) => !used.has(gearFixKey(fix, kind, id)))
      .map(([kind, id, words]) => fix.unit + ': ' + kind + ' ' + (words ?? id));
  });
