/**
 * How many units of one datasheet a 10th edition army may hold (core rules, Muster Your Army).
 * A module of its own so both `tenth.ts` and the 10th composition warnings can read it without a
 * cycle.
 */
import { TENTH_UNIQUE_DATASHEETS } from './tenthUniqueDatasheets';
import type { CopyLimits } from './types';

export const TENTH_COPY_LIMITS: CopyLimits = {
  datasheet: 3,
  battlelineOrTransport: 6,
  unique: 1,
  uniqueNames: TENTH_UNIQUE_DATASHEETS,
  warlordBattleline: [{ warlord: 'Wazdakka Gutsmek', datasheets: ['Warbikers'] }],
  selfBattleline: ['Belisarius Cawl'],
  // Names that count as one datasheet: print says so, or it is the same character twice.
  // `[Legends]` twins need no entry; `getUnitCopyKey` drops that tag.
  sameNames: [
    ['Logan Grimnar', 'Logan Grimnar on Stormrider [Legends]'],
    ['Commissar Graves', 'Commissar Graves on Foot'],
    ['Captain Titus', 'Lieutenant Titus'],
    ['Cato Sicarius', 'Captain Sicarius'],
    ['Marneus Calgar', 'Marneus Calgar in Armour of Antilochus'],
    ['Chaplain Cassius [Legends]', 'Kill Team Cassius [Legends]'],
    ['Captain Tycho [Legends]', 'Tycho the Lost [Legends]'],
    ["Emperor's Champion", "Emperor's Champion (Anointed)"],
    ['Chaos Spawn', 'Chaos Spawn (Flesh Change)'],
    [
      'Khorne Soul Grinder',
      'Nurgle Soul Grinder',
      'Slaanesh Soul Grinder',
      'Tzeentch Soul Grinder',
    ],
  ],
};
