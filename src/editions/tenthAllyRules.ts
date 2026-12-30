/**
 * 10th edition's limits on allied units (`Unit.allyGroup`, task 21.42), from print's army rules
 * "Titanic Support" and "Unaligned Forces". Neither may be the Warlord (`utils/armyRules.ts`).
 * A module of its own, like `tenthCopyLimits.ts`, so the composition warnings can read it without
 * a cycle. The app has no battle size: it goes by the army's points limit.
 */
import type { AllyRules } from './types';

export const TENTH_ALLY_RULES: AllyRules = {
  unalignedPointsCaps: [
    { armyPointsUpTo: 1000, points: 250 }, // Incursion
    { armyPointsUpTo: 2000, points: 500 }, // Strike Force
    { armyPointsUpTo: Infinity, points: 1000 }, // Onslaught
  ],
  // Print gives one to an army whose every model is Imperium, or every one Chaos. The data has no
  // keywords, so the app keeps out only what certainly lacks them: the Unaligned units. Only the
  // Imperium and Chaos faction files offer a Titan at all.
  titans: 1,
};
