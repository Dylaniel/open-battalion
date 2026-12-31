import { collectFindings } from './typeFindings';
import type { Finding } from './typeFindings';
import type { WargearCounts, WargearSheet } from './wargearSelection';
import type { Unit } from '../types/army';

const WARGEAR_KINDS: ReadonlySet<Finding['kind']> = new Set<Finding['kind']>([
  'choose',
  'groupOver',
  'optionOver',
  'unitOptionOver',
  'sharedOver',
  'sharedUnder',
]);

/**
 * Test helper: what is wrong with the model-group wargear of one state, as findings
 * (`collectFindings`): unpicked required choices, group, option, unit-wide and shared limits.
 * Model counts and unit-level gear are left out. Made-up fixtures may be bare sheets.
 */
export const wargearFindings = (
  unit: WargearSheet,
  composition: Record<string, number>,
  picks: WargearCounts | undefined
): Finding[] =>
  collectFindings(unit as Unit, composition, picks).filter((f) => WARGEAR_KINDS.has(f.kind));
