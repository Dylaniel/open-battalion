/**
 * Datasheets whose squad make-ups BSData cannot state as print does, listed by hand (task 21.97).
 * Keyed by the datasheet's BSData id. A row names counts only, never prices: `buildPointTiers`
 * writes one tier per listed make-up and prices it by BSData's own cost modifiers.
 *
 * - `pointsByType`: the price depends on how many of each model type there are, so the app reads
 *   each make-up as "up to this many of each type".
 * - `modelSwap`: the step from the standard squad to a smaller make-up that no single model's "-"
 *   reaches. It takes two make-ups that differ exactly by it (`validate.ts`).
 *
 * A group id the datasheet doesn't build, or a row no datasheet uses, fails the run. Check print
 * before adding or changing a row.
 */
import type { ModelSwap, Unit } from '../../src/types/army';

export interface HandMakeups {
  datasheetId: string;
  /** For messages only. */
  unit: string;
  why: string;
  /** Models per model group id; a group left out has none. */
  makeups: Record<string, number>[];
  pointsByType?: true;
  modelSwap?: ModelSwap;
}

export const HAND_MAKEUPS: readonly HandMakeups[] = [
  {
    datasheetId: '2da2-ad08-6057-5a1c',
    unit: 'Crusader Squad [Legends]',
    why:
      'the price depends on the Initiate and the Neophyte count, in too many mixes to list, and ' +
      'BSData reads some of them and the largest Neophyte count unlike print',
    pointsByType: true,
    makeups: [
      { 'sword-brother': 1, 'initiate-w-boltgun': 4 },
      { 'sword-brother': 1, 'initiate-w-boltgun': 4, 'neophyte-w-boltgun': 5 },
      { 'sword-brother': 1, 'initiate-w-boltgun': 9 },
      { 'sword-brother': 1, 'initiate-w-boltgun': 9, 'neophyte-w-boltgun': 10 },
    ],
  },
  {
    datasheetId: '8a25-2a0c-87d2-3ea6',
    unit: 'Death Korps Grenadier Squad [Legends]',
    why:
      'print has a smaller squad with a Heavy Weapons Team in place of two Grenadiers; BSData ' +
      'counts the Team as one of the nine models after the Sergeant',
    modelSwap: { out: { grenadier: 2 }, in: { 'heavy-weapons-team': 1 } },
    makeups: [
      { 'grenadier-sergeant': 1, grenadier: 9 },
      { 'grenadier-sergeant': 1, grenadier: 7, 'heavy-weapons-team': 1 },
    ],
  },
];

/** Throws where the row names a model group the datasheet doesn't build. */
export const checkMakeups = (row: HandMakeups, groupIds: ReadonlyArray<string>): void => {
  const known = new Set(groupIds);
  const named = [...row.makeups, row.modelSwap?.out ?? {}, row.modelSwap?.in ?? {}].flatMap(
    (counts) => Object.keys(counts)
  );
  const unknown = named.find((id) => !known.has(id));
  if (unknown !== undefined) {
    throw new Error('hand make-ups: ' + row.unit + ': no model group ' + unknown);
  }
};

/** Writes the row's datasheet fields onto the built unit. */
export const applyMakeupFields = (
  unit: Pick<Unit, 'pointsByType' | 'modelSwap'>,
  row: HandMakeups | undefined
): void => {
  if (row?.pointsByType === true) unit.pointsByType = true;
  if (row?.modelSwap !== undefined) unit.modelSwap = row.modelSwap;
};

/** The rows whose datasheet the run never built. */
export const unusedMakeups = (rows: readonly HandMakeups[], used: ReadonlySet<string>): string[] =>
  rows
    .filter((row) => !used.has(row.datasheetId))
    .map((row) => row.unit + ': datasheet ' + row.datasheetId);
