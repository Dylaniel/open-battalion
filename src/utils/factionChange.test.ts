import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getEdition } from '../editions/registry';
import type { Army, Unit } from '../types/army';
import { applyArmyEdit, buildNewArmy } from './armyForm';
import { getArmyUnits } from './armyDefinitions';
import { importArmy } from './armyImport';
import { serializeArmy } from './armyIO';
import { getChapterOverlay } from './chapterRoster';
import {
  createFactionChangeGate,
  findForeignUnits,
  formatFactionChangeRefusal,
  formatRosterLoadRefusal,
  getChangedRoster,
  getForeignUnitWarnings,
} from './factionChange';
import type { FactionChangeGate } from './factionChange';
import { FakeStorage } from './fakeStorage';
import { loadArmiesFromStorage, saveArmiesToStorage } from './storedArmies';
import type { FactionSelection } from './subFactions';
import { toStoredArmy } from './storedArmyHydration';
import {
  createRealDataLoader,
  findRealUnit,
  HAS_REAL_DATA,
  loadRealFactionSync,
} from './testRealData';
import { createArmyUnit, getFactionDataSlug } from './unitUtils';
import { loadUnits, viewPickerUnits } from '../hooks/factionUnitsDecision';

/** A made-up datasheet or army unit: only what the check reads matters. */
const unit = (name: string, extra: Partial<Unit> = {}): Unit => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name,
  faction: 'Orks',
  role: 'ELITES',
  basePoints: 0,
  stats: { movement: 0, toughness: 0, save: 0, wounds: 0, leadership: 0, objectiveControl: 0 },
  options: [],
  weapons: [],
  abilities: [],
  ...extra,
});

const armyOf = (faction: string, units: Unit[] = [], extra: Partial<Army> = {}): Army => ({
  id: 'army',
  ...buildNewArmy(
    {
      armyName: 'Test',
      faction,
      subFaction: undefined,
      detachment: 'Any',
      points: 2000,
      note: '',
    },
    '10th'
  ),
  otherDatasheets: units,
  ...extra,
});

const names = (units: Unit[]): string[] => units.map((u) => u.name);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('findForeignUnits', () => {
  const roster = [
    unit('Shared Squad'),
    unit('Allied Walker', { allyGroup: 'titan' }),
    unit('Test Generic', { faction: 'Space Marines' }),
    unit('Twin Squad', { id: 'twin-squad' }),
    unit('Captain’s Guard'),
    unit('Old Walker [Legends]'),
  ];

  it('takes shared, allied and generic datasheets, and refuses one of another chapter only', () => {
    const army = armyOf('Orks', [
      unit('Shared Squad'),
      unit('Allied Walker'),
      unit('Test Generic'),
      unit('Chapter Hero'),
    ]);
    expect(names(findForeignUnits(army, roster))).toEqual(['Chapter Hero']);
  });

  it('matches by name under another id, whatever the case or apostrophe', () => {
    const army = armyOf('Orks', [
      unit('Twin Squad', { id: 'twin-squad-2', datasheetId: 'twin-squad-2' }),
      unit("CAPTAIN'S GUARD"),
    ]);
    expect(findForeignUnits(army, roster)).toEqual([]);
  });

  it('tells a [Legends] datasheet from the other one of its name', () => {
    const army = armyOf('Orks', [unit('Old Walker'), unit('Shared Squad [Legends]')]);
    expect(names(findForeignUnits(army, roster))).toEqual(['Old Walker', 'Shared Squad [Legends]']);
  });

  it('counts a datasheet the picker hides as the roster’s own', () => {
    const hidden = unit('Hidden Hero', { inPlayOnly: true });
    expect(findForeignUnits(armyOf('Orks', [unit('Hidden Hero')]), [hidden])).toEqual([]);
  });

  it('never counts a unit whose datasheet is missing', () => {
    const army = armyOf('Orks', [unit('Gone Squad', { missingDatasheet: true })]);
    expect(findForeignUnits(army, [])).toEqual([]);
  });

  it('looks in every section', () => {
    const army = armyOf('Orks', [], {
      characters: [unit('A')],
      battleline: [unit('B')],
      dedicatedTransports: [unit('C')],
      otherDatasheets: [unit('D')],
      alliedUnits: [unit('E')],
    });
    expect(names(findForeignUnits(army, []))).toEqual(['A', 'B', 'C', 'D', 'E']);
  });
});

describe('formatFactionChangeRefusal', () => {
  const orks = { edition: '10th' as const, roster: 'Orks' };
  const tail = (them: string): string =>
    ` Delete ${them} from the army first, or keep the current faction or chapter.`;

  it('names one unit', () => {
    expect(formatFactionChangeRefusal(orks, [unit('A')])).toBe(`Orks can't take A.${tail('it')}`);
  });

  it('names a datasheet held twice once', () => {
    expect(formatFactionChangeRefusal(orks, [unit('A'), unit('A')])).toBe(
      `Orks can't take A.${tail('them')}`
    );
  });

  it('names several', () => {
    expect(formatFactionChangeRefusal(orks, [unit('A'), unit('B'), unit('C')])).toBe(
      `Orks can't take A, B and C.${tail('them')}`
    );
  });

  it('names the first three of many and says how many more', () => {
    const many = ['A', 'B', 'C', 'D', 'E'].map((name) => unit(name));
    expect(formatFactionChangeRefusal(orks, many)).toBe(
      `Orks can't take A, B, C and 2 more.${tail('them')}`
    );
  });
});

describe('getChangedRoster', () => {
  const marines = armyOf('Space Marines', [], { subFaction: 'Blood Angels' });

  it('is null when the roster stays the same', () => {
    expect(
      getChangedRoster(marines, { faction: 'Space Marines', subFaction: 'Blood Angels' })
    ).toBeNull();
    expect(getChangedRoster(armyOf('Orks'), { faction: 'Orks' })).toBeNull();
  });

  it('is the new chapter, faction, or the faction when the chapter is taken off', () => {
    expect(getChangedRoster(marines, { faction: 'Orks' })).toEqual({
      edition: '10th',
      roster: 'Orks',
    });
    expect(getChangedRoster(marines, { faction: 'Space Marines' })).toEqual({
      edition: '10th',
      roster: 'Space Marines',
    });
    expect(
      getChangedRoster(marines, { faction: 'Space Marines', subFaction: 'Space Wolves' })
    ).toEqual({ edition: '10th', roster: 'Space Wolves' });
  });
});

describe('createFactionChangeGate', () => {
  const orks: FactionSelection = { faction: 'Orks' };

  /** A gate over a loader whose loads are settled by hand, with a record of what happened. */
  const setUp = (army: Army = armyOf('Necrons', [unit('Shared Squad')])) => {
    const current = { army };
    const loads: { resolve: (units: Unit[]) => void; reject: (error: Error) => void }[] = [];
    const load = vi.fn(
      () =>
        new Promise<Unit[]>((resolve, reject) => {
          loads.push({ resolve, reject });
        })
    );
    const checking: boolean[] = [];
    const save = vi.fn();
    const refuse = vi.fn();
    const gate: FactionChangeGate = createFactionChangeGate((next) => checking.push(next), load);
    const submit = (selection: FactionSelection = orks): Promise<void> =>
      gate.submit({ getArmy: () => current.army, selection, save, refuse });
    return { current, loads, load, checking, save, refuse, gate, submit };
  };

  it('saves an unchanged roster at once, without loading, also with units it would not take', () => {
    const t = setUp(armyOf('Orks', [unit('Some Other Faction’s Hero')]));
    void t.submit();
    expect(t.save).toHaveBeenCalledTimes(1);
    expect(t.save).toHaveBeenCalledWith(null);
    expect(t.load).not.toHaveBeenCalled();
    expect(t.checking).toEqual([]);
  });

  it('saves once the new roster has loaded and takes every unit', async () => {
    const t = setUp();
    const done = t.submit();
    expect(t.save).not.toHaveBeenCalled();
    expect(t.checking).toEqual([true]);
    const loaded = [unit('Shared Squad')];
    t.loads[0].resolve(loaded);
    await done;
    expect(t.load).toHaveBeenCalledWith('Orks', '10th');
    expect(t.save).toHaveBeenCalledTimes(1);
    expect(t.save.mock.calls[0][0]).toBe(loaded);
    expect(t.refuse).not.toHaveBeenCalled();
    expect(t.checking).toEqual([true, false]);
  });

  it('refuses a unit the new roster lacks', async () => {
    const t = setUp();
    const done = t.submit();
    t.loads[0].resolve([unit('Else')]);
    await done;
    expect(t.save).not.toHaveBeenCalled();
    expect(t.refuse).toHaveBeenCalledWith(
      "Orks can't take Shared Squad. Delete it from the army first, or keep the current faction or chapter."
    );
  });

  it('judges a picker-hidden datasheet by the roster it changes to', async () => {
    const army = armyOf('Necrons', [unit('Hidden Hero', { inPlayOnly: true })]);
    const has = setUp(army);
    const allowed = has.submit();
    has.loads[0].resolve([unit('Hidden Hero', { inPlayOnly: true })]);
    await allowed;
    expect(has.save).toHaveBeenCalledTimes(1);
    expect(has.refuse).not.toHaveBeenCalled();

    const lacks = setUp(army);
    const refused = lacks.submit();
    lacks.loads[0].resolve([unit('Else')]);
    await refused;
    expect(lacks.save).not.toHaveBeenCalled();
    expect(lacks.refuse.mock.calls[0][0]).toContain("Orks can't take Hidden Hero.");
  });

  it('refuses when the roster can not be loaded, and a later try works', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = setUp();
    const first = t.submit();
    t.loads[0].reject(new Error('offline'));
    await first;
    expect(t.save).not.toHaveBeenCalled();
    expect(t.refuse).toHaveBeenCalledWith(
      formatRosterLoadRefusal({ edition: '10th', roster: 'Orks' })
    );
    expect(t.checking).toEqual([true, false]);

    const second = t.submit();
    t.loads[1].resolve([unit('Shared Squad')]);
    await second;
    expect(t.save).toHaveBeenCalledTimes(1);
  });

  it('refuses a failed load for an army with no units too', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = setUp(armyOf('Necrons'));
    const done = t.submit();
    t.loads[0].reject(new Error('offline'));
    await done;
    expect(t.save).not.toHaveBeenCalled();
    expect(t.refuse).toHaveBeenCalledTimes(1);
  });

  it('ignores a second submit while it waits', async () => {
    const t = setUp();
    const done = t.submit();
    await t.submit();
    expect(t.load).toHaveBeenCalledTimes(1);
    t.loads[0].resolve([unit('Shared Squad')]);
    await done;
    expect(t.save).toHaveBeenCalledTimes(1);
  });

  it('does nothing with a result or a failure that arrives after a cancel', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const settle of ['resolve', 'reject'] as const) {
      const t = setUp();
      const done = t.submit();
      t.gate.cancel();
      expect(t.checking).toEqual([true, false]);
      if (settle === 'resolve') t.loads[0].resolve([unit('Shared Squad')]);
      else t.loads[0].reject(new Error('offline'));
      await done;
      expect(t.save).not.toHaveBeenCalled();
      expect(t.refuse).not.toHaveBeenCalled();
      expect(t.checking).toEqual([true, false]);
    }
  });

  it('lets only the newest check act, however late the dropped one arrives', async () => {
    const t = setUp();
    const first = t.submit();
    t.gate.cancel();
    const second = t.submit({ faction: 'Tyranids' });
    t.loads[0].resolve([unit('Shared Squad')]);
    await first;
    expect(t.save).not.toHaveBeenCalled();
    expect(t.checking).toEqual([true, false, true]);
    t.loads[1].resolve([unit('Else')]);
    await second;
    expect(t.save).not.toHaveBeenCalled();
    expect(t.refuse).toHaveBeenCalledTimes(1);
  });

  it('judges the army as it is when the roster arrives', async () => {
    const t = setUp();
    const done = t.submit();
    t.current.army = armyOf('Necrons', [unit('Added Elsewhere')]);
    t.loads[0].resolve([unit('Shared Squad')]);
    await done;
    expect(t.save).not.toHaveBeenCalled();
    expect(t.refuse.mock.calls[0][0]).toContain('Added Elsewhere');
  });

  it('saves when the army got the chosen roster meanwhile', async () => {
    const t = setUp();
    const done = t.submit();
    t.current.army = armyOf('Orks', [unit('Added Elsewhere')]);
    t.loads[0].resolve([]);
    await done;
    expect(t.save).toHaveBeenCalledTimes(1);
    expect(t.save).toHaveBeenCalledWith(null);
  });
});

describe('getForeignUnitWarnings', () => {
  const army = armyOf('Orks', [unit('A'), unit('B'), unit('C'), unit('D'), unit('D')]);
  const ready = { rosterUnits: [unit('A')], loading: false };

  it('is one line naming every unit the roster lacks, each datasheet once', () => {
    expect(getForeignUnitWarnings(army, ready)).toEqual([
      { kind: 'wrong-roster', message: "Orks can't take B, C and D." },
    ]);
  });

  it('is absent when every unit belongs', () => {
    expect(getForeignUnitWarnings(armyOf('Orks', [unit('A')]), ready)).toEqual([]);
  });

  it('says nothing of a datasheet the picker hides in the army’s own roster', () => {
    const hidden = unit('Hidden Hero', { inPlayOnly: true });
    expect(
      getForeignUnitWarnings(armyOf('Orks', [hidden]), { rosterUnits: [hidden], loading: false })
    ).toEqual([]);
  });

  it('is absent while loading, after a failed load, and without a faction', () => {
    expect(getForeignUnitWarnings(army, { rosterUnits: [], loading: true })).toEqual([]);
    expect(getForeignUnitWarnings(army, { rosterUnits: [], loading: false, failed: true })).toEqual(
      []
    );
    expect(getForeignUnitWarnings({ ...army, faction: '' }, ready)).toEqual([]);
  });
});

describe.skipIf(!HAS_REAL_DATA)('the real public data', () => {
  const edition = getEdition('10th');
  const chapters = edition.subFactions['Space Marines'];
  const rosters = [...edition.factions, ...chapters];
  /** Every datasheet of each roster, as `loadRoster` gives it. */
  const full = new Map<string, Unit[]>();

  const parentOf = (roster: string): FactionSelection =>
    chapters.includes(roster)
      ? { faction: 'Space Marines', subFaction: roster }
      : { faction: roster };

  beforeAll(async () => {
    const loader = createRealDataLoader();
    for (const roster of rosters) {
      full.set(roster, await loader.loadRoster(roster, '10th'));
    }
  }, 120_000);

  const unitsOf = (map: Map<string, Unit[]>, roster: string): Unit[] => map.get(roster) ?? [];

  it('gives no warning for any datasheet in an army of its roster, hidden ones included', async () => {
    const loader = createRealDataLoader();
    let compared = 0;
    let hidden = 0;
    for (const roster of rosters) {
      const held = unitsOf(full, roster);
      const loaded = await loadUnits({ edition: '10th', roster }, loader.loadRoster);
      const view = viewPickerUnits({ edition: '10th', roster }, loaded, [], false);
      const army = armyOf('Space Marines', held, parentOf(roster));
      expect(getForeignUnitWarnings(army, view), roster).toEqual([]);
      expect(view.rosterUnits, roster).toHaveLength(held.length);
      compared += held.length;
      hidden += held.filter((u) => u.inPlayOnly === true).length;
    }
    if (process.env.SWEEP) console.log({ rosters: rosters.length, ownUnits: compared, hidden });
    expect(rosters).toHaveLength(34);
    expect(hidden).toBeGreaterThan(0);
  });

  it('keeps a hidden datasheet in rosters that have it, and only there', () => {
    const calgar = unitsOf(full, 'Ultramarines').filter((u) => u.name === 'Marneus Calgar');
    expect(calgar.map((u) => u.inPlayOnly)).toEqual([true]);
    const army = armyOf('Space Marines', calgar, parentOf('Ultramarines'));
    expect(findForeignUnits(army, unitsOf(full, 'Ultramarines'))).toEqual([]);
    expect(names(findForeignUnits(army, unitsOf(full, 'Space Marines')))).toEqual([
      'Marneus Calgar',
    ]);

    const rippers = unitsOf(full, 'Tyranids').filter(
      (u) => u.name === 'Ripper Swarms (Parasite of Mortrex)'
    );
    expect(rippers.map((u) => u.inPlayOnly)).toEqual([true]);
    const swarm = armyOf('Tyranids', rippers);
    expect(findForeignUnits(swarm, unitsOf(full, 'Genestealer Cults'))).toEqual([]);
    expect(findForeignUnits(swarm, unitsOf(full, 'Orks'))).toHaveLength(1);
  });

  it('refuses every chapter’s own units in another chapter and in Space Marines', () => {
    const marines = new Set(unitsOf(full, 'Space Marines').map((u) => u.name));
    let pairs = 0;
    let compared = 0;
    for (const chapter of chapters) {
      const own = loadRealFactionSync(getFactionDataSlug(chapter)).filter(
        (u) => !marines.has(u.name)
      );
      const army = armyOf('Space Marines', own, { subFaction: chapter });
      for (const other of ['Space Marines', ...chapters]) {
        if (other === chapter) continue;
        const foreign = findForeignUnits(army, unitsOf(full, other));
        expect(names(foreign), `${chapter} in ${other}`).toEqual(names(own));
        pairs += 1;
        compared += own.length;
      }
    }
    if (process.env.SWEEP) console.log({ chapterPairs: pairs, chapterUnitComparisons: compared });
    expect(compared).toBeGreaterThan(0);
  });

  it('accepts every shared Space Marines unit in each chapter', () => {
    let compared = 0;
    for (const chapter of chapters) {
      const excluded = new Set(getChapterOverlay(chapter, '10th')?.excludedBaseUnitIds);
      const shared = unitsOf(full, 'Space Marines').filter((u) => !excluded.has(u.id));
      const army = armyOf('Space Marines', shared);
      expect(findForeignUnits(army, unitsOf(full, chapter)), chapter).toEqual([]);
      compared += shared.length;
    }
    if (process.env.SWEEP) console.log({ chapters: chapters.length, sharedComparisons: compared });
    expect(compared).toBeGreaterThan(0);
  });

  it('judges every unit against every roster without failing', () => {
    let pairs = 0;
    let compared = 0;
    let refused = 0;
    for (const from of rosters) {
      const army = armyOf('Space Marines', unitsOf(full, from), parentOf(from));
      for (const to of rosters) {
        if (to === from) continue;
        refused += findForeignUnits(army, unitsOf(full, to)).length;
        compared += unitsOf(full, from).length;
        pairs += 1;
      }
    }
    if (process.env.SWEEP) console.log({ pairs, compared, refused });
    expect(pairs).toBe(34 * 33);
    expect(refused).toBeGreaterThan(0);
    expect(refused).toBeLessThan(compared);
  });

  it('keeps every unit, its gear and points after an allowed change', async () => {
    const loader = createRealDataLoader();
    const sheets = unitsOf(full, 'Space Marines');
    const add = (id: string): Unit => createArmyUnit(findRealUnit(sheets, id));
    const army = armyOf('Space Marines', [add('redemptor-dreadnought')], {
      characters: [add('captain')],
      battleline: [add('intercessor-squad')],
      dedicatedTransports: [add('rhino')],
    });
    const selection = { faction: 'Space Marines', subFaction: 'Blood Angels' };

    let changed: Army | null = null;
    const refuse = vi.fn();
    await createFactionChangeGate(() => {}, loader.loadRoster).submit({
      getArmy: () => army,
      selection,
      save: () => {
        changed = applyArmyEdit(army, selection);
      },
      refuse,
    });
    expect(refuse).not.toHaveBeenCalled();
    const next = changed as unknown as Army;
    const summary = (of: Army) =>
      getArmyUnits(of).map((u) => [u.datasheetId, u.roster, u.totalPoints, u.composition]);
    expect(summary(next)).toEqual(summary(army));

    const storage = new FakeStorage();
    expect(saveArmiesToStorage(storage, [next])).toBeNull();
    const loaded = await loadArmiesFromStorage(storage, loader.loadRoster);
    expect(toStoredArmy(loaded.armies[0])).toEqual(toStoredArmy(next));
    expect(summary(loaded.armies[0])).toEqual(summary(next));

    const imported = await importArmy(serializeArmy(next), loader.loadRoster);
    if (!imported.ok) throw new Error(imported.error);
    expect(imported.warning).toBeUndefined();
    const reimported: Army = { ...imported.army, id: next.id };
    expect(toStoredArmy(reimported)).toEqual(toStoredArmy(next));
    expect(summary(reimported)).toEqual(summary(next));
  });
});
