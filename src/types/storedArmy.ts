import type { ArmyEdition, BattleSize, StoredEnhancement } from './army';

/**
 * The stored form of an army (task 6.19, design `designs/6.19-stored-army-references.md`):
 * the army's own choices, with each unit a reference to a datasheet. The datasheet itself
 * (stats, weapons, tiers, options) and every price are looked up from current data when the
 * army is loaded, so none of it is stored. Used by storage (6.19d) and by import and export (6.19e).
 */

/**
 * Version of the `armies-v2` envelope. A higher number on disk is a newer build's data. History: 1
 * and 2 had no wargear; 3 (task 6.9b) adds a unit's `wargear`; 4 (task 9.01) adds an army's
 * optional `note` (called `source` until 22.30); 5 (task 15.10) trims what repeats: a unit's
 * `roster` is left out when it is the army's own, `selectedOptions` when empty, and new unit ids
 * are short. Versions 1–4 read as they are (there is no conversion step: every field 5 leaves out
 * is optional on read); the next save/export writes 5, so an older build refuses it instead of
 * dropping units with no `roster`; 6 (task 11.02) adds an army's `edition`. An army with none is
 * 10th edition, so versions 1–5 read as they are too, and an older build refuses 6 instead of
 * reading an 11th army as 10th; 7 (task 21.22) adds a unit's `unitWargear` (unit-level gear and
 * allegiance picks beyond defaults). Versions 1–6 read as they are (with `unitWargear` undefined),
 * and the next save/export writes 7; 8 (task 28.51) adds an army's optional `detachments` and
 * `battleSize` for 11th edition. Versions 1–7 read as they are (with both omitted on 10th; an 11th
 * army with a non-empty `detachment` and no `detachments` derives `[detachment]`), and an older
 * build refuses 8 instead of dropping extra detachments; 9 (task 28.52) adds a unit's optional
 * `enhancement` (`{ detachment, id, name }`, no price or prose). Versions 1–8 read as they are,
 * and an older build refuses 9 instead of dropping assigned enhancements; 10 (task 28.53) adds a
 * unit's optional `attachedToUnitId` (target instance id string only, never datasheet attachment
 * fields). Versions 1–9 read as they are, and an older build refuses 10 instead of dropping
 * attachments.
 */
export const ARMIES_SCHEMA_VERSION = 10;

/** The `localStorage` key of the saved armies, in the reference format. */
export const ARMIES_V2_KEY = 'armies-v2';

export interface StoredUnit {
  /**
   * `Unit.id` on an army unit: unique within the army, and nothing more (8 letters and digits for
   * a new unit; units saved before version 5 keep their longer ids).
   */
  instanceId: string;
  /** The datasheet's id inside its roster, e.g. `intercessor-squad`. */
  datasheetId: string;
  /**
   * The roster to load: the unit's `faction` when added (`Blood Angels`, `Orks`, ...), in the
   * army's edition. Left out when it is the army's own; read it with `withRoster`
   * (`storedArmyHydration.ts`), never directly.
   */
  roster?: string;
  /** Readable label; shown if the datasheet is missing, and used to re-find a unit whose id changed. */
  name: string;
  /** Model group id -> model count. */
  composition?: Record<string, number>;
  /**
   * Left out when none is selected. An id the datasheet no longer has is dropped at load (the
   * option resets to its default).
   */
  selectedOptions?: string[];
  /**
   * Wargear chosen beyond the defaults (task 6.9b): ModelGroup id -> option id -> count, whole
   * numbers of at least 1. Defaults are never stored. An id the datasheet no longer has is dropped at
   * load (the choice goes back to the default, or to unpicked).
   */
  wargear?: Record<string, Record<string, number>>;
  /**
   * Unit-level wargear/keyword picks beyond defaults (task 21.22): option id -> count >= 1.
   * Defaults are never stored. An id the datasheet no longer has is dropped at load.
   */
  unitWargear?: Record<string, number>;
  /** The count of a unit with no `modelGroups`; stored only when defined and not 1. */
  quantity?: number;
  /** Stored only when true. */
  isWarlord?: true;
  /** Since version 9 (11th edition): assigned enhancement reference (no price or prose). */
  enhancement?: StoredEnhancement;
  /** Since version 10 (11th edition): instance id of the Bodyguard unit attached to. */
  attachedToUnitId?: string;
}

export interface StoredArmy {
  /** The stable army id (task 6.19b). */
  id: string;
  armyName: string;
  /** Since version 6. A stored army without it is read as 10th. */
  edition: ArmyEdition;
  faction: string;
  subFaction?: string;
  detachment: string;
  /** Since version 8 (11th edition only): selected detachments in order. Omitted on 10th. */
  detachments?: string[];
  /** Since version 8 (11th edition only): battle size preset. Omitted on 10th. */
  battleSize?: BattleSize;
  /** Optional plain-text note; omitted when blank. */
  note?: string;
  points: number;
  characters: StoredUnit[];
  battleline: StoredUnit[];
  dedicatedTransports: StoredUnit[];
  otherDatasheets: StoredUnit[];
  alliedUnits: StoredUnit[];
}

export interface StoredArmiesEnvelope {
  schemaVersion: number;
  armies: StoredArmy[];
}
