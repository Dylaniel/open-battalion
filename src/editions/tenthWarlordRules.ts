/**
 * Which 10th edition units must be the Warlord, can't be, or keep others out of the army
 * (task 21.94). Made by hand from the print datasheets; `neverWarlordIn` comes from army rules
 * (Drukhari: print; the others: BSData only). A module of its own so the composition warnings can
 * read it without a cycle. Names are datasheet names; `utils/armyRules.ts` matches them.
 */
import type { ArmyRules } from './types';

export const TENTH_ARMY_RULES: ArmyRules = {
  mustBeWarlord: [
    'Abaddon the Despoiler',
    'Angron',
    "Be'lakor",
    'Belisarius Cawl',
    'Commander Shadowsun',
    'Fulgrim',
    'Ghazghkull Thraka',
    'Kaldor Draigo [Legends]',
    "Lion El'Jonson",
    'Lord Solar Leontus',
    'Magnus the Red',
    'Mortarion',
    'Morvenn Vahl',
    'Patriarch',
    'Roboute Guilliman',
    'The Silent King',
    'Thulia Ghuld',
    'Trajann Valoris',
  ],
  neverWarlord: [
    "C'tan Shard of the Deceiver",
    "C'tan Shard of the Nightbringer",
    "C'tan Shard of the Void Dragon",
    'Callidus Assassin',
    'Culexus Assassin',
    'Cyberwolf [Legends]',
    'Deathleaper',
    'Eversor Assassin',
    'Exalted Flamer',
    'Jokaero Weaponsmith [Legends]',
    'Lieutenant with Combi-weapon',
    'Lukas the Trickster [Legends]',
    'Murderfang',
    'Nork Deddog',
    'Ogryn Bodyguard',
    'Sly Marbo',
    'Solitaire',
    'Sydonian Skatros',
    "Transcendent C'tan",
    'Vindicare Assassin',
    'Wolf Guard Pack Leader [Legends]',
    'Wolf Guard Pack Leader in Terminator Armour [Legends]',
    'Wolf Guard Pack Leader with Jump Pack [Legends]',
  ],
  neverWarlordIn: {
    // Harlequins and Anhrathe.
    Drukhari: [
      'Death Jester',
      'Kharseth',
      'Prince Yriel',
      'Shadowseer',
      'Solitaire',
      'Troupe Master',
    ],
    // Legions of Excess.
    "Emperor's Children": [
      'Keeper of Secrets',
      'Shalaxi Helbane',
      'Daemonic Charioteer [Crucible]',
      'Daemonic Herald [Crucible]',
      'Immortal Champion [Crucible]',
    ],
    'Genestealer Cults': [
      // Astra Militarum.
      'Cadian Castellan',
      'Cadian Command Squad',
      'Catachan Command Squad',
      'Death Rider Commissar [Legends]',
      "Hell's Last [Legends]",
      'Krieg Command Squad',
      'Leman Russ Commander',
      'Primaris Psyker',
      'Quartermaster Cadre Squad [Legends]',
      'Rogal Dorn Commander',
      "Augmented Bone 'Ead [Crucible]",
      'Front-line Commander [Crucible]',
      'Sentinel Commander [Crucible]',
      // Tyranids.
      'Hyperadapted Raveners',
      'Parasite of Mortrex',
      'The Red Terror',
      'Winged Hive Tyrant',
      'Winged Tyranid Prime',
      'Macro Organism [Crucible]',
      'Node Organism [Crucible]',
      'Prime Organism [Crucible]',
    ],
    // Adeptus Mechanicus.
    'Imperial Knights': ['Skitarii Marshal', 'Tech-Priest Dominus', 'Tech-Priest Manipulus'],
  },
  // BSData only: print holds no detachment rules.
  warlordBarLiftedBy: {
    Tyranids: { 'Vanguard Onslaught': ['Deathleaper'] },
  },
  exclusions: [
    {
      units: ['Commander Farsight'],
      excludes: ['Ethereal', "Aun'shi [Legends]", "Aun'va [Legends]"],
    },
    {
      // Every Aeldari Epic Hero that is not Ynnari.
      units: ['Yvraine', 'The Visarch', 'The Yncarne'],
      excludes: [
        'Amallyn Shadowguide [Legends]',
        'Asurmen',
        'Avatar of Khaine',
        'Baharroth',
        'Eldrad Ulthran',
        'Fuegan',
        'Illic Nightspear [Legends]',
        'Irillyth [Legends]',
        'Jain Zar',
        'Karandras [Legends]',
        'Kharseth',
        'Lhykhis',
        'Maugan Ra',
        'Prince Yriel',
        'Solitaire',
      ],
    },
    {
      // Every other Blood Angels Epic Hero.
      units: ['Gabriel Seth [Legends]'],
      excludes: [
        'Astorath',
        'Brother Corbulo [Legends]',
        'Captain Tycho [Legends]',
        'Chief Librarian Mephiston',
        'Commander Dante',
        'Lemartes',
        'The Sanguinor',
        'Tycho the Lost [Legends]',
      ],
    },
    { units: ['Pedro Kantor'], excludes: ['Darnath Lysander', 'Tor Garadon'] },
  ],
};
