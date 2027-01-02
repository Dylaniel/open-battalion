import { describe, expect, it } from 'vitest';
import { TENTH_ARMY_RULES } from '../editions/tenthWarlordRules';
import type { Army, ArmyEdition, Unit } from '../types/army';
import { addUnit, deleteUnit, duplicateUnit, makeWarlord } from './armyActions';
import { getArmyCompositionWarnings } from './armyCompositionWarnings';
import { HAS_REAL_DATA, loadRealFactionSync } from './testRealData';
import { copyArmyUnit, createArmyUnit } from './unitUtils';

const real = (slug: string, name: string): Unit => {
  const found = loadRealFactionSync(slug).find((unit) => unit.name === name);
  if (found === undefined) throw new Error(`no ${name} in ${slug}`);
  return createArmyUnit(found);
};
const ork = (name: string): Unit => real('orks', name);
const tau = (name: string): Unit => real('t-au-empire', name);
const admech = (name: string): Unit => real('adeptus-mechanicus', name);

const army = (faction: string, units: Partial<Army> = {}): Army => ({
  id: 'a',
  armyName: 'A',
  edition: '10th',
  faction,
  detachment: '',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...units,
});

const led = (unit: Unit): Unit => ({ ...unit, isWarlord: true });
const warlords = (target: Army): string[] =>
  target.characters.filter((u) => u.isWarlord).map((u) => u.name);
const rulesWarnings = (target: Army): string[] =>
  getArmyCompositionWarnings(target)
    .filter((w) => w.kind === 'warlord-rule' || w.kind === 'excluded-together')
    .map((w) => w.message);
const add = (target: Army, unit: Unit): ReturnType<typeof addUnit> =>
  addUnit(target, unit.role === 'HQ' ? 'Characters' : 'Other Datasheets', unit);

const everyUnit = new Map<string, Unit>();
const anyUnit = (name: string): Unit =>
  everyUnit.get(name) ?? ({ id: name, name, role: 'HQ', basePoints: 0 } as Unit);

describe.runIf(HAS_REAL_DATA)('units that cannot be together', () => {
  for (const slug of ['t-au-empire', 'aeldari', 'blood-angels', 'imperial-fists']) {
    for (const unit of loadRealFactionSync(slug)) everyUnit.set(unit.name, unit);
  }
  const pairs = TENTH_ARMY_RULES.exclusions.flatMap(({ units, excludes }) =>
    units.flatMap((a) => excludes.map((b) => [a, b]))
  );

  it.each(pairs)('refuses %s with %s in both orders, naming both', (a, b) => {
    for (const [first, second] of [
      [a, b],
      [b, a],
    ]) {
      const before = army('Aeldari', { characters: [{ ...anyUnit(first), id: 'first' }] });
      const result = add(before, { ...anyUnit(second), id: 'second' });
      expect(result.army).toBe(before);
      expect(result.error).toBe(`${a} and ${b} can't be in the same army.`);
    }
  });

  it('lets the three Ynnari be together', () => {
    let target = army('Aeldari');
    for (const name of ['Yvraine', 'The Visarch', 'The Yncarne']) {
      const result = add(target, real('aeldari', name));
      expect(result.error).toBeNull();
      target = result.army;
    }
  });

  it('matches a [Legends] name and a stub', () => {
    const stub: Unit = { ...anyUnit('prince yriel'), missingDatasheet: true };
    const before = army('Aeldari', { characters: [stub] });
    expect(add(before, real('aeldari', 'Yvraine')).error).toContain("can't be in the same army");
  });

  it('duplicates with the same check, and never copies the mark', () => {
    const farsight = led(tau('Commander Farsight'));
    const broken = army("T'au Empire", { characters: [farsight, tau('Ethereal')] });
    const refused = duplicateUnit(broken, 'Characters', copyArmyUnit(broken.characters[1]));
    expect(refused.army).toBe(broken);
    expect(refused.error).toContain('Ethereal');

    const angron = led(real('world-eaters', 'Angron'));
    const lord = real('world-eaters', 'Lord on Juggernaut');
    const result = duplicateUnit(
      army('World Eaters', { characters: [angron, lord] }),
      'Characters',
      copyArmyUnit(lord)
    );
    expect(result.error).toBeNull();
    expect(warlords(result.army)).toEqual(['Angron']);
  });

  it('takes unrelated units into a broken army, and a delete repairs it', () => {
    const broken = army("T'au Empire", {
      characters: [tau('Commander Farsight'), tau('Ethereal')],
    });
    const result = add(broken, tau('Breacher Team'));
    expect(result.error).toBeNull();
    expect(result.army.characters).toEqual(broken.characters);
    expect(rulesWarnings(result.army)).toEqual([
      "Commander Farsight and Ethereal can't be in the same army.",
    ]);
    const repaired = deleteUnit(result.army, broken.characters[1].id);
    expect(rulesWarnings(repaired.army)).toEqual([]);
  });
});

describe.runIf(HAS_REAL_DATA)('a unit that must be Warlord', () => {
  it('takes the mark when added, and the notice names both units', () => {
    const before = army('Orks', { characters: [led(ork('Warboss'))] });
    const result = add(before, ork('Ghazghkull Thraka'));
    expect(warlords(result.army)).toEqual(['Ghazghkull Thraka']);
    expect(result.notice).toBe(
      'Ghazghkull Thraka must be your Warlord. The Warlord mark has moved from Warboss to Ghazghkull Thraka.'
    );
  });

  it('takes the mark in an army with no Warlord', () => {
    const result = add(army('Orks'), ork('Ghazghkull Thraka'));
    expect(warlords(result.army)).toEqual(['Ghazghkull Thraka']);
    expect(result.notice).toBe(
      'Ghazghkull Thraka must be your Warlord. Ghazghkull Thraka is now marked as Warlord.'
    );
  });

  it('leaves the mark when another such unit holds it, and the player may move it', () => {
    const first = add(army('Adeptus Mechanicus'), admech('Belisarius Cawl')).army;
    const second = add(first, admech('Thulia Ghuld'));
    expect(second.notice).toBeNull();
    expect(warlords(second.army)).toEqual(['Belisarius Cawl']);
    const moved = makeWarlord(second.army, second.army.characters[1].id);
    expect(moved.error).toBeNull();
    expect(warlords(moved.army)).toEqual(['Thulia Ghuld']);
  });

  it('refuses Make Warlord for any other unit', () => {
    const boss = ork('Warboss');
    const before = army('Orks', { characters: [led(ork('Ghazghkull Thraka')), boss] });
    const result = makeWarlord(before, boss.id);
    expect(result.army).toBe(before);
    expect(result.error).toBe(
      "Warboss can't be your Warlord while Ghazghkull Thraka is in the army."
    );
  });

  it('is marked again when the Warlord is deleted and it is the only one left', () => {
    const boss = led(ork('Warboss'));
    const before = army('Orks', { characters: [boss, ork('Ghazghkull Thraka')] });
    const result = deleteUnit(before, boss.id);
    expect(warlords(result.army)).toEqual(['Ghazghkull Thraka']);
    expect(result.notice).toContain('Ghazghkull Thraka must be your Warlord.');
  });

  it('is left to the player when several are left', () => {
    const lead = led(admech('Belisarius Cawl'));
    const before = army('Adeptus Mechanicus', {
      characters: [lead, admech('Thulia Ghuld'), admech('Belisarius Cawl')],
    });
    const result = deleteUnit(before, lead.id);
    expect(result.notice).toBeNull();
    expect(warlords(result.army)).toEqual([]);
    expect(rulesWarnings(result.army)).toEqual([
      'Choose your Warlord: Thulia Ghuld or Belisarius Cawl.',
    ]);
  });

  it('marks nothing when a unit that was not Warlord is deleted', () => {
    const boss = ork('Warboss');
    const before = army('Orks', { characters: [boss, ork('Ghazghkull Thraka')] });
    const result = deleteUnit(before, boss.id);
    expect(result.notice).toBeNull();
    expect(warlords(result.army)).toEqual([]);
  });

  it('warns a loaded army without changing it, and repairs it by a click', () => {
    const ghazghkull = ork('Ghazghkull Thraka');
    const broken = army('Orks', { characters: [led(ork('Warboss')), ghazghkull] });
    const snapshot = JSON.stringify(broken);
    expect(rulesWarnings(broken)).toEqual(['Ghazghkull Thraka must be your Warlord.']);
    expect(JSON.stringify(broken)).toBe(snapshot);
    expect(add(broken, ork('Boyz')).error).toBeNull();
    expect(rulesWarnings(makeWarlord(broken, ghazghkull.id).army)).toEqual([]);
  });

  it('sees the army the last click left', () => {
    const boss = led(ork('Warboss'));
    const once = add(army('Orks', { characters: [boss] }), ork('Ghazghkull Thraka')).army;
    const twice = add(once, ork('Ghazghkull Thraka'));
    expect(twice.army).toBe(once);
    expect(twice.error).toContain('only one Ghazghkull Thraka');
  });
});

describe.runIf(HAS_REAL_DATA)('a unit that cannot be Warlord', () => {
  it('joins as an ordinary unit and is refused Make Warlord', () => {
    const result = add(army('Tyranids'), real('tyranids', 'Deathleaper'));
    expect(result.error).toBeNull();
    expect(result.notice).toBeNull();
    expect(warlords(result.army)).toEqual([]);
    const refused = makeWarlord(result.army, result.army.characters[0].id);
    expect(refused.army).toBe(result.army);
    expect(refused.error).toBe("Deathleaper can't be your Warlord.");
    expect(rulesWarnings(result.army)).toEqual([
      'None of your Characters can be your Warlord. Add another Character.',
    ]);
  });

  it('is barred by its faction only in that faction', () => {
    const solitaire = real('aeldari', 'Solitaire');
    const yriel = real('aeldari', 'Prince Yriel');
    const inAeldari = army('Aeldari', { characters: [yriel] });
    expect(makeWarlord(inAeldari, yriel.id).error).toBeNull();
    const inDrukhari = army('Drukhari', { characters: [yriel, solitaire] });
    expect(makeWarlord(inDrukhari, yriel.id).error).toBe("Prince Yriel can't be your Warlord.");
    // Editing the army's faction only changes what is warned about.
    const marked = army('Aeldari', { characters: [led(yriel)] });
    expect(rulesWarnings(marked)).toEqual([]);
    expect(rulesWarnings({ ...marked, faction: 'Drukhari' })).toContain(
      "Prince Yriel can't be your Warlord."
    );
  });
});

describe.runIf(HAS_REAL_DATA)('a detachment that lifts a bar', () => {
  const inDetachment = (faction: string, slug: string, detachment: string): Army => ({
    ...army(faction, { characters: [real(slug, 'Deathleaper')] }),
    detachment,
  });
  const mark = (target: Army): ReturnType<typeof makeWarlord> =>
    makeWarlord(target, target.characters[0].id);

  it('lets Deathleaper be Warlord, and only warns once the detachment changes', () => {
    const allowed = mark(inDetachment('Tyranids', 'tyranids', 'Vanguard Onslaught'));
    expect(allowed.error).toBeNull();
    expect(rulesWarnings(allowed.army)).toEqual([]);
    const changed = { ...allowed.army, detachment: 'Invasion Fleet' };
    expect(warlords(changed)).toEqual(['Deathleaper']);
    expect(rulesWarnings(changed)).toContain("Deathleaper can't be your Warlord.");
  });

  it('refuses it in another detachment, and in Genestealer Cults', () => {
    const refusal = "Deathleaper can't be your Warlord.";
    expect(mark(inDetachment('Tyranids', 'tyranids', 'Invasion Fleet')).error).toBe(refusal);
    const cults = inDetachment('Genestealer Cults', 'genestealer-cults', 'Vanguard Onslaught');
    expect(mark(cults).error).toBe(refusal);
  });
});

describe.runIf(HAS_REAL_DATA)('the [Crucible] characters of another army', () => {
  it.each([
    ['Genestealer Cults', 'genestealer-cults', 'Front-line Commander [Crucible]'],
    ['Genestealer Cults', 'genestealer-cults', 'Prime Organism [Crucible]'],
    ["Emperor's Children", 'emperor-s-children', 'Daemonic Herald [Crucible]'],
  ])('bars them from being Warlord of %s (%s, %s)', (faction, slug, name) => {
    const target = army(faction, { characters: [real(slug, name)] });
    expect(makeWarlord(target, target.characters[0].id).error).toBe(
      `${name} can't be your Warlord.`
    );
  });
});

describe.runIf(HAS_REAL_DATA)('a Warlord change against the copies limit', () => {
  const bikes = (count: number): Unit[] => Array.from({ length: count }, () => ork('Warbikers'));

  it('refuses Make Warlord off Wazdakka Gutsmek over 3 Warbikers, and allows it at 3', () => {
    const boss = ork('Warboss');
    const chars = [led(ork('Wazdakka Gutsmek')), boss];
    const over = army('Orks', { characters: chars, otherDatasheets: bikes(4) });
    const refused = makeWarlord(over, boss.id);
    expect(refused.army).toBe(over);
    expect(refused.error).toBe(
      "The Warlord mark can't move off Wazdakka Gutsmek. An army can have no more than 3 Warbikers units."
    );
    const within = army('Orks', { characters: chars, otherDatasheets: bikes(3) });
    expect(makeWarlord(within, boss.id).error).toBeNull();
  });

  it('refuses a unit that would take the mark off Wazdakka Gutsmek, saying why', () => {
    const before = army('Orks', {
      characters: [led(ork('Wazdakka Gutsmek'))],
      otherDatasheets: bikes(4),
    });
    const result = add(before, ork('Ghazghkull Thraka'));
    expect(result.army).toBe(before);
    expect(result.error).toBe(
      'Ghazghkull Thraka must be your Warlord, which takes the mark off Wazdakka Gutsmek. An army can have no more than 3 Warbikers units.'
    );
  });

  it('keeps the Warlord-move explanation when both Warbikers limit and 4,000-pt ceiling apply', () => {
    const filler: Unit = {
      ...anyUnit('Pad'),
      id: 'pad',
      basePoints: 3900,
      totalPoints: 3900,
    };
    const before = army('Orks', {
      characters: [led(ork('Wazdakka Gutsmek'))],
      otherDatasheets: [...bikes(4), filler],
    });
    const result = add(before, ork('Ghazghkull Thraka'));
    expect(result.army).toBe(before);
    expect(result.error).toBe(
      'Ghazghkull Thraka must be your Warlord, which takes the mark off Wazdakka Gutsmek. An army can have no more than 3 Warbikers units.'
    );
  });
});

describe('an edition without Warlord rules', () => {
  it('marks and refuses nothing', () => {
    const unit = { id: 'g', name: 'Ghazghkull Thraka', role: 'HQ' } as Unit;
    const other = { id: 'w', name: 'Warboss', role: 'HQ' } as Unit;
    const eleventh = {
      ...army('Orks', { characters: [led(other)] }),
      edition: '11th' as ArmyEdition,
    };
    const added = addUnit(eleventh, 'Characters', unit);
    expect(warlords(added.army)).toEqual(['Warboss']);
    expect(added.notice).toBeNull();
    expect(makeWarlord(added.army, 'g').error).toBeNull();
    expect(deleteUnit(added.army, 'w').notice).toBeNull();
  });
});

describe('inPlayOnly duplicate blocking (task 27.10)', () => {
  it('refuses to duplicate an inPlayOnly unit and returns the same army object', () => {
    const retired = {
      ...anyUnit('Retired Unit'),
      id: 'retired-1',
      role: 'ELITES' as const,
      inPlayOnly: true,
    };
    const before = army('Space Marines', { otherDatasheets: [retired] });
    const result = duplicateUnit(before, 'Other Datasheets', copyArmyUnit(retired));
    expect(result.army).toBe(before);
    expect(result.error).toBe("Retired Unit can't be duplicated because it is no longer offered.");
    expect(result.notice).toBeNull();
  });

  it('still duplicates ordinary units normally', () => {
    const normal = {
      ...anyUnit('Ordinary Squad'),
      id: 'ord-1',
      role: 'ELITES' as const,
    };
    const before = army('Space Marines', { otherDatasheets: [normal] });
    const result = duplicateUnit(before, 'Other Datasheets', copyArmyUnit(normal));
    expect(result.error).toBeNull();
    expect(result.army.otherDatasheets).toHaveLength(2);
  });
});

describe('deleteUnit orphan attachment cleanup (task 28.53)', () => {
  it('clears attachedToUnitId on attached Leaders and Supports when their Bodyguard is deleted', () => {
    const bodyguard: Unit = { ...anyUnit('Intercessors'), id: 'bg-1', role: 'TROOPS' };
    const leader: Unit = {
      ...anyUnit('Captain'),
      id: 'ldr-1',
      role: 'HQ',
      isLeader: true,
      attachedToUnitId: 'bg-1',
    };
    const support: Unit = {
      ...anyUnit('Apothecary'),
      id: 'sup-1',
      role: 'HQ',
      isSupport: true,
      attachedToUnitId: 'bg-1',
    };
    const before: Army = {
      ...army('Space Marines', { characters: [leader, support], battleline: [bodyguard] }),
      edition: '11th',
    };
    const deleted = deleteUnit(before, 'bg-1');
    expect(deleted.error).toBeNull();
    expect(deleted.army.battleline).toHaveLength(0);
    expect(deleted.army.characters[0].attachedToUnitId).toBeUndefined();
    expect(deleted.army.characters[1].attachedToUnitId).toBeUndefined();
  });
});
