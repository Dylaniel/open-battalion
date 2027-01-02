// Output shapes for 11th-edition rules files and reports (FORMAT.md "## Rules files").

import type { CopyPointBracket } from '../unit/points';
import type { Link } from '../unit/links';

export type RulesSource = 'kdc' | 'gdc' | 'wahapedia';

export interface RulesSourceRefs {
  kdc: string | null;
  gdc: string | null;
  wahapedia: string | null;
}

export interface DetachmentRule {
  id: string;
  name: string;
  text: string | null;
  textSource: 'gdc' | 'wahapedia' | null;
}

export interface EnhancementAttachment {
  type: 'leader' | 'support';
  units: Link[];
}

export interface EnhancementWeapon {
  id: string;
  name: string;
  profileGroup?: string;
  range: number | string | null;
  attacks: number | string | null;
  ballisticSkill?: number | string | null;
  weaponSkill?: number | string | null;
  strength: number | string | null;
  armourPenetration: number | string | null;
  damage: number | string | null;
  abilities: string[];
  unresolvedAbilities?: string[];
}

export interface Enhancement {
  id: string;
  officialId: string;
  officialName: string;
  name: string;
  points: number | null;
  upgrade: boolean;
  copies: number;
  attachment?: EnhancementAttachment;
  units: string[];
  unsettledUnits?: string[];
  weapons?: EnhancementWeapon[];
  text: string | null;
  textSource: 'gdc' | 'wahapedia' | null;
  sourceRefs: RulesSourceRefs;
}

export type StratagemTurn = 'your' | 'opponent' | 'either';

export type StratagemPhase = 'command' | 'movement' | 'shooting' | 'charge' | 'fight';

export const PHASE_ORDER: readonly StratagemPhase[] = [
  'command',
  'movement',
  'shooting',
  'charge',
  'fight',
];

export interface Stratagem {
  id: string;
  name: string;
  cpCost: number | null;
  turn: StratagemTurn | null;
  phases: StratagemPhase[] | null;
  when: string | null;
  target: string | null;
  effect: string | null;
  restrictions?: string;
  secondaryEffect?: string;
  secondaryEffectCost?: number;
  textSource: 'gdc' | 'wahapedia' | null;
  sourceRefs: RulesSourceRefs;
}

export interface Detachment {
  id: string;
  officialId: string;
  officialName: string;
  name: string;
  chapter?: string;
  detachmentPoints: number | null;
  forceDispositions: string[];
  uniqueTags: string[];
  rules: DetachmentRule[];
  enhancements: Enhancement[];
  stratagems: Stratagem[];
  sourceRefs: RulesSourceRefs;
}

export interface SharedDetachment {
  officialId: string;
  id: string;
  faction: string;
}

export interface ArmyRule {
  id: string;
  name: string;
  text: string | null;
  textSource: 'gdc' | 'wahapedia' | 'unit' | null;
  unitAbilityIds: string[];
}

export interface AllyPaidWargear {
  id: string;
  officialId: string;
  name: string;
  label: string;
  points: number | null;
}

export interface AllyUnit {
  officialId: string;
  targetFaction: string | null;
  targetId: string | null;
  copyPointTiers?: CopyPointBracket[];
  paidWargear?: AllyPaidWargear[];
}

export interface AllyPointsLimits {
  incursion: number | null;
  strikeForce: number | null;
  onslaught: number | null;
}

export interface Ally {
  id: string;
  name: string;
  sourceFactions: string[];
  detachments: string[];
  units: AllyUnit[];
  pointsLimits?: AllyPointsLimits;
  keywordLimits?: unknown[];
  cannotBeWarlord: boolean;
  cannotTakeEnhancements: boolean;
  exclusive: boolean;
  crossChecked: boolean;
}

export interface CoreRulesFile {
  formatVersion: 1;
  stratagems: Stratagem[];
}

export interface FactionRulesFile {
  formatVersion: 1;
  faction: string;
  name: string;
  armyRules: ArmyRule[];
  detachments: Detachment[];
  sharedDetachments: SharedDetachment[];
  allies: Ally[];
}

export type RulesScope = 'detachment' | 'enhancement' | 'stratagem' | 'army-rule' | 'ally' | 'core';

export type RulesCategory = 'gap' | 'disagreement' | 'note';

export type RulesStatements = Partial<Record<'official' | RulesSource, string>>;

export interface RulesReportItem {
  scope: RulesScope;
  faction: string;
  unit: string;
  unitName: string;
  category: RulesCategory;
  kind: string;
  path: string;
  values?: RulesStatements;
  odd?: string[];
  result?: string | null;
  detail?: string;
  updatePage?: { named: boolean; lines: string[] };
}

export interface RulesReportCounts {
  gap: Record<string, number>;
  disagreement: Record<string, number>;
  note: Record<string, number>;
}

export interface RulesReportData {
  counts: RulesReportCounts;
  detachments: Record<string, number>;
  enhancements: Record<string, number>;
  stratagems: Record<string, number>;
  coreStratagems: number;
  items: RulesReportItem[];
}
