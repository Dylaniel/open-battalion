/**
 * Which of Oath of Moment and Templar Vows a unit shows. Pure: no I/O, no React.
 *
 * A datasheet of the Space Marines base roster lists both, because it keeps what any chapter could
 * show; a Black Templars army has the Vows and every other Space Marines army has the Oath. Only
 * what is shown changes: the stored army and the exported file hold no abilities.
 */
import type { Army, ArmyEdition, Unit } from '../types/army';
import { abilityParts } from './abilityDisplay';
import { getChapterOverlay } from './chapterRoster';
import { getStoredRosterName } from './subFactions';

const OATH = 'Oath of Moment';
const VOWS = 'Templar Vows';
const BASE_ROSTER = 'Space Marines';
const TEMPLARS = 'Black Templars';

const isSpaceMarines = (roster: string, edition: ArmyEdition): boolean =>
  roster === BASE_ROSTER || getChapterOverlay(roster, edition)?.baseFaction === BASE_ROSTER;

/**
 * The abilities to list for a unit in this army, in the datasheet's order.
 *
 * The chapter is the army's when it is a Space Marines army, else (the unit is an ally) the
 * unit's own roster. A datasheet with both rules shows the chapter's. One with only the other
 * rule keeps it when it can be that chapter's own datasheet; a base roster datasheet shows the
 * chapter's rule in its place. A base datasheet stamped with another chapter's roster (the army
 * changed chapter) can't be told from that chapter's own, so it keeps what it lists.
 */
export const shownAbilities = (
  unit: Pick<Unit, 'abilities' | 'roster' | 'faction'>,
  army: Pick<Army, 'faction' | 'subFaction' | 'edition'>
): Unit['abilities'] => {
  const abilities: Unit['abilities'] = unit.abilities ?? [];
  if (army.edition !== '10th') return abilities;
  const unitRoster: string = unit.roster ?? unit.faction;
  if (!isSpaceMarines(unitRoster, army.edition)) return abilities;
  const armyRoster: string = getStoredRosterName(army.faction, army.subFaction, army.edition);
  const chapter: string = isSpaceMarines(armyRoster, army.edition) ? armyRoster : unitRoster;
  const [wanted, other] = chapter === TEMPLARS ? [VOWS, OATH] : [OATH, VOWS];

  const names: string[] = abilities.map((ability) => abilityParts(ability).name);
  if (!names.includes(other)) return abilities;
  if (names.includes(wanted)) {
    return abilities.filter((ability) => abilityParts(ability).name !== other);
  }
  // The Vows are the Templars' own rule and the Oath every other chapter's.
  const ownRule: boolean =
    unitRoster !== BASE_ROSTER && (unitRoster === TEMPLARS) === (other === VOWS);
  if (ownRule) return abilities;
  return abilities.map((ability) => (abilityParts(ability).name === other ? wanted : ability));
};
