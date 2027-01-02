import type { ArmyEdition } from './army';

/** File format marker for optional browser-local prose overlay Data Packs. */
export const DATAPACK_FORMAT = 'openbattalion-datapack';

/** Current Data Pack JSON schema version. */
export const DATAPACK_SCHEMA_VERSION = 1;

/** Optional prose fields for one detachment stratagem. */
export interface DataPackStratagemText {
  when?: string;
  target?: string;
  effect?: string;
  secondaryEffect?: string;
  restrictions?: string;
}

/** Optional prose fields for one unit datasheet, keyed by ability or bonus name. */
export interface DataPackUnitText {
  abilities?: Record<string, string>;
  detachmentBonuses?: Record<string, string>;
  invulnerableSaveCondition?: string;
}

/** Optional prose fields for one detachment, keyed by rule/enhancement/stratagem id or name. */
export interface DataPackDetachmentText {
  rules?: Record<string, string>;
  enhancements?: Record<string, string>;
  stratagems?: Record<string, DataPackStratagemText>;
}

/** Validated optional browser-local Data Pack (stored in IndexedDB, never in `localStorage`). */
export interface DataPack {
  format: typeof DATAPACK_FORMAT;
  schemaVersion: typeof DATAPACK_SCHEMA_VERSION;
  edition: ArmyEdition;
  label?: string;
  exportedAt?: string;
  units?: Record<string, DataPackUnitText>;
  detachments?: Record<string, DataPackDetachmentText>;
}

/** Compact install summary rendered on Profile without holding full prose records in state. */
export interface DataPackSummary {
  edition: ArmyEdition;
  installed: boolean;
  label?: string;
  exportedAt?: string;
  unitCount: number;
  detachmentCount: number;
}
