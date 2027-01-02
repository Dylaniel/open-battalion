// The whole run: find the data repo, read the sources, match, build the faction files and write
// them with both reports.

import fs from 'node:fs';
import path from 'node:path';
import { resolveDataSource } from '../link-data.mjs';
import type { Alias } from './aliases';
import { chaosTitanPackCard, readFactionPacks } from './factionPack';
import type { FactionPackCard } from './factionPack';
import { chaptersOf, gdcFaction, kdcFaction, wahapediaFaction } from './factions';
import { readGdc } from './gdc';
import type { GdcUnit } from './gdc';
import { readKdc } from './kdc';
import type { KdcUnit } from './kdc';
import { loadSources } from './load';
import type { Sources } from './load';
import { matchUnits } from './match';
import type { OfficialUnit } from './official';
import { collectOfficial } from './official';
import { outputFolder, parseOptions } from './options';
import { writeFolder, writeOutputs } from './output';
import { reportJson, reportMarkdown, summaries } from './report';
import type { ReportInput } from './report';
import { buildFactions } from './unit/faction';
import { gapJson, gapMarkdown } from './unit/gapReport';
import { buildRules } from './rules/build';
import { rulesReportJson, rulesReportMarkdown } from './rules/report';
import { normaliseName } from './text';
import type { SourceRecordRef } from './types';
import { readWahapedia } from './wahapedia';
import type { WahaUnit } from './wahapedia';

export function kdcRef(unit: KdcUnit): SourceRecordRef {
  return {
    source: 'kdc',
    ref: `${unit.folder}/${unit.id}`,
    name: unit.name,
    faction: kdcFaction(unit.folder, unit.factionKeywords),
    filedUnder: unit.folder,
    officialIds: unit.officialIds,
    chapters: chaptersOf(unit.factionKeywords),
  };
}

export function gdcRef(unit: GdcUnit): SourceRecordRef {
  return {
    source: 'gdc',
    ref: `${unit.file}:${unit.id}`,
    name: unit.name,
    faction: gdcFaction(unit.file),
    filedUnder: unit.file,
    officialIds: [],
  };
}

export function wahaRef(unit: WahaUnit): SourceRecordRef {
  const keywords = unit.keywords.filter((k) => k.faction).map((k) => k.keyword);
  const faction = wahapediaFaction(unit.factionId, keywords);
  return {
    source: 'wahapedia',
    ref: unit.id,
    name: unit.name,
    faction,
    filedUnder: unit.factionId === 'SM' ? `SM (${faction})` : unit.factionId,
    officialIds: [],
  };
}

/** Matches official faction pack cards to official units, including Chaos Titans. */
export function matchFactionPacks(
  official: OfficialUnit[],
  cards: FactionPackCard[],
  aliases: Alias[]
): Map<string, FactionPackCard> {
  const byKey = new Map<string, FactionPackCard[]>();
  for (const card of cards) {
    const key = `${card.faction}/${normaliseName(card.name)}`;
    const list = byKey.get(key) ?? [];
    list.push(card);
    byKey.set(key, list);
  }
  const out = new Map<string, FactionPackCard>();
  for (const unit of official) {
    const alias = aliases.find(
      (a) =>
        a.source === 'faction-pack' &&
        a.faction === unit.faction &&
        normaliseName(a.official) === normaliseName(unit.name)
    );
    const wanted = alias ? alias.sourceName : unit.name;
    let candidates = byKey.get(`${unit.faction}/${normaliseName(wanted)}`) ?? [];
    if (candidates.length === 1) {
      out.set(unit.id, candidates[0]);
      continue;
    }
    // Chaos Titans (`chaos-titan-legions`) match the loyalist card in `adeptus_titanicus.txt`
    // stripping leading `Chaos `, with keyword Imperium -> Chaos and Adeptus Titanicus -> Titanicus Traitoris.
    if (unit.faction === 'chaos-titan-legions' && /^chaos\s+/i.test(unit.name)) {
      const loyalName = unit.name.replace(/^chaos\s+/i, '');
      candidates = byKey.get(`titan-legions/${normaliseName(loyalName)}`) ?? [];
      if (candidates.length === 1) {
        out.set(unit.id, chaosTitanPackCard(candidates[0], unit.name));
      }
    }
  }
  return out;
}

export function readSources(sources: Sources) {
  const official = collectOfficial(sources.pages);
  const kdc = readKdc(sources.kdcFolders, sources.kdcAbilities);
  const gdc = readGdc(sources.gdcFiles);
  const waha = readWahapedia(sources.wahaTables);
  const packCards = readFactionPacks(sources.factionPacks ?? []);
  const packByUnit = matchFactionPacks(official.units, packCards, sources.aliases);
  const unitAliases = sources.aliases.filter((a) => a.source !== 'faction-pack');
  const match = matchUnits(
    official.units,
    { kdc: kdc.units.map(kdcRef), gdc: gdc.units.map(gdcRef), wahapedia: waha.units.map(wahaRef) },
    unitAliases
  );
  return { official, kdc, gdc, waha, packCards, packByUnit, match };
}

export function buildReport(sources: Sources, read = readSources(sources)): ReportInput {
  const { official, kdc, gdc, waha, match } = read;
  return {
    match,
    official,
    problems: [
      ...sources.pages.flatMap((p) => p.problems),
      ...official.problems,
      ...kdc.problems,
      ...gdc.problems,
      ...waha.problems,
    ],
    excluded: { combatPatrol: kdc.combatPatrol, virtual: waha.virtual },
    unresolved: kdc.units
      .filter((u) => u.unresolved.length)
      .map((u) => ({ ref: `${u.folder}/${u.id}`, ids: u.unresolved })),
  };
}

/** `--data <dir>` names the data repo; otherwise it is found as `npm run link:data` finds it. */
export function findDataRoot(repoRoot: string, explicit?: string): string {
  const root = explicit ? path.resolve(explicit) : path.dirname(resolveDataSource(repoRoot));
  if (!fs.existsSync(path.join(root, '11th', 'sources'))) {
    throw new Error(`${root} holds no 11th/sources/ folder`);
  }
  return root;
}

export function run(repoRoot: string, args: string[], log: (line: string) => void): void {
  const options = parseOptions(args);
  const dataRoot = findDataRoot(repoRoot, options.data);
  const out = options.out === undefined ? null : outputFolder(options.out, repoRoot, dataRoot);
  const sources = loadSources(dataRoot, options.factions);
  const read = readSources(sources);
  const report = buildReport(sources, read);
  const factions = buildFactions(
    {
      match: read.match,
      official: read.official.units,
      packByUnit: read.packByUnit,
      kdc: read.kdc.units,
      gdc: read.gdc.units,
      waha: read.waha.units,
      updates: sources.updates,
      rulings: sources.rulings,
      weaponNames: sources.weaponNames,
      wargearNames: sources.wargearNames,
    },
    options.factions
  );
  const rules = sources.wahaRulesTables
    ? buildRules(
        {
          pages: sources.pages,
          kdcRulesFolders: sources.kdcRulesFolders ?? [],
          kdcCoreStratagems: sources.kdcCoreStratagems ?? [],
          kdcAllies: sources.kdcAllies ?? [],
          gdcFiles: sources.gdcFiles,
          wahaRulesTables: sources.wahaRulesTables,
          wahaAbilities: sources.wahaTables.Abilities,
          ruleNames: sources.ruleNames ?? [],
          official: read.official.units,
          match: read.match,
          kdcUnits: read.kdc.units,
          wahaUnits: read.waha.units,
          factionFiles: factions.files,
          updates: sources.updates,
        },
        options.factions
      )
    : null;
  const outputs = [
    { relative: 'reports/matching.json', content: reportJson(report) },
    { relative: 'reports/matching.md', content: reportMarkdown(report) },
    ...factions.files.map((file) => ({
      relative: `factions/${file.faction}.json`,
      content: `${JSON.stringify(file, null, 2)}\n`,
    })),
    { relative: 'reports/gaps-and-conflicts.json', content: gapJson(factions) },
    { relative: 'reports/gaps-and-conflicts.md', content: gapMarkdown(factions) },
    ...(rules
      ? [
          {
            relative: 'rules/core.json',
            content: `${JSON.stringify(rules.core, null, 2)}\n`,
          },
          ...rules.factions.map((file) => ({
            relative: `rules/${file.faction}.json`,
            content: `${JSON.stringify(file, null, 2)}\n`,
          })),
          {
            relative: 'reports/rules-gaps-and-conflicts.json',
            content: rulesReportJson(rules.report),
          },
          {
            relative: 'reports/rules-gaps-and-conflicts.md',
            content: rulesReportMarkdown(rules.report),
          },
        ]
      : []),
  ];
  if (out === null) writeOutputs(dataRoot, outputs);
  else writeFolder(out, outputs);
  const where = out === null ? '11th' : out;
  log('faction: official | matched/ambiguous/unmatched in 40kdc, game-datacards, Wahapedia');
  for (const s of summaries(report.match)) {
    const cells = [s.sources.kdc, s.sources.gdc, s.sources.wahapedia];
    log(
      `${s.faction}: ${s.official} | ${cells.map((c) => `${c.matched}/${c.ambiguous}/${c.unmatched}`).join('  ')}`
    );
  }
  log(`${report.match.units.length} official units, ${report.problems.length} unexpected items`);
  log(`wrote ${where}/reports/matching.json and matching.md`);
  for (const file of factions.files) log(`${file.faction}: ${file.units.length} units written`);
  log(`${factions.items.length} items in ${where}/reports/gaps-and-conflicts.json`);
  if (rules) {
    log(
      `wrote ${where}/rules/core.json (${rules.core.stratagems.length} core stratagems), ` +
        `${rules.factions.length} faction rules files, and ` +
        `${rules.report.items.length} items in ${where}/reports/rules-gaps-and-conflicts.json`
    );
  }
}
