import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Army, Unit } from '../types/army';
import { getEdition } from '../editions/registry';
import { serializeArmy } from './armyIO';
import { importArmy } from './armyImport';
import { loadRoster } from './rosterLoader';
import { buildRosterIndex, hydrateArmyWithRosters, toStoredArmy } from './storedArmyHydration';
import { formatFactionLabel, getDetachmentOptions, isStoredChapter } from './subFactions';
import { countUnitItems, itemKeyOf } from './typeItems';
import { getUnitTypeView } from './unitTypeWargear';
import { createArmyUnit, getFactionDataSlug, getSafeUnitPoints } from './unitUtils';
import { effectiveWargear } from './wargearSelection';

const ELEVENTH_FACTIONS_DIR = path.resolve(__dirname, '..', 'data', 'public', '11th', 'factions');

const allRosters = (): { roster: string; faction: string; subFaction?: string }[] => {
  const ed = getEdition('11th');
  const out: { roster: string; faction: string; subFaction?: string }[] = [];
  for (const faction of ed.factions) {
    out.push({ roster: faction, faction });
    for (const sub of ed.subFactions[faction] ?? []) {
      out.push({ roster: sub, faction, subFaction: sub });
    }
  }
  return out;
};

describe('11th edition hydration & round-trip audit', { timeout: 60_000 }, () => {
  it('registers all 30 official 11th MFM factions (25 top-level + 5 Space Marine chapters) with explicit detachments', () => {
    const ed = getEdition('11th');
    expect(ed.selectable).toBe(true);
    expect(ed.factions).toHaveLength(25);
    expect(ed.subFactions['Space Marines']).toEqual([
      'Black Templars',
      'Blood Angels',
      'Dark Angels',
      'Deathwatch',
      'Space Wolves',
    ]);
    expect(allRosters()).toHaveLength(30);

    // Every roster slug matches an exported JSON file in src/data/public/11th/factions/.
    for (const { roster } of allRosters()) {
      const slug = getFactionDataSlug(roster);
      const file = path.join(ELEVENTH_FACTIONS_DIR, `${slug}.json`);
      expect(fs.existsSync(file), `missing ${file} for ${roster}`).toBe(true);
    }

    // Explicit sub-faction detachments: chapters do NOT union SM-only detachments like Blade of Ultramar.
    const smDets = getDetachmentOptions('Space Marines', undefined, '11th');
    const baDets = getDetachmentOptions('Space Marines', 'Blood Angels', '11th');
    const btDets = getDetachmentOptions('Space Marines', 'Black Templars', '11th');
    expect(smDets).toContain('Blade of Ultramar');
    expect(baDets).not.toContain('Blade of Ultramar');
    expect(btDets).not.toContain('Blade of Ultramar');
    expect(baDets).toContain('Angelic Inheritors');
    expect(btDets).not.toContain('Angelic Inheritors');
    expect(btDets).toContain("Marshal's Household");
  });

  it('verifies formatFactionLabel and isStoredChapter for all 5 11th Space Marine chapters (11.02)', () => {
    const ed = getEdition('11th');
    for (const chapter of ed.subFactions['Space Marines'] ?? []) {
      expect(isStoredChapter('Space Marines', chapter, '11th'), chapter).toBe(true);
      expect(
        formatFactionLabel({
          edition: '11th',
          faction: 'Space Marines',
          subFaction: chapter,
        })
      ).toBe(`Space Marines — ${chapter}`);
    }
    expect(isStoredChapter('Space Marines', 'Not A Chapter', '11th')).toBe(false);
    expect(isStoredChapter('Space Marines', '   ', '11th')).toBe(false);
  });

  it('loads all 30 11th rosters, creates every unit, and round-trips through storage and army import with 0 failures', async () => {
    const rosters = allRosters();
    let totalUnits = 0;
    const roundTripErrors: string[] = [];
    const paidShownMismatches: string[] = [];

    for (const { roster, faction, subFaction } of rosters) {
      const units = await loadRoster(roster, '11th');
      expect(units.length, `${roster} should have units`).toBeGreaterThan(0);

      // Verify every Space Marine chapter composes with base Space Marines (e.g. Intercessor Squad).
      if (subFaction !== undefined) {
        expect(
          units.some((u) => u.id === 'intercessor-squad'),
          `${roster} should include composed Space Marines units`
        ).toBe(true);
      }

      const detachments = getDetachmentOptions(faction, subFaction, '11th');
      const index = buildRosterIndex(units);
      const indexes = new Map([[JSON.stringify(['11th', roster]), index]]);

      // For speed, test every unit in its own small army for storage round-trip, and batch import
      // per roster in chunks so all 1,299 units go through `serializeArmy` -> `importArmy`.
      const armyUnits: Unit[] = [];
      for (const sheet of units) {
        totalUnits += 1;
        const created = createArmyUnit(sheet);
        const pts = getSafeUnitPoints(created);
        if (!Number.isFinite(pts) || pts < 0) {
          roundTripErrors.push(`${roster}/${sheet.id}: invalid points ${String(pts)}`);
        }

        // Check every-copy-is-shown (`rows + groups === countUnitItems`) for every paid item (11.22).
        if (
          created.wargearPoints &&
          Object.keys(created.wargearPoints).length > 0 &&
          created.modelGroups
        ) {
          const views = getUnitTypeView(created);
          const comp = created.composition ?? {};
          const eff = effectiveWargear(created, comp, created.wargear);
          const totals = countUnitItems(created, comp, eff);
          for (const itemKey of Object.keys(created.wargearPoints)) {
            const expected = totals.get(itemKey) ?? 0;
            let shown = 0;
            for (const v of views) {
              for (const row of v.items) {
                if (row.key === itemKey) shown += row.count;
              }
              for (const g of v.groups ?? []) {
                for (const opt of g.options) {
                  if (itemKeyOf(opt.name) === itemKey) shown += opt.count;
                }
              }
            }
            if (shown !== expected) {
              paidShownMismatches.push(
                `${roster}/${sheet.id} [${itemKey}]: shown=${shown} expected=${expected}`
              );
            }
          }
        }

        armyUnits.push(created);
      }

      // Single-unit-per-army storage round-trip ensures zero missing datasheets and valid points.
      const baseArmy: Army = {
        id: `test-${getFactionDataSlug(roster)}`,
        armyName: `Test ${roster}`,
        edition: '11th',
        faction,
        ...(subFaction === undefined ? {} : { subFaction }),
        detachment: detachments[0] ?? '',
        detachments: detachments[0] ? [detachments[0]] : [],
        battleSize: 'strike-force',
        points: 2000,
        characters: [],
        battleline: [],
        dedicatedTransports: [],
        otherDatasheets: armyUnits,
        alliedUnits: [],
      };
      const stored = toStoredArmy(baseArmy);
      const hydrated = hydrateArmyWithRosters(stored, indexes);
      if (hydrated.missing.length > 0) {
        roundTripErrors.push(
          `${roster}: missing datasheets ${hydrated.missing.map((m) => m.datasheetId).join(', ')}`
        );
      }

      // Full JSON export -> import round-trip in ceiling-safe batches (<= 3,500 pts).
      let batch: Unit[] = [];
      let batchPts = 0;
      const batches: Unit[][] = [];
      for (const u of armyUnits) {
        const p = getSafeUnitPoints(u);
        if (batch.length > 0 && batchPts + p > 3500) {
          batches.push(batch);
          batch = [];
          batchPts = 0;
        }
        if (p <= 4000) {
          batch.push(u);
          batchPts += p;
        }
      }
      if (batch.length > 0) batches.push(batch);

      for (let i = 0; i < batches.length; i += 1) {
        const chunkArmy: Army = { ...baseArmy, otherDatasheets: batches[i] };
        const json = serializeArmy(chunkArmy);
        const imported = await importArmy(json, (r, e) => loadRoster(r, e));
        if (!imported.ok) {
          roundTripErrors.push(`${roster} batch ${i}: import failed: ${imported.error}`);
        }
      }
    }

    expect(totalUnits).toBeGreaterThanOrEqual(1299);
    expect(paidShownMismatches).toEqual([]);
    expect(roundTripErrors).toEqual([]);
  });

  it('produces 0 false faction-keyword warnings across all 30 rosters and still flags foreign units', async () => {
    const ed = getEdition('11th');
    const falseWarnings: string[] = [];
    for (const { roster, faction, subFaction } of allRosters()) {
      const units = await loadRoster(roster, '11th');
      const detachments = getDetachmentOptions(faction, subFaction, '11th');
      const army: Army = {
        id: `kw-${getFactionDataSlug(roster)}`,
        armyName: `KW ${roster}`,
        edition: '11th',
        faction,
        ...(subFaction === undefined ? {} : { subFaction }),
        detachment: detachments[0] ?? '',
        detachments: detachments[0] ? [detachments[0]] : [],
        battleSize: 'custom',
        points: 2000,
        characters: [],
        battleline: [],
        dedicatedTransports: [],
        otherDatasheets: units.map((u) => createArmyUnit(u)),
        alliedUnits: [],
      };
      const kwWarnings = ed
        .getCompositionWarnings(army)
        .filter((w) => w.kind === 'faction-keyword');
      for (const w of kwWarnings) {
        falseWarnings.push(`${roster}: ${w.message}`);
      }
    }
    expect(falseWarnings).toEqual([]);

    // Foreign unit inside a Space Marines army still triggers faction-keyword.
    const orks = await loadRoster('Orks', '11th');
    const smDets = getDetachmentOptions('Space Marines', undefined, '11th');
    const mixedArmy: Army = {
      id: 'kw-foreign',
      armyName: 'Mixed',
      edition: '11th',
      faction: 'Space Marines',
      detachment: smDets[0] ?? '',
      detachments: smDets[0] ? [smDets[0]] : [],
      battleSize: 'custom',
      points: 2000,
      characters: [],
      battleline: [],
      dedicatedTransports: [],
      otherDatasheets: [createArmyUnit(orks[0])],
      alliedUnits: [],
    };
    const foreignWarnings = ed
      .getCompositionWarnings(mixedArmy)
      .filter((w) => w.kind === 'faction-keyword');
    expect(foreignWarnings).toHaveLength(1);
    expect(foreignWarnings[0].datasheetName).toBe(orks[0].name);
  });

  it('excludes forbidden base Space Marines units from all 5 chapter rosters', async () => {
    const codexOnly = [
      'adrax-agatone',
      'marneus-calgar',
      'roboute-guilliman',
      'chief-librarian-tigurius',
      'wardens-of-ultramar',
    ];
    for (const chapter of [
      'Black Templars',
      'Blood Angels',
      'Dark Angels',
      'Deathwatch',
      'Space Wolves',
    ]) {
      const units = await loadRoster(chapter, '11th');
      const ids = new Set(units.map((u) => u.id));
      for (const forbidden of codexOnly) {
        expect(ids.has(forbidden), `${chapter} should exclude ${forbidden}`).toBe(false);
      }
      if (chapter === 'Black Templars') {
        expect(
          units.filter((u) => (u.keywords ?? []).some((k) => k.toUpperCase() === 'PSYKER'))
        ).toEqual([]);
      }
      if (chapter === 'Deathwatch') {
        expect(ids.has('scout-squad')).toBe(false);
        expect(ids.has('terminator-squad')).toBe(false);
        expect(ids.has('terminator-assault-squad')).toBe(false);
      }
      if (chapter === 'Space Wolves') {
        expect(ids.has('apothecary')).toBe(false);
        expect(ids.has('apothecary-biologis')).toBe(false);
      }
    }
  });
});
