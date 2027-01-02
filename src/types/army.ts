import type { ItemEffect } from './itemEffect';

export type GamePhase = 'Command' | 'Movement' | 'Shooting' | 'Charge' | 'Fight';

export interface DetachmentBonus {
  validationKeys: string[];
  name: string;
  /** The bonus text: present in the private full library, omitted in the public prose-free data. */
  description?: string;
  phase: GamePhase[];
}

/** Which allied force a datasheet belongs to (`Unit.allyGroup`). */
export type AllyGroup = 'titan' | 'unaligned';

/** The Warhammer 40,000 edition an army is built for. */
export type ArmyEdition = '10th' | '11th';

/** The matched-play battle size preset for 11th-edition armies. */
export type BattleSize = 'incursion' | 'strike-force' | 'custom';

/** Minimal stored reference to an assigned 11th-edition enhancement (no price or prose). */
export interface StoredEnhancement {
  detachment: string;
  id: string;
  name: string;
}

/** Hydrated in-memory enhancement attached to a unit (resolved from detachment metadata). */
export interface UnitEnhancement extends StoredEnhancement {
  points: number;
  upgrade?: boolean;
  grantsLeader?: readonly string[];
}

/** Metadata for one enhancement (or `(Upgrade)`) offered by an 11th-edition detachment. */
export interface DetachmentEnhancementMeta {
  id: string;
  name: string;
  points: number;
  upgrade?: boolean;
  copies?: number;
  eligibleUnitIds?: readonly string[];
  grantsLeader?: readonly string[];
  description?: string;
}

/** Metadata for one rule offered by an 11th-edition detachment. */
export interface DetachmentRuleMeta {
  id: string;
  name: string;
  description?: string;
  phase?: GamePhase[];
}

/** Metadata for one stratagem offered by an 11th-edition detachment. */
export interface DetachmentStratagemMeta {
  id: string;
  name: string;
  cp: number | null;
  turn?: 'either' | 'yours' | 'opponent';
  phase?: GamePhase[];
  when?: string;
  target?: string;
  effect?: string;
  secondaryEffect?: string;
  restrictions?: string;
}

/** Metadata for one 11th-edition detachment (DP cost, Force Dispositions, UNIQUE tags, enhancements). */
export interface DetachmentMeta {
  id: string;
  name: string;
  dpCost: number;
  forceDispositions: readonly string[];
  uniqueTags: readonly string[];
  enhancements: readonly DetachmentEnhancementMeta[];
  rules?: readonly DetachmentRuleMeta[];
  stratagems?: readonly DetachmentStratagemMeta[];
}

export interface Army {
  id: string; // stable, unique within the list; set on create, import and load (see `armyId.ts`)
  armyName: string;
  edition: ArmyEdition; // set on create; an edit never changes it
  faction: string;
  subFaction?: string; // e.g. 'Blood Angels' under 'Space Marines'
  detachment: string;
  /** 11th edition only: selected detachments in order (primary synced to `detachment`). Omitted on 10th. */
  detachments?: string[];
  /** 11th edition only: battle size preset driving DP, enhancement and copy limits. Omitted on 10th. */
  battleSize?: BattleSize;
  /** Optional plain-text note; omitted when blank. */
  note?: string;
  points: number;
  characters: Unit[]; // HQ units
  battleline: Unit[]; // TROOPS units
  dedicatedTransports: Unit[]; // DEDICATED_TRANSPORT units
  otherDatasheets: Unit[]; // ELITES and other units
  alliedUnits: Unit[]; // Allied units
}

/**
 * One characteristic of a statline or weapon: a number, a printed text ('20+', 'D6+1', '-' for
 * "does not apply"), or null when the sources don't settle it (unknown). 11th-edition rolls are
 * numbers without the '+'. Shown with `formatCharacteristic` (src/utils/characteristics.ts).
 */
export type Characteristic = number | string | null;

/**
 * A rule of a unit. `description` is the verbatim rule text in the private full library and is
 * omitted in the public prose-free data, which keeps the name and an optional `phase`. Read it
 * through `abilityParts` (src/utils/abilityDisplay.ts) so a rule without text prints no `Name:`.
 */
export interface Ability {
  name: string;
  description?: string;
  phase?: GamePhase[];
  /** Optional heading for selectable abilities printed as a "choose one" section. */
  group?: string;
}

interface UnitStats {
  movement: Characteristic;
  toughness: Characteristic;
  save: Characteristic; // 10th data: "3+"; 11th data: the plain number of the roll
  wounds: Characteristic;
  leadership: Characteristic; // 10th data: "7+"; 11th data: the plain number of the roll
  objectiveControl: Characteristic;
  /** 11th: the invulnerable save roll. Absent (or '-') when there is none; null when unknown. */
  invulnerableSave?: Characteristic;
  /** 11th: when the invulnerable save applies, as printed. Absent when it always does. */
  invulnerableSaveCondition?: string;
  /** 10th: the save holds only against these attacks. */
  invulnerableSaveAgainst?: 'ranged' | 'melee';
  /** 10th: a better roll against one kind of attack; with `invulnerableSaveBetterAgainst`, or neither. */
  invulnerableSaveBetter?: string;
  invulnerableSaveBetterAgainst?: 'melee' | 'psychic';
  /** 10th: the unit's ability (an item) that limits the save. */
  invulnerableSaveSee?: string;
}

/** The invulnerable save of one statline as the 10th data holds it. */
export type InvulnerableSaveFields = {
  invulnerableSave: string;
} & Pick<
  UnitStats,
  | 'invulnerableSaveAgainst'
  | 'invulnerableSaveBetter'
  | 'invulnerableSaveBetterAgainst'
  | 'invulnerableSaveSee'
>;

interface UnitOption {
  id: string;
  name: string;
  points: number;
}

interface Weapon {
  id: string;
  name: string;
  /** 10th data only: a weapon without it is read as 11th data (profiles grouped by `profileGroup`). */
  type?: 'Pistol' | 'Assault' | 'Rapid Fire' | 'Heavy' | 'Melee' | 'Grenade';
  /** 11th: the name shared by the profiles of one weapon, e.g. "Glaive" for "Glaive - Strike". */
  profileGroup?: string;
  range: Characteristic; // A distance, or 'Melee'
  attacks: Characteristic; // Can be "D6", "2D6", etc.
  ballisticSkill?: Characteristic; // For ranged weapons; 11th omits it when there is no roll to hit
  weaponSkill?: Characteristic; // For melee weapons
  strength: Characteristic;
  armourPenetration: Characteristic;
  damage: Characteristic; // Can be "D3", "D6", etc.
  abilities: string[]; // Ability tags, e.g. "Rapid Fire 1"
  detachmentBonuses?: DetachmentBonus[];
}

type UnitRole =
  | 'HQ'
  | 'TROOPS'
  | 'ELITES'
  | 'FAST_ATTACK'
  | 'HEAVY_SUPPORT'
  | 'FLYER'
  | 'DEDICATED_TRANSPORT';

/**
 * What a limit rule counts (task 6.9c). Ids are the unit's own: ModelGroup ids (the keys of
 * `modelGroups`), WargearChoiceGroup ids and WargearOption ids, which are unique within a
 * ModelGroup. Counts come from the unit's state: the model count per ModelGroup and, per
 * ModelGroup, how many models took each option (see `src/utils/wargearLimits.ts`).
 */
export type LimitCount =
  /** Models in the unit: the listed ModelGroups, or all of them when `modelGroupIds` is absent. */
  | { kind: 'models'; modelGroupIds?: string[] }
  /** Models that took the option, summed over the refs (the same item in several ModelGroups). */
  | { kind: 'option'; refs: { modelGroupId: string; optionId: string }[] }
  /** Picks made in the choice group: the sum of its options' counts. */
  | { kind: 'group'; refs: { modelGroupId: string; groupId: string }[] };

/** One comparison of a count with a number. */
export interface LimitTest {
  count: LimitCount;
  op: 'atLeast' | 'atMost' | 'greaterThan' | 'lessThan' | 'equalTo' | 'notEqualTo';
  value: number;
}

/** A condition: one test, or tests combined with AND (`all`) or OR (`any`). */
export type LimitWhen = LimitTest | { all: LimitWhen[] } | { any: LimitWhen[] };

/**
 * A BSData modifier that changes a limit of the entry it sits on, read from the source (task 6.9c).
 * Applied in array order to the limit's base value: `set` replaces it, `add` adds `value`
 * (negative for a BSData decrement), times the `perCount` count when present. Skipped when `when`
 * is false; absent `when` means always. Evaluate with `effectiveLimit` (src/utils/wargearLimits.ts).
 */
export interface LimitModifier {
  /**
   * Which limit it changes: `min` / `max` of the owner (a ModelGroup's `minQuantity` /
   * `maxQuantity`, a choice group's `min` / `max`, an option's own `min` (base 0 when absent) /
   * `max`), or `unitMax` (an option's cap across the whole unit).
   */
  field: 'min' | 'max' | 'unitMax';
  op: 'set' | 'add';
  value: number;
  when?: LimitWhen;
  /** `add` only: `value` is added once per counted selection (a BSData `repeat` with step 1). */
  perCount?: LimitCount;
}

/**
 * A limit over several model groups or options together (task 21.11): the `count` entries are
 * summed (a ref listed twice counts twice) and held between `min` and `max`, after the
 * `limitModifiers` for those two fields. Judged by `src/utils/sharedLimits.ts`.
 */
export interface SharedLimit {
  /** Unique within the unit. */
  id: string;
  /** Item or model names only, never rules text. */
  name: string;
  count: LimitCount[];
  min?: number;
  max?: number;
  limitModifiers?: LimitModifier[];
}

/**
 * What a pick of a [Crucible] character does to its datasheet (task 20.20). Read only by
 * `resolveUnit` and `describePickChanges` (src/utils/resolveUnit.ts); it never decides what can
 * be picked (`limitModifiers` do that).
 */
export interface PickEffect {
  /** Added to the unit's abilities; one with the same name replaces it (the sheet's "Leader"). */
  abilities?: Ability[];
  /** Names of the unit's abilities the pick takes away, before `abilities` are added. */
  removeAbilities?: string[];
  /** Characteristics the pick replaces (invulnerable save included), applied first. */
  set?: Partial<Omit<UnitStats, keyof Omit<InvulnerableSaveFields, 'invulnerableSave'>>>;
  /** Characteristics the pick raises, applied after every `set`. */
  add?: Partial<Record<'movement' | 'toughness' | 'wounds', number>>;
  /** Weapon profiles (`Unit.weapons` ids) the pick puts on the sheet. */
  weaponIds?: string[];
  /** Shown only. */
  keywords?: { add?: string[]; remove?: string[] };
}

/** A price for every copy of a weapon beyond the free ones (task 20.20). */
export interface WeaponStep {
  /** Choice groups of the ModelGroup whose copies count. Priced items in them are not counted. */
  groupIds: string[];
  free: number;
  points: number; // each copy beyond `free`, per model
}

/** What the held picks of a [Crucible] character changed, for the stats card (`describePickChanges`). */
export interface PickChanges {
  /** Characteristics that differ from the datasheet's on some statline. */
  characteristics: (keyof UnitStats)[];
  /** Names of the held picks that change one of them, in data order, each once. */
  changedBy: string[];
  keywordsGained: string[];
  keywordsLost: string[];
}

/** One statline of the stats card; no `label` when it stands for the whole unit. */
export interface Statline {
  key: string;
  label?: string;
  stats: UnitStats;
}

/**
 * A single wargear swap/addition available to a specific ModelGroup.
 */
export interface WargearOption {
  id: string;
  description: string; // e.g., "Replace bolt rifle with power fist"
  exclusiveWith?: string[]; // Prevents conflicting selections
  name?: string; // Display name of the item chosen, e.g. "Combi-weapon" (always set on generated options)
  groupId?: string; // id of the WargearChoiceGroup (in the same ModelGroup.wargearGroups) this option belongs to
  max?: number; // Cap on this one option when tighter than its group's (only set inside pick-N groups), and whenever a BSData modifier changes the option's own max (then it is that constraint's base value, so `limitModifiers` can add to it). 0 with no modifier that raises it: not offered; a pick held from before stays and is warned about
  unitMax?: number; // BSData's plain `max` with scope="unit" (or the unit's own id): most copies of this option across the whole unit, whatever the per-model group max. This is the base value: `limitModifiers` may raise or lower it with the model count or other choices (evaluate with `effectiveLimit`). Absent when BSData sets none. Roster-, model- and other-entry-scoped caps are not expressed (see src/data/README.md)
  limitModifiers?: LimitModifier[]; // Modifiers of this option's `min` / `max` / `unitMax`; omitted when none
  effect?: PickEffect; // [Crucible] picks only: what holding it does to the datasheet
  armyMax?: number; // Most copies of this item, by name, in one army
}

/**
 * One BSData selection slot of a model: a pick-one / pick-N group ("Weapon 1",
 * "Replace Pistol"), or a single optional addition (a group of exactly one
 * option). Two slots that offer the same weapon (Chimera hull and turret) are
 * two separate groups.
 */
export interface WargearChoiceGroup {
  id: string; // unique within the ModelGroup
  name: string; // BSData group name, or the item's name for a one-option group
  min: number; // selections required per model (0 if none)
  max: number | null; // selections allowed per model; null = no cap; 0 = not selectable unless a BSData modifier enables it (see `limitModifiers`)
  defaultOptionIds: string[]; // options selected by default, one copy per listing (an id listed twice is two copies): BSData's default entry, any entry with `defaultAmount` >= 1, or the printed start (`scripts/bsdata/startingLoadouts.ts`); [] when none is known (BSData names no valid default: a dangling or foreign id, or "none")
  replaces?: string[]; // equippedWargear ids this group's default option(s) stand in for; set whenever the group has a known default, including a group with one option (a counter)
  perModels?: number; // when set, `max` applies once per this many models in the unit
  limitModifiers?: LimitModifier[]; // Modifiers of this group's `min` / `max`; omitted when none
  /** Unit-level choice kind (`keyword` e.g. Allegiance; omitted or `gear` for equipment). */
  choiceKind?: 'gear' | 'keyword';
  /** Parent option id in the same ModelGroup when this group is nested inside a bundle option (task 21.23). */
  parentOptionId?: string;
  /**
   * Options a new model starts with, one copy each, as ordinary stored picks the user can take off
   * (task 21.24, `startingWargear`). Such a group has no `defaultOptionIds` and no `replaces`, and
   * the item is not in `equippedWargear`.
   */
  startOptionIds?: string[];
}

/**
 * One distinct model type within a Unit (e.g. "Infernus Sergeant" vs
 * "Infernus Marine"). A Unit is composed of one or more ModelGroups.
 */
export interface ModelGroup {
  id: string; // kebab-case, unique within the unit, e.g. "infernus-sergeant"
  name: string; // e.g., "Infernus Sergeant"
  category: 'leader' | 'follower'; // Explicitly distinguishes leader vs base minis
  stats: UnitStats;
  minQuantity: number; // e.g., 1 (for sergeant) or 4 (for base marines)
  maxQuantity: number; // e.g., 1 (for sergeant) or 9 (for base marines)
  availableOptions: WargearOption[]; // Wargear options specific to this model type; [] valid, never omit
  equippedWargear: string[]; // Selected loadout IDs for this group; [] valid, never omit
  wargearGroups?: WargearChoiceGroup[]; // Choice slots behind availableOptions; omitted when there are none
  wargearNames?: Record<string, string>; // equippedWargear id -> display name; omitted when nothing is equipped
  equippedCounts?: Record<string, number>; // Copies per model of an equippedWargear id, only where 2 or more (task 21.24)
  limitModifiers?: LimitModifier[]; // Modifiers of `minQuantity` / `maxQuantity` (field min / max), e.g. one more special weapon at 10 models; omitted when none
  /**
   * The model type this group belongs to (task 8.02). BSData builds one ModelGroup per loadout
   * entry ("Sternguard Veteran w/ Bolt Rifle", "... w/ Special Weapon"); the groups that are one
   * model on the printed datasheet share a `typeId`. Unique per type within the unit (a slug of
   * `typeName`, suffixed `-2` on a clash) and identical for every member of the type. Set by the
   * parser on every group of the generated data; absent on fixtures and old data, which a reader
   * treats as "each group is its own type". Not related to BSData's profile attribute `typeName`.
   */
  typeId?: string;
  /** Display name of the model type, the same for every member ("Sternguard Veteran"). See `typeId`. */
  typeName?: string;
  weaponStep?: WeaponStep; // [Crucible] only: the price of weapons beyond the free ones
  itemEffects?: ItemEffect[]; // What items this group can hold change on the statline
}

/**
 * The one step from a datasheet's standard squad to its smaller make-up (`Unit.modelSwap`, task
 * 21.97): the models of `out` leave and those of `in` take their place. No single model's "-"
 * reaches the smaller squad, so a header click takes the whole step (`typeWargear.ts`).
 */
export interface ModelSwap {
  out: Record<string, number>; // ModelGroup id to the models that leave
  in: Record<string, number>; // ModelGroup id to the models that come in
}

/**
 * A valid combination of ModelGroup counts and the total points cost for
 * that exact configuration. Points in 10th edition are strictly tier-based
 * by total composition, never computed per-model.
 */
export interface UnitPointTier {
  composition: Record<string, number> | null; // Maps modelGroup id to count; null when 11th tier composition is unresolved
  points: number; // Total points for this exact configuration
}

/**
 * The price table for some of the copies of a datasheet in one army (11th edition): the price can
 * depend on whether this is the 1st, 2nd, ... unit of its kind.
 */
export interface CopyPointBracket {
  minCopy: number; // First copy the table prices, counted from 1
  maxCopy?: number; // Last copy it prices; absent when it has no upper end ("2nd +")
  pointTiers: UnitPointTier[];
}

/** A unit that a Leader or Support unit can join (11th edition). */
export interface AttachTarget {
  name: string; // As printed
  targetId: string | null; // Datasheet id in its own faction; null when the name matched no unit
  targetFaction: string | null; // The faction of that datasheet; null with `targetId`
}

/** Keyword-count cap for an 11th-edition allied force (`warhammerEditionData/11th/rules/*.json`). */
export interface AlliedKeywordLimit {
  keyword: string;
  battle_size: string;
  max_count: number;
  exemptions?: readonly {
    donor_keywords: readonly string[];
    receiver_keywords: readonly string[];
  }[];
}

/** One unit entry in an 11th-edition allied rule (`warhammerEditionData/11th/rules/*.json`). */
export interface AlliedUnitRef {
  officialId?: string;
  targetFaction: string;
  targetId: string;
  copyPointTiers?: CopyPointBracket[];
  paidWargear?: readonly unknown[];
}

/** Metadata for one 11th-edition allied option (`warhammerEditionData/11th/rules/*.json`). */
export interface AlliedOption {
  id: string;
  name: string;
  sourceFactions: readonly string[];
  detachments: readonly string[];
  units: readonly AlliedUnitRef[];
  keywordLimits?: readonly AlliedKeywordLimit[];
  cannotBeWarlord: boolean;
  cannotTakeEnhancements: boolean;
  exclusive: boolean;
  crossChecked?: boolean;
}

/** The capacity that holds while a model carries one option (`Unit.transportCapacityWith`). */
export interface LoadoutCapacity {
  modelGroupId: string;
  optionId: string;
  capacity: number;
}

/**
 * A statline the datasheet prints for something that is not one of the unit's models (a pilot, a
 * model added during play). It never counts: no model, points, limits or wargear.
 */
export interface ExtraProfile {
  name: string;
  stats: UnitStats;
  weapons?: Weapon[];
}

interface Unit {
  id: string;
  name: string;
  faction: string;
  role: UnitRole;
  basePoints: number; // Price of a unit with no `modelGroups`
  /** The statline shown for a unit with no `modelGroups`; a unit with them uses each group's `stats`. */
  stats: UnitStats;
  options: UnitOption[];
  weapons: Weapon[];
  abilities: (string | Ability)[];
  detachmentBonuses?: DetachmentBonus[];
  selectedOptions?: string[]; // Array of selected option IDs (for army units)
  totalPoints?: number; // Tier or base points + paid wargear + selected options (for army units)
  quantity?: number; // The single counter of a unit with no `modelGroups`
  composition?: Record<string, number>; // Army units: model count per ModelGroup id
  isWarlord?: boolean; // Indicates if this unit is the army's Warlord (for army units)
  /**
   * Army units only (task 6.9b): the wargear the user chose beyond the defaults, per ModelGroup id,
   * per option id, how many models took the option. Omitted when empty; zero counts are not kept.
   * Defaults are derived from the datasheet and the model counts, never stored (see
   * `src/utils/wargearSelection.ts`).
   */
  wargear?: Record<string, Record<string, number>>;
  /**
   * Unit-level wargear choice slots and options (task 21.22): datasheet only, never stored.
   * `min`/`max` on `unitWargearGroups` and `max` on `unitWargearOptions` are per unit.
   */
  unitWargearGroups?: WargearChoiceGroup[];
  unitWargearOptions?: WargearOption[];
  itemEffects?: ItemEffect[]; // Of unit-level gear: `unitWargearOptions` ids, whole unit
  /**
   * Army units only (task 21.22): unit-level wargear/keyword picks beyond defaults, optionId ->
   * whole count >= 1. Omitted when empty; zero counts are not kept.
   */
  unitWargear?: Record<string, number>;
  /**
   * Army units only (task 6.19a): the catalogue datasheet id this unit was created from. `id`
   * is replaced by a fresh instance id when a unit joins an army, so this keeps the original.
   * Absent on catalogue datasheets.
   */
  datasheetId?: string;
  /**
   * Army units only (task 6.19a): the roster the datasheet came from (the `faction` the loader
   * stamped on it). Always set in memory; the stored form leaves it out when it is the army's own.
   */
  roster?: string;
  /**
   * Army units only (task 6.19c): set on a stand-in for a unit whose datasheet could not be found
   * (its roster loaded but no unit matched, or the roster failed to load). It has no stats or
   * price (0 points) and keeps the stored choices, so saving it gives back the stored record.
   */
  missingDatasheet?: true;
  /**
   * Datasheet only, never stored or exported: a [Crucible] character, whose statline, abilities
   * and weapons follow its picks (`resolveUnit`, task 20.20).
   */
  crucible?: boolean;
  /**
   * Datasheet only, never stored or exported: a model that only appears during a game (a spore
   * mine another unit launches), or a datasheet print does not give. The unit picker leaves it
   * out; a roster keeps it, so a saved army holding one still loads.
   */
  inPlayOnly?: boolean;
  /**
   * Datasheet only, never stored or exported: a unit of another force that this army may take, a
   * Titan or an Unaligned unit. The picker offers it under Allied Units, it is never the Warlord
   * and the edition's `allyRules` limit it (`utils/allyLimits.ts`).
   */
  allyGroup?: AllyGroup;
  /** Limits over several model groups or options together (task 21.11). */
  sharedLimits?: SharedLimit[];
  /** Datasheet only: the number of the datasheet's Transport box. */
  transportCapacity?: number;
  /** Datasheet only: set where that number counts whole units; every other counts models. */
  transportCountsUnits?: boolean;
  /** Datasheet only: the capacity in its place while the option is held (`src/utils/unitNumbers.ts`). */
  transportCapacityWith?: LoadoutCapacity;
  /** Datasheet only: how many Orders the unit can issue. */
  orders?: number;
  /** Datasheet only: further statlines the datasheet prints (task 21.33). */
  extraProfiles?: ExtraProfile[];

  // --- Task 6.4 schema: per-model-group composition ---
  modelGroups?: Record<string, ModelGroup>; // Distinct model types making up this unit, keyed by ModelGroup id
  pointTiers?: UnitPointTier[]; // Valid ModelGroup-count combinations and their total points
  /**
   * Datasheet only, never stored: the price depends on how many models of each type the unit has,
   * not on its size. A tier then holds "up to this many of each type" (`resolveModelGroupPoints`).
   */
  pointsByType?: true;
  /** Datasheet only, never stored: the unit's second make-up, one step from the standard one. */
  modelSwap?: ModelSwap;

  // --- 11th edition datasheet fields (from the data, never stored) ---
  copyPointTiers?: CopyPointBracket[]; // Prices that depend on which copy the unit is
  wargearPoints?: Record<string, number>; // Price per copy of a paid item, by item key; every copy carried is charged
  isLeader?: boolean; // Datasheet flag for 11th Leader attachment role
  isSupport?: boolean; // Datasheet flag for 11th Support attachment role
  leaderTargets?: AttachTarget[]; // Units this one can join as their Leader
  supportTargets?: AttachTarget[]; // Units this one can join as their Support
  alliedPoints?: number; // Alternate points cost when taken as an allied unit (e.g. IMPERIUM requisition)
  alliedRule?: string; // Allied rule id/name granting access to this unit
  cannotBeWarlord?: boolean; // Allied rule flag forbidding Warlord designation
  cannotTakeEnhancements?: boolean; // Allied rule flag forbidding enhancements
  isLegends?: boolean; // A Legends datasheet
  isEpicHero?: boolean; // Datasheet flag for 11th copy/enhancement limits
  keywords?: readonly string[]; // Optional unit keywords (e.g. CHARACTER, EPIC HERO)
  factionKeywords?: readonly string[]; // Optional faction keywords for Army Faction check
  unresolvedAbilities?: string[]; // 11th: ability names the sources could not settle
  unresolvedKeywords?: string[]; // 11th: keywords the sources could not settle
  unresolvedFactionKeywords?: string[]; // 11th: faction keywords the sources could not settle
  /** Army units only (11th): assigned enhancement; stored as `StoredEnhancement` (no price/prose). */
  enhancement?: UnitEnhancement;
  /** Army units only (11th): instance id of the Bodyguard this Leader/Support is attached to. */
  attachedToUnitId?: string;
}

export type { Unit, UnitRole, UnitStats, UnitOption, Weapon };
