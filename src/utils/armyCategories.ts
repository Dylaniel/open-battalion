import { Army, Unit } from '../types/army';

// Map category names to unit roles for filtering
export const getCategoryRoles = (category: string): Unit['role'][] | null => {
  switch (category) {
    case 'Characters':
      return ['HQ'];
    case 'Battleline':
      return ['TROOPS'];
    case 'Dedicated Transports':
      return ['DEDICATED_TRANSPORT'];
    case 'Other Datasheets':
      return ['ELITES', 'FAST_ATTACK', 'HEAVY_SUPPORT', 'FLYER'];
    case 'Allied Units':
      return []; // We will implement allied unit logic later. For now, it should be empty.
    default:
      return null;
  }
};

// Get the army's units for a category
export const getUnitsForCategory = (army: Army, category: string): Unit[] => {
  switch (category) {
    case 'Characters':
      return army.characters || [];
    case 'Battleline':
      return army.battleline || [];
    case 'Dedicated Transports':
      return army.dedicatedTransports || [];
    case 'Other Datasheets':
      return army.otherDatasheets || [];
    case 'Allied Units':
      return army.alliedUnits || [];
    default:
      return [];
  }
};

/** Returns a shallow copy of `army` with `unit` appended to `category` (or unchanged if unknown). */
export const appendUnitToCategory = (army: Army, category: string, unit: Unit): Army => {
  switch (category) {
    case 'Characters':
      return { ...army, characters: [...(army.characters || []), unit] };
    case 'Battleline':
      return { ...army, battleline: [...(army.battleline || []), unit] };
    case 'Dedicated Transports':
      return { ...army, dedicatedTransports: [...(army.dedicatedTransports || []), unit] };
    case 'Other Datasheets':
      return { ...army, otherDatasheets: [...(army.otherDatasheets || []), unit] };
    case 'Allied Units':
      return { ...army, alliedUnits: [...(army.alliedUnits || []), unit] };
    default:
      return army;
  }
};

/** The sections a unit can be moved between. Allied Units is left out: nothing moves in or out. */
const ROLE_SECTIONS = [
  ['characters', 'Characters'],
  ['battleline', 'Battleline'],
  ['dedicatedTransports', 'Dedicated Transports'],
  ['otherDatasheets', 'Other Datasheets'],
] as const;

type RoleSection = (typeof ROLE_SECTIONS)[number][0];

/** One unit `moveUnitsToRoleSections` moved. */
export interface SectionMove {
  armyName: string;
  unitName: string;
  /** The section it is in now, as the screen names it. */
  section: string;
  /** It was the Warlord in Characters, and is not one any more. */
  lostWarlord: boolean;
}

/**
 * The inverse of `getCategoryRoles` (task 21.92): a saved unit whose section is not the one the
 * picker offers its datasheet in moves to that one, appended in the order read. A unit leaving
 * Characters stops being the Warlord. Stubs, Allied Units and unknown roles stay, and only 10th
 * edition armies change. Returns `army` itself when nothing moves. Never call it inside hydration:
 * `compareArmyChoices` matches units by section and position.
 */
export const moveUnitsToRoleSections = (army: Army): { army: Army; moves: SectionMove[] } => {
  if (army.edition !== '10th') return { army, moves: [] };
  const kept: Partial<Record<RoleSection, Unit[]>> = {};
  const arrived: Partial<Record<RoleSection, Unit[]>> = {};
  const moves: SectionMove[] = [];
  for (const [from] of ROLE_SECTIONS) {
    kept[from] = [];
    for (const unit of army[from] || []) {
      const target = ROLE_SECTIONS.find(([, name]) => getCategoryRoles(name)?.includes(unit.role));
      if (unit.missingDatasheet === true || target === undefined || target[0] === from) {
        kept[from].push(unit);
        continue;
      }
      const [to, section] = target;
      const lostWarlord: boolean = from === 'characters' && unit.isWarlord === true;
      const moved: Unit = { ...unit };
      if (from === 'characters') delete moved.isWarlord;
      (arrived[to] ??= []).push(moved);
      moves.push({ armyName: army.armyName, unitName: unit.name, section, lostWarlord });
    }
  }
  if (moves.length === 0) return { army, moves };
  const next: Army = { ...army };
  for (const [key] of ROLE_SECTIONS) {
    next[key] = [...(kept[key] ?? []), ...(arrived[key] ?? [])];
  }
  return { army: next, moves };
};

/** `moveUnitsToRoleSections` over a list, with every move together. */
export const moveArmiesToRoleSections = (
  armies: readonly Army[]
): { armies: Army[]; moves: SectionMove[] } => {
  const results = armies.map(moveUnitsToRoleSections);
  return {
    armies: results.map((result) => result.army),
    moves: results.flatMap((result) => result.moves),
  };
};

/**
 * The one message for any number of moves, grouped by army, identical lines counted once
 * (`Chaplain Grimaldus to Characters ×2`). Null when nothing moved.
 */
export const describeSectionMoves = (moves: readonly SectionMove[]): string | null => {
  if (moves.length === 0) return null;
  const byArmy = new Map<string, Map<string, number>>();
  for (const move of moves) {
    const name: string =
      move.armyName.length > 40 ? `${move.armyName.slice(0, 40)}…` : move.armyName;
    const lines = byArmy.get(name) ?? new Map<string, number>();
    const line = `${move.unitName} to ${move.section}${move.lostWarlord ? ' (no longer the Warlord)' : ''}`;
    lines.set(line, (lines.get(line) ?? 0) + 1);
    byArmy.set(name, lines);
  }
  const armies: string[] = Array.from(byArmy, ([name, lines]) => {
    const listed: string[] = Array.from(lines, ([line, count]) =>
      count > 1 ? `${line} ×${count}` : line
    );
    return `In "${name}": ${listed.join(', ')}.`;
  });
  return `${moves.length === 1 ? 'A unit has' : 'Some units have'} moved to a different section of the army. ${armies.join(' ')}`;
};
