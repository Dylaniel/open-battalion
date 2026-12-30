import type { Army, ArmyEdition, Unit } from '../types/army';
import type { ArmyCompositionWarning } from '../utils/armyCompositionWarnings';
import type { ChapterOverlay } from './chapterOverlays';

/** Loads one faction file (a module or its parsed JSON) by file slug, e.g. `t-au-empire`. */
export type FileImporter = (slug: string) => Promise<unknown>;

/** How many units of one datasheet an army may hold. */
export interface CopyLimits {
  readonly datasheet: number;
  readonly battlelineOrTransport: number;
  /** An Epic Hero, or a datasheet that allows only one of itself. */
  readonly unique: number;
  /** Names of the datasheets held to `unique`. */
  readonly uniqueNames: readonly string[];
  /** Groups of names that count as one datasheet. */
  readonly sameNames: readonly (readonly string[])[];
  /** While `warlord` is the army's Warlord, `datasheets` are Battleline. */
  readonly warlordBattleline: readonly {
    readonly warlord: string;
    readonly datasheets: readonly string[];
  }[];
}

/** Which units must be the Warlord, can't be, or keep others out. Names are datasheet names. */
export interface ArmyRules {
  readonly mustBeWarlord: readonly string[];
  readonly neverWarlord: readonly string[];
  /** Bars that hold only in one army faction (`Army.faction`). */
  readonly neverWarlordIn: Readonly<Record<string, readonly string[]>>;
  /** `neverWarlord` names a detachment lets be Warlord, by army faction, then detachment. */
  readonly warlordBarLiftedBy: Readonly<
    Record<string, Readonly<Record<string, readonly string[]>>>
  >;
  /** No unit of `units` may be in an army with any unit of `excludes`. */
  readonly exclusions: readonly {
    readonly units: readonly string[];
    readonly excludes: readonly string[];
  }[];
}

/** What an army may take of other forces (`Unit.allyGroup`), judged by `utils/allyLimits.ts`. */
export interface AllyRules {
  /**
   * The most points of Unaligned Forces by the army's points limit: the first row that holds it,
   * rows in ascending order.
   */
  readonly unalignedPointsCaps: readonly {
    readonly armyPointsUpTo: number;
    readonly points: number;
  }[];
  /** The most Titans. No Titan may be beside an Unaligned unit either. */
  readonly titans: number;
}

/**
 * Everything that differs between Warhammer 40,000 editions. An edition with no data has empty
 * tables; it never borrows another edition's.
 */
export interface EditionDefinition {
  readonly id: ArmyEdition;
  /** e.g. '10th' */
  readonly shortLabel: string;
  /** e.g. '10th Ed' */
  readonly pillLabel: string;
  /** Appended to a roster name in a message, so two editions' rosters can be told apart. */
  readonly rosterNameSuffix: string;
  /** Whether the user can choose this edition. */
  readonly selectable: boolean;
  /** Top-level faction names (chapters are sub-factions). */
  readonly factions: readonly string[];
  /** Parent faction -> its sub-factions. */
  readonly subFactions: Readonly<Record<string, string[]>>;
  /** Faction or sub-faction -> its own detachments. */
  readonly detachments: Readonly<Record<string, string[]>>;
  /** Chapter -> the base roster it imports. */
  readonly chapterOverlays: Readonly<Record<string, ChapterOverlay>>;
  readonly importFactionFile: FileImporter;
  /** Units added to every roster. */
  readonly genericUnits: Unit[];
  /** Null while the edition's limits aren't in the app: no copy is then refused. */
  readonly copyLimits: CopyLimits | null;
  /** Null while the edition's rules aren't in the app: nothing is then refused or marked. */
  readonly armyRules: ArmyRules | null;
  /** Null while the edition's ally limits aren't in the app: nothing is then refused or warned. */
  readonly allyRules: AllyRules | null;
  readonly calculateArmyPoints: (army: Army) => number;
  readonly getCompositionWarnings: (army: Army) => ArmyCompositionWarning[];
}
