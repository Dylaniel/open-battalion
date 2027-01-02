/**
 * Warhammer 40,000 10th edition: its tables, faction files, points total and warnings.
 * `@openbattalion-data` resolves via `scripts/dataDirs.mjs` to `src/data/public/`.
 */
import type { Unit } from '../types/army';
import chapterOverlaysJson from '@openbattalion-data/chapterOverlays.json';
import { FACTION_DETACHMENTS } from '../data/detachments';
import { SUPPORTED_FACTIONS } from '../data/factions';
import { SUB_FACTIONS } from '../data/subFactions';
import genericUnitsJson from '../data/units.json';
import { getArmyCompositionWarnings } from '../utils/armyCompositionWarnings';
import { sumArmyUnitPoints } from './armyPoints';
import { parseChapterOverlays } from './chapterOverlays';
import { TENTH_ALLY_RULES } from './tenthAllyRules';
import { TENTH_COPY_LIMITS } from './tenthCopyLimits';
import { TENTH_ARMY_RULES } from './tenthWarlordRules';
import type { EditionDefinition, FileImporter } from './types';

/**
 * The real importer. `space-marines` is imported by a static path: dynamic import broke Next.js
 * client bundling for it (moved unchanged from `useFactionUnits`). Every other file, including a
 * chapter's base roster, uses the template path, which Next bundles as a context of the folder.
 */
const importFactionFile: FileImporter = (slug: string): Promise<unknown> =>
  slug === 'space-marines'
    ? import('@openbattalion-data/factions-v3/space-marines.json')
    : import(`@openbattalion-data/factions-v3/${slug}.json`);

/**
 * Generic 10th-edition units (`src/data/units.json`, holding `Max Point Tester`).
 * Excluded in production builds so the test fixture never ships to players.
 */
export const getGenericUnits = (env: string | undefined = process.env.NODE_ENV): Unit[] =>
  env === 'production' ? [] : (genericUnitsJson as unknown as Unit[]);

export const TENTH_EDITION: EditionDefinition = {
  id: '10th',
  shortLabel: '10th',
  pillLabel: '10th Ed',
  rosterNameSuffix: '',
  selectable: true,
  factions: SUPPORTED_FACTIONS,
  subFactions: SUB_FACTIONS,
  detachments: FACTION_DETACHMENTS,
  chapterOverlays: parseChapterOverlays(chapterOverlaysJson),
  importFactionFile,
  genericUnits: getGenericUnits(),
  copyLimits: TENTH_COPY_LIMITS,
  armyRules: TENTH_ARMY_RULES,
  allyRules: TENTH_ALLY_RULES,
  calculateArmyPoints: sumArmyUnitPoints,
  getCompositionWarnings: (army) => getArmyCompositionWarnings(army, TENTH_ALLY_RULES),
};
