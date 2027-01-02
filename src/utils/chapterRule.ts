/**
 * Which of Oath of Moment and Templar Vows a unit shows. Pure: no I/O, no React.
 *
 * A datasheet of the Space Marines base roster lists both, because it keeps what any chapter could
 * show; a Black Templars army has the Vows and every other Space Marines army has the Oath. No unit
 * shows the other one, whichever roster it came from. Only what is shown changes: the stored army
 * and the exported file hold no abilities.
 */
import type { Army, ArmyEdition, Unit } from '../types/army';
import { abilityParts } from './abilityDisplay';
import { getChapterOverlay } from './chapterRoster';
import { withoutSaveAbilities } from './invulnerableSave';
import { getStoredRosterName } from './subFactions';
import { withoutNumberedAbilities } from './unitNumbers';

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
 * rule shows the chapter's in its place, another chapter's own datasheet included (one left in
 * the army after it changed chapter). A datasheet with neither rule gets neither.
 *
 * In every army and edition, a Transport or Orders line whose number is shown is left out
 * (`unitNumbers.ts`). In a 10th edition army so is the invulnerable save line, where a statline
 * shows the number (`invulnerableSave.ts`).
 */
export const shownAbilities = (
  unit: Pick<Unit, 'abilities' | 'roster' | 'faction' | 'transportCapacity' | 'orders'> &
    Partial<Pick<Unit, 'stats' | 'modelGroups' | 'extraProfiles'>>,
  army: Pick<Army, 'faction' | 'subFaction' | 'edition'>
): Unit['abilities'] => {
  const listed: Unit['abilities'] = withoutNumberedAbilities(unit.abilities ?? [], unit);
  if (army.edition !== '10th') return listed;
  const abilities = withoutSaveAbilities(listed, unit);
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
  return abilities.map((ability) => (abilityParts(ability).name === other ? wanted : ability));
};
