/**
 * Warhammer 40,000 11th edition: empty until its data exists. Nothing here may come from 10th
 * edition, so an 11th army can never pick up 10th factions, datasheets or rules.
 */
import type { Army, DetachmentMeta } from '../types/army';
import { get11thCompositionWarnings } from '../utils/armyCompositionWarnings11e';
import { calculateScaledArmyPoints } from '../utils/armyPricing';
import type { EditionDefinition } from './types';

const has = (record: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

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

export const ELEVENTH_EDITION: EditionDefinition = {
  id: '11th',
  shortLabel: '11th',
  pillLabel: '11th Ed',
  rosterNameSuffix: ' (11th Edition)',
  selectable: false,
  factions: [],
  subFactions: {},
  detachments: {},
  chapterOverlays: {},
  importFactionFile: () =>
    Promise.reject(new Error('11th edition faction data is not available yet.')),
  genericUnits: [],
  copyLimits: null,
  armyRules: null,
  allyRules: null,
  calculateArmyPoints: calculateScaledArmyPoints,
  getCompositionWarnings: (army) => get11thCompositionWarnings(army, getEleventhMetaList(army)),
};
