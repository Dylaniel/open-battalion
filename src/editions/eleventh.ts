/**
 * Warhammer 40,000 11th edition: hydrated from the tracked prose-free public export under
 * `src/data/public/11th/`. Shares no faction tables, overlays or importers with 10th edition.
 */
import rules11eJson from '@openbattalion-data/11th/rules.json';
import type { AlliedOption, Army, DetachmentMeta } from '../types/army';
import { get11thCompositionWarnings } from '../utils/armyCompositionWarnings11e';
import { calculateScaledArmyPoints } from '../utils/armyPricing';
import type { ChapterOverlay } from './chapterOverlays';
import type { EditionDefinition, FileImporter } from './types';

interface Rules11eShape {
  factions: readonly string[];
  subFactions: Readonly<Record<string, string[]>>;
  detachments: Readonly<Record<string, string[]>>;
  detachmentMeta: Readonly<Record<string, readonly DetachmentMeta[]>>;
  allyOptions11e?: Readonly<Record<string, readonly AlliedOption[]>>;
  armyFactionKeywords?: Readonly<Record<string, readonly string[]>>;
  chapterOverlays?: Readonly<Record<string, ChapterOverlay>>;
}

const rules11e = rules11eJson as unknown as Rules11eShape;

const has = (record: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

/**
 * Static `space-marines` branch keeps Next.js client bundling working (mirrors `tenth.ts`).
 */
const importFactionFile: FileImporter = (slug: string): Promise<unknown> =>
  slug === 'space-marines'
    ? import('@openbattalion-data/11th/factions/space-marines.json')
    : import(`@openbattalion-data/11th/factions/${slug}.json`);

const getEleventhMetaList = (army: Army): readonly DetachmentMeta[] => {
  const table = ELEVENTH_EDITION.detachmentMeta;
  if (table === undefined) return [];
  const own = has(table, army.faction) ? table[army.faction] : [];
  const hasSub = army.subFaction !== undefined && has(table, army.subFaction);
  if (ELEVENTH_EDITION.explicitSubFactionDetachments === true) {
    return hasSub && army.subFaction !== undefined ? table[army.subFaction] : own;
  }
  const sub = hasSub && army.subFaction !== undefined ? table[army.subFaction] : [];
  return [...own, ...sub.filter((meta) => !own.some((item) => item.name === meta.name))];
};

const getEleventhFactionKeywords = (army: Army): readonly string[] | undefined => {
  const table = ELEVENTH_EDITION.armyFactionKeywords;
  if (table === undefined) return undefined;
  if (army.subFaction !== undefined && has(table, army.subFaction)) {
    return table[army.subFaction];
  }
  return has(table, army.faction) ? table[army.faction] : undefined;
};

export const ELEVENTH_EDITION: EditionDefinition = {
  id: '11th',
  shortLabel: '11th',
  pillLabel: '11th Ed',
  rosterNameSuffix: ' (11th Edition)',
  selectable: true,
  factions: rules11e.factions,
  subFactions: rules11e.subFactions,
  detachments: rules11e.detachments,
  detachmentMeta: rules11e.detachmentMeta,
  explicitSubFactionDetachments: true,
  allyOptions11e: rules11e.allyOptions11e,
  armyFactionKeywords: rules11e.armyFactionKeywords,
  chapterOverlays: rules11e.chapterOverlays ?? {},
  importFactionFile,
  genericUnits: [],
  copyLimits: null,
  armyRules: null,
  allyRules: null,
  calculateArmyPoints: calculateScaledArmyPoints,
  getCompositionWarnings: (army) =>
    get11thCompositionWarnings(army, getEleventhMetaList(army), getEleventhFactionKeywords(army)),
};
