import { Army, Unit } from '../types/army';
import { inListOrder } from './armyDefinitions';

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
      return []; // Goes by `allyGroup`, not by role (`isOfferedUnder`).
    default:
      return null;
  }
};

/**
 * Whether the picker offers `unit` under `category`: an allied unit (`Unit.allyGroup`, or 11th
 * `alliedRule` / `alliedPoints`) under Allied Units only, every other by its role.
 */
export const isOfferedUnder = (unit: Unit, category: string): boolean => {
  const isAllied =
    unit.allyGroup !== undefined ||
    unit.alliedRule !== undefined ||
    unit.alliedPoints !== undefined;
  if (category === 'Allied Units') return isAllied;
  const roles = getCategoryRoles(category);
  return !isAllied && (roles === null || roles.includes(unit.role));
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

/** The sections a unit can be moved between by its role. Nothing moves out of Allied Units. */
const ROLE_SECTIONS = [
  ['characters', 'Characters'],
  ['battleline', 'Battleline'],
  ['dedicatedTransports', 'Dedicated Transports'],
  ['otherDatasheets', 'Other Datasheets'],
] as const;

type RoleSection = (typeof ROLE_SECTIONS)[number][0];

/** Where `moveUnitsToRoleSections` can put a unit. */
const TARGET_SECTIONS = [...ROLE_SECTIONS, ['alliedUnits', 'Allied Units']] as const;

type TargetSection = (typeof TARGET_SECTIONS)[number][0];

/** One unit `moveUnitsToRoleSections` moved. */
export interface SectionMove {
  armyName: string;
  /** The army's position in the list moved together: two armies may share a name. */
  armyIndex: number;
  /** Which of the `nameCount` 10th edition armies that look alike by name it is, from 1. */
  nameNumberInFile: number;
  /** The same, counted from the top of the Armies tab (`inListOrder`). */
  nameNumberFromTop: number;
  nameCount: number;
  unitName: string;
  /** The section it is in now, as the screen names it. */
  section: string;
  /** It was the Warlord in Characters, and is not one any more. */
  lostWarlord: boolean;
}

/**
 * The inverse of `isOfferedUnder` (task 21.92): a saved unit whose section is not the one the
 * picker offers its datasheet in moves to that one, appended in the order read. A moved unit is
 * never the Warlord: only leaving Characters counts as losing it. Stubs, unknown roles and units
 * already in Allied Units stay, and only 10th edition armies change. Returns `army` itself when nothing moves. Never call it inside hydration:
 * `compareArmyChoices` matches units by section and position.
 */
export const moveUnitsToRoleSections = (army: Army): { army: Army; moves: SectionMove[] } => {
  if (army.edition !== '10th') return { army, moves: [] };
  const kept: Partial<Record<RoleSection, Unit[]>> = {};
  const arrived: Partial<Record<TargetSection, Unit[]>> = {};
  const moves: SectionMove[] = [];
  for (const [from] of ROLE_SECTIONS) {
    kept[from] = [];
    for (const unit of army[from] || []) {
      const target = TARGET_SECTIONS.find(([, name]) => isOfferedUnder(unit, name));
      if (unit.missingDatasheet === true || target === undefined || target[0] === from) {
        kept[from].push(unit);
        continue;
      }
      const [to, section] = target;
      const lostWarlord: boolean = from === 'characters' && unit.isWarlord === true;
      // A flag outside Characters does nothing; carried in, it would be a second Warlord.
      const moved: Unit = { ...unit };
      delete moved.isWarlord;
      (arrived[to] ??= []).push(moved);
      moves.push({
        armyName: army.armyName,
        armyIndex: 0,
        nameNumberInFile: 1,
        nameNumberFromTop: 1,
        nameCount: 1,
        unitName: unit.name,
        section,
        lostWarlord,
      });
    }
  }
  if (moves.length === 0) return { army, moves };
  const next: Army = { ...army };
  for (const [key] of ROLE_SECTIONS) {
    next[key] = [...(kept[key] ?? []), ...(arrived[key] ?? [])];
  }
  if (arrived.alliedUnits) {
    next.alliedUnits = [...(army.alliedUnits || []), ...arrived.alliedUnits];
  }
  return { army: next, moves };
};

/** An army's name as a message gives it: cut by code point, so an emoji is never halved. */
const shortArmyName = (armyName: string): string => {
  const points: string[] = Array.from(armyName);
  return points.length > 40 ? `${points.slice(0, 40).join('')}…` : armyName;
};

/** Equal for two names that read the same on screen: the list shows them in capitals. */
const nameKey = (armyName: string): string =>
  shortArmyName(armyName).replace(/\s+/g, ' ').trim().toUpperCase();

/** `moveUnitsToRoleSections` over a list, with every move together. */
export const moveArmiesToRoleSections = (
  armies: readonly Army[]
): { armies: Army[]; moves: SectionMove[] } => {
  const results = armies.map(moveUnitsToRoleSections);
  // Only 10th edition armies move, and the list shows one edition at a time.
  const counts = new Map<string, number>();
  /** Each army's number among those with its name, counting in `order`. */
  const numberByName = (order: readonly number[]): number[] => {
    counts.clear();
    const numbers: number[] = [];
    for (const index of order) {
      if (armies[index].edition !== '10th') continue;
      const key: string = nameKey(armies[index].armyName);
      const next: number = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      numbers[index] = next;
    }
    return numbers;
  };
  const stored: number[] = armies.map((_, index) => index);
  const inFile: number[] = numberByName(stored);
  const fromTop: number[] = numberByName(inListOrder(stored));
  return {
    armies: results.map((result) => result.army),
    moves: results.flatMap((result, armyIndex) =>
      result.moves.map((move) => ({
        ...move,
        armyIndex,
        nameNumberInFile: inFile[armyIndex],
        nameNumberFromTop: fromTop[armyIndex],
        nameCount: counts.get(nameKey(move.armyName)) ?? 1,
      }))
    ),
  };
};

/**
 * The one message for any number of moves, one sentence for each army, identical lines counted
 * once (`Chaplain Grimaldus to Characters ×2`). Armies that share a name are told apart by their
 * order in `place`: in the list as the cards show them, from the top. Null when nothing moved.
 */
export const describeSectionMoves = (
  moves: readonly SectionMove[],
  place: 'your list' | 'the file' = 'your list'
): string | null => {
  if (moves.length === 0) return null;
  const byArmy = new Map<number, { heading: string; lines: Map<string, number> }>();
  for (const move of moves) {
    const counted = (number: number): string =>
      ` (army ${number} of the ${move.nameCount} with this name`;
    let which = '';
    if (move.nameCount > 1) {
      which =
        place === 'the file'
          ? `${counted(move.nameNumberInFile)} in the file)`
          : `${counted(move.nameNumberFromTop)}, counted from the top of your list)`;
    }
    const entry = byArmy.get(move.armyIndex) ?? {
      heading: `In "${shortArmyName(move.armyName)}"${which}`,
      lines: new Map<string, number>(),
    };
    const { lines } = entry;
    const line = `${move.unitName} to ${move.section}${move.lostWarlord ? ' (no longer the Warlord)' : ''}`;
    lines.set(line, (lines.get(line) ?? 0) + 1);
    byArmy.set(move.armyIndex, entry);
  }
  const armies: string[] = Array.from(byArmy.values(), ({ heading, lines }) => {
    const listed: string[] = Array.from(lines, ([line, count]) =>
      count > 1 ? `${line} ×${count}` : line
    );
    return `${heading}: ${listed.join(', ')}.`;
  });
  return `${moves.length === 1 ? 'A unit has' : 'Some units have'} moved to a different section of the army. ${armies.join(' ')}`;
};
