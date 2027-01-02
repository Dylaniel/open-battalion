/**
 * 10th edition's limits on allied units (`Unit.allyGroup`, task 21.42), from print's army rules
 * "Titanic Support" and "Unaligned Forces". Neither may be the Warlord (`utils/armyRules.ts`).
 * A module of its own, like `tenthCopyLimits.ts`, so the composition warnings can read it without
 * a cycle. The app has no battle size: it goes by the army's points limit.
 */
import type { AllyPointsCap, AllyRules } from './types';

const DAEMON_ALLY_POINTS_CAPS: readonly AllyPointsCap[] = [
  { armyPointsUpTo: 1000, points: 500 }, // Incursion
  { armyPointsUpTo: 2000, points: 1000 }, // Strike Force
  { armyPointsUpTo: Infinity, points: 1500 }, // Onslaught
];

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
  // Unit lists verified against each faction's BSData `.cat` category keywords and `factions-v3/`
  // JSON, including `[Crucible]` daemon variants where they carry the matching legion keyword.
  factionAllyCaps: [
    {
      faction: "Emperor's Children",
      label: 'Legions of Excess',
      pointsCaps: DAEMON_ALLY_POINTS_CAPS,
      units: [
        'Daemonettes',
        'Daemonic Charioteer [Crucible]',
        'Daemonic Herald [Crucible]',
        'Fiends',
        'Immortal Champion [Crucible]',
        'Keeper of Secrets',
        'Seekers',
        'Shalaxi Helbane',
      ],
    },
    {
      faction: 'Drukhari',
      label: 'Harlequins and Anhrathe',
      pointsCaps: [
        { armyPointsUpTo: 1000, points: 250 }, // Incursion
        { armyPointsUpTo: 2000, points: 500 }, // Strike Force
        { armyPointsUpTo: Infinity, points: 750 }, // Onslaught
      ],
      units: [
        'Corsair Cloud Dancer Band [Legends]',
        'Corsair Reaver Band [Legends]',
        'Corsair Skyreaver Band [Legends]',
        'Corsair Skyreavers',
        'Corsair Voidreavers',
        'Corsair Voidscarred',
        'Death Jester',
        'Kharseth',
        'Prince Yriel',
        'Shadowseer',
        'Skyweavers',
        'Solitaire',
        'Starfangs',
        'Starweaver',
        'Troupe',
        'Troupe Master',
        'Voidweaver',
      ],
    },
    {
      faction: 'World Eaters',
      label: 'Blood Legions',
      pointsCaps: DAEMON_ALLY_POINTS_CAPS,
      units: [
        'Bloodcrushers',
        'Bloodletters',
        'Bloodthirster',
        'Daemonic Charioteer [Crucible]',
        'Daemonic Herald [Crucible]',
        'Flesh Hounds',
        'Immortal Champion [Crucible]',
        'Skarbrand',
      ],
    },
    {
      faction: 'Death Guard',
      label: 'Plague Legions',
      pointsCaps: DAEMON_ALLY_POINTS_CAPS,
      units: [
        'Beasts of Nurgle',
        'Daemonic Charioteer [Crucible]',
        'Daemonic Herald [Crucible]',
        'Great Unclean One',
        'Immortal Champion [Crucible]',
        'Nurglings',
        'Plague Drones',
        'Plaguebearers',
        'Rotigus',
      ],
    },
    {
      faction: 'Thousand Sons',
      label: 'Scintillating Legions',
      pointsCaps: DAEMON_ALLY_POINTS_CAPS,
      units: [
        'Blue Horrors',
        'Daemonic Charioteer [Crucible]',
        'Daemonic Herald [Crucible]',
        'Flamers',
        'Immortal Champion [Crucible]',
        'Kairos Fateweaver',
        'Lord of Change',
        'Pink Horrors',
        'Screamers',
      ],
    },
  ],
};
