// Builds `armyRules` for a faction from game-datacards `rules.army[]`, Wahapedia `Abilities.csv`,
// and `faction`-type abilities appearing on the faction's built unit file. Pure.

import type { CsvRow } from '../csv';
import { FACTIONS, isChapter, SPACE_MARINES } from '../factions';
import type { JsonObject } from '../json';
import { compareText, sorted } from '../text';
import type { FactionFile } from '../unit/faction';
import { idMaker } from '../unit/ids';
import { cleanName, slugify, wordingKey } from '../unit/notation';
import { joinGdcRuleParts, ruleMatchKey, shouldCompleteFromWahapedia, textField } from './match';
import type { ArmyRule, RulesReportItem } from './types';

export interface ArmyRuleBuildResult {
  armyRules: ArmyRule[];
  items: RulesReportItem[];
}

export function buildArmyRules(
  faction: string,
  gdcArmyRules: { file: string; record: JsonObject }[],
  wahaAbilities: CsvRow[],
  unitFile: FactionFile | undefined
): ArmyRuleBuildResult {
  const info = FACTIONS.find((f) => f.slug === faction);
  const gdcFile = info?.gdc ?? null;
  const wahaFactionId = info?.wahapedia ?? null;
  const items: RulesReportItem[] = [];

  // Index gdc rules for this faction file.
  const gdcByKey = new Map<string, { name: string; text: string; hasEmptyTitledPart: boolean }>();
  if (gdcFile) {
    for (const entry of gdcArmyRules) {
      if (entry.file !== gdcFile) continue;
      const name = textField(entry.record, 'name');
      if (!name) continue;
      const key = ruleMatchKey(name);
      if (gdcByKey.has(key)) continue;
      const joined = joinGdcRuleParts(entry.record.rules);
      gdcByKey.set(key, { name: cleanName(name), ...joined });
    }
  }

  // Index faction-type abilities from the built unit file.
  const unitAbilitiesByKey = new Map<
    string,
    { name: string; ids: Set<string>; text: string | null }
  >();
  if (unitFile) {
    for (const unit of unitFile.units) {
      for (const ability of unit.abilities) {
        if (ability.type !== 'faction') continue;
        const key = ruleMatchKey(ability.name);
        const existing = unitAbilitiesByKey.get(key) ?? {
          name: cleanName(ability.name),
          ids: new Set<string>(),
          text: null,
        };
        existing.ids.add(ability.id);
        if (existing.text === null && ability.text && ability.text.trim()) {
          existing.text = ability.text.trim();
        }
        unitAbilitiesByKey.set(key, existing);
      }
    }
  }

  // Index Wahapedia Abilities.csv rows for this faction (or SM for chapters).
  const wahaFactions = new Set<string>();
  if (wahaFactionId) wahaFactions.add(wahaFactionId);
  if (isChapter(faction)) wahaFactions.add(FACTIONS.find((f) => f.slug === SPACE_MARINES)!.wahapedia!);
  const wahaByKey = new Map<string, CsvRow[]>();
  for (const row of wahaAbilities) {
    if (!wahaFactions.has(row.faction_id) || !row.name.trim()) continue;
    const key = ruleMatchKey(row.name);
    const list = wahaByKey.get(key) ?? [];
    list.push(row);
    wahaByKey.set(key, list);
  }

  // Union of gdc rules.army[] and unit file faction abilities not matched by match key.
  const allKeys = sorted(
    new Set([...Array.from(gdcByKey.keys()), ...Array.from(unitAbilitiesByKey.keys())])
  );
  const nextId = idMaker();
  const built: ArmyRule[] = [];

  for (const key of allKeys) {
    const gdc = gdcByKey.get(key);
    const fromUnits = unitAbilitiesByKey.get(key);
    const wahaRows = wahaByKey.get(key) ?? [];
    const displayName = gdc?.name ?? fromUnits?.name ?? cleanName(wahaRows[0]?.name ?? key);
    const id = nextId(slugify(displayName));

    // Resolve Wahapedia description, deduping identical rows and reporting differing ones.
    let wahaText: string | null = null;
    if (wahaRows.length > 0) {
      const nonEmpty = wahaRows.filter((r) => (r.description ?? '').trim());
      if (nonEmpty.length > 0) {
        const distinct = new Map<string, string>();
        for (const r of nonEmpty) {
          const wk = wordingKey(r.description);
          if (!distinct.has(wk)) distinct.set(wk, r.description.trim());
        }
        const values = Array.from(distinct.values());
        wahaText = values[0];
        if (values.length > 1) {
          items.push({
            scope: 'army-rule',
            faction,
            unit: id,
            unitName: displayName,
            category: 'note',
            kind: 'rule-rows-differ',
            path: `armyRules[${id}].text`,
            detail: `Wahapedia has ${values.length} differing rows for "${displayName}"; the first is kept`,
          });
        }
      }
    }

    let text: string | null = null;
    let textSource: ArmyRule['textSource'] = null;
    if (gdc && gdc.text) {
      if (wahaText && shouldCompleteFromWahapedia(gdc.text, wahaText, gdc.hasEmptyTitledPart)) {
        text = wahaText;
        textSource = 'wahapedia';
        items.push({
          scope: 'army-rule',
          faction,
          unit: id,
          unitName: displayName,
          category: 'note',
          kind: 'text-completed',
          path: `armyRules[${id}].text`,
          detail: gdc.hasEmptyTitledPart
            ? 'game-datacards has an empty titled part; completed from Wahapedia'
            : 'game-datacards text is a strict substring of Wahapedia; completed from Wahapedia',
        });
      } else {
        text = gdc.text;
        textSource = 'gdc';
        if (wahaText && wordingKey(gdc.text) !== wordingKey(wahaText)) {
          items.push({
            scope: 'army-rule',
            faction,
            unit: id,
            unitName: displayName,
            category: 'disagreement',
            kind: 'rules-wording',
            path: `armyRules[${id}].text`,
            values: { gdc: gdc.text, wahapedia: wahaText },
            result: gdc.text,
          });
        }
      }
    } else if (wahaText) {
      text = wahaText;
      textSource = 'wahapedia';
    } else if (fromUnits?.text) {
      text = fromUnits.text;
      textSource = 'unit';
    } else {
      items.push({
        scope: 'army-rule',
        faction,
        unit: id,
        unitName: displayName,
        category: 'gap',
        kind: 'no-rules-text',
        path: `armyRules[${id}].text`,
        detail: 'no source provides rules text for this army rule',
      });
    }

    if (!gdc && fromUnits) {
      items.push({
        scope: 'army-rule',
        faction,
        unit: id,
        unitName: displayName,
        category: 'disagreement',
        kind: 'rules-presence',
        path: `armyRules[${id}]`,
        values: { gdc: '(no row)', wahapedia: wahaText ? displayName : '(no row)' },
        result: null,
        detail: 'present as a faction ability on unit datasheets but absent from game-datacards rules.army',
      });
    }

    built.push({
      id,
      name: displayName,
      text,
      textSource,
      unitAbilityIds: fromUnits ? sorted(fromUnits.ids) : [],
    });
  }

  built.sort((a, b) => compareText(a.id, b.id));
  return { armyRules: built, items };
}
