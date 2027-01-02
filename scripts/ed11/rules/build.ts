// Orchestrates building `rules/core.json`, all `rules/<slug>.json`, and the rules report. Pure.

import type { RuleName } from '../aliases';
import { FACTIONS, FACTION_SLUGS } from '../factions';
import { readGdcRules } from '../gdc';
import type { GdcFile } from '../gdc';
import type { GwPage } from '../gwPage';
import type { JsonObject } from '../json';
import { readKdcRules } from '../kdc';
import type { KdcRulesFolder, KdcUnit } from '../kdc';
import type { MatchResult } from '../match';
import type { OfficialUnit } from '../official';
import type { FactionFile } from '../unit/faction';
import { unitSlugs } from '../unit/faction';
import { cleanName } from '../unit/notation';
import { updateLines } from '../unit/updatePage';
import { readWahaRules } from '../wahapedia';
import type { WahaRulesTables, WahaUnit } from '../wahapedia';
import type { CsvRow } from '../csv';
import { buildFactionAllies, validateAllySections } from './allies';
import { buildArmyRules } from './armyRules';
import { buildFactionDetachments, resolveDetachments } from './detachments';
import { RuleNameAliases } from './match';
import { countRulesItems, sortRulesItems } from './report';
import { buildStratagems } from './stratagems';
import type {
  CoreRulesFile,
  FactionRulesFile,
  RulesReportData,
  RulesReportItem,
} from './types';

export interface BuildRulesInput {
  pages: GwPage[];
  kdcRulesFolders: KdcRulesFolder[];
  kdcCoreStratagems: JsonObject[];
  kdcAllies: JsonObject[];
  gdcFiles: GdcFile[];
  wahaRulesTables: WahaRulesTables;
  wahaAbilities: CsvRow[];
  ruleNames: RuleName[];
  official: OfficialUnit[];
  match: MatchResult;
  kdcUnits: KdcUnit[];
  wahaUnits: WahaUnit[];
  factionFiles: FactionFile[];
  updates: Record<string, string>;
}

export interface BuiltRules {
  core: CoreRulesFile;
  factions: FactionRulesFile[];
  report: RulesReportData;
}

export function buildRules(
  input: BuildRulesInput,
  builtFactions: string[] = FACTION_SLUGS
): BuiltRules {
  validateAllySections(input.pages);

  const kdc = readKdcRules(input.kdcRulesFolders, input.kdcCoreStratagems, input.kdcAllies);
  const gdc = readGdcRules(input.gdcFiles);
  const waha = readWahaRules(input.wahaRulesTables, input.wahaAbilities);
  const aliases = new RuleNameAliases(input.ruleNames);
  const slugs = unitSlugs(input.official);

  const kdcUnitsByRef = new Map(input.kdcUnits.map((u) => [`${u.folder}/${u.id}`, u]));
  const wahaUnitsById = new Map(input.wahaUnits.map((u) => [u.id, u]));
  const unitFilesByFaction = new Map(input.factionFiles.map((f) => [f.faction, f]));

  const { owned, sharedByFaction } = resolveDetachments(input.pages);
  const allItems: RulesReportItem[] = [];

  // Core Stratagems.
  const coreResult = buildStratagems({
    scope: 'core',
    faction: '',
    ownerOfficialId: 'core',
    ownerName: 'Core Stratagems',
    pathPrefix: 'stratagems',
    kdc: kdc.coreStratagems,
    gdc: gdc.coreStratagems.map((record) => ({ file: 'core', record })),
    waha: waha.coreStratagems,
    aliases,
  });
  const core: CoreRulesFile = { formatVersion: 1, stratagems: coreResult.stratagems };
  allItems.push(...coreResult.items);

  // Per-faction armyRules & detachments first (allies read points limits from their text).
  const armyRulesByFaction = new Map<string, FactionRulesFile['armyRules']>();
  const detachmentsByFaction = new Map<string, FactionRulesFile['detachments']>();

  for (const faction of builtFactions) {
    const unitFile = unitFilesByFaction.get(faction);
    const armyRes = buildArmyRules(faction, gdc.armyRules, waha.abilities, unitFile);
    armyRulesByFaction.set(faction, armyRes.armyRules);
    allItems.push(...armyRes.items);

    const detRes = buildFactionDetachments(faction, {
      owned,
      kdc,
      gdc,
      waha,
      allOfficialUnits: input.official,
      unitSlugs: slugs,
      match: input.match,
      kdcUnitsByRef,
      wahaUnitsById,
      aliases,
    });
    detachmentsByFaction.set(faction, detRes.detachments);
    allItems.push(...detRes.items);
  }

  // Per-faction allies & file assembly.
  const factions: FactionRulesFile[] = [];
  const detCounts: Record<string, number> = {};
  const enhCounts: Record<string, number> = {};
  const stratCounts: Record<string, number> = {};

  for (const faction of builtFactions) {
    const info = FACTIONS.find((f) => f.slug === faction)!;
    const armyRules = armyRulesByFaction.get(faction) ?? [];
    const detachments = detachmentsByFaction.get(faction) ?? [];
    const sharedDetachments = sharedByFaction.get(faction) ?? [];

    const allyRes = buildFactionAllies(faction, {
      pages: input.pages,
      kdc,
      kdcUnits: input.kdcUnits,
      allOfficialUnits: input.official,
      unitSlugs: slugs,
      unitFilesByFaction,
      armyRulesByFaction,
      detachmentsByFaction,
    });
    allItems.push(...allyRes.items);

    detCounts[faction] = detachments.length;
    enhCounts[faction] = detachments.reduce((sum, d) => sum + d.enhancements.length, 0);
    stratCounts[faction] = detachments.reduce((sum, d) => sum + d.stratagems.length, 0);

    factions.push({
      formatVersion: 1,
      faction,
      name: info.name,
      armyRules,
      detachments,
      sharedDetachments,
      allies: allyRes.allies,
    });
  }

  // Unused ruleNames notes.
  const detOfficialIds = new Set(owned.map((d) => d.card.id));
  for (const entry of aliases.unused()) {
    const scope =
      entry.officialId === 'core'
        ? 'core'
        : detOfficialIds.has(entry.officialId)
          ? 'detachment'
          : 'enhancement';
    allItems.push({
      scope,
      faction: '',
      unit: '',
      unitName: '',
      category: 'note',
      kind: 'rule-name-unused',
      path: '',
      detail: `no rule used the ruleNames alias ${entry.officialId} ${entry.source} "${entry.sourceName}"`,
    });
  }

  // Attach `updatePage` to disagreements (empty/unnamed for `core`).
  const allDetNamesByFaction = new Map<string, string[]>();
  for (const f of factions) {
    allDetNamesByFaction.set(
      f.faction,
      f.detachments.flatMap((d) => [cleanName(d.name), ...d.enhancements.map((e) => cleanName(e.name))])
    );
  }
  const finalItems = sortRulesItems(
    allItems.map((item) => {
      if (item.category !== 'disagreement') return item;
      if (item.scope === 'core' || !item.faction) {
        return { ...item, updatePage: { named: false, lines: [] } };
      }
      const page = input.updates[item.faction];
      const others = allDetNamesByFaction.get(item.faction) ?? [];
      const lines = page && item.unitName ? updateLines(page, cleanName(item.unitName), others) : [];
      return { ...item, updatePage: { named: lines.length > 0, lines } };
    })
  );

  const report: RulesReportData = {
    counts: countRulesItems(finalItems),
    detachments: detCounts,
    enhancements: enhCounts,
    stratagems: stratCounts,
    coreStratagems: core.stratagems.length,
    items: finalItems,
  };

  return { core, factions, report };
}
