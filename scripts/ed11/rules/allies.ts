// Builds `allies` for each faction (FORMAT.md fixed 8 official ally sections & Q9 overrides). Pure.

import { FACTIONS, isChapter, SPACE_MARINES } from '../factions';
import type { GwPage, GwUnit } from '../gwPage';
import { isObject } from '../json';
import type { JsonObject } from '../json';
import type { KdcRulesData, KdcUnit } from '../kdc';
import type { OfficialUnit } from '../official';
import { compareText, sorted } from '../text';
import { idMaker } from '../unit/ids';
import type { SlugIndex } from '../unit/links';
import { cleanName, looseKey, slugify } from '../unit/notation';
import type { CopyPointBracket } from '../unit/points';
import { isExtraCost, parseSquad } from '../unit/squads';
import type { ModelType } from '../unit/models';
import type { FactionFile } from '../unit/faction';
import type { Ally, AllyPaidWargear, AllyPointsLimits, AllyUnit, ArmyRule, Detachment, RulesReportItem } from './types';

/** Fixed table of the 8 official ally sections (FORMAT.md "## Rules files" -> "Ally"). */
export const OFFICIAL_ALLY_SECTIONS: ReadonlyArray<{
  page: string;
  section: string;
  kdcAllyId: string;
}> = [
  {
    page: 'imperial-agents',
    section: 'EVERY MODEL HAS THE IMPERIUM KEYWORD',
    kdcAllyId: 'agents-of-the-imperium-allies',
  },
  { page: 'world-eaters', section: 'BLOOD LEGIONS', kdcAllyId: 'world-eaters-khorne-daemons' },
  {
    page: 'thousand-sons',
    section: 'SCINTILLATING LEGIONS',
    kdcAllyId: 'thousand-sons-tzeentch-daemons',
  },
  { page: 'death-guard', section: 'PLAGUE LEGIONS', kdcAllyId: 'death-guard-nurgle-daemons' },
  {
    page: 'emperors-children',
    section: 'LEGIONS OF EXCESS',
    kdcAllyId: 'emperors-children-slaanesh-daemons',
  },
  { page: 'aeldari', section: 'HARLEQUINS', kdcAllyId: 'aeldari-harlequins' },
  { page: 'aeldari', section: 'YNNARI', kdcAllyId: 'aeldari-ynnari' },
  { page: 'adeptus-custodes', section: 'ANATHEMA PSYKANA', kdcAllyId: 'adeptus-custodes-allies' },
];

const SM_CHAPTER_SECTIONS = new Set([
  'IMPERIAL FISTS',
  'IRON HANDS',
  'SALAMANDERS',
  'RAVEN GUARD',
  'ULTRAMARINES',
  'WHITE SCARS',
]);

/** Q9 overrides settled by official lookup (FORMAT.md). */
const Q9_OVERRIDES: Record<
  string,
  { field: 'cannotTakeEnhancements' | 'cannotBeWarlord'; value: boolean; reason: string }
> = {
  'aeldari-harlequins': {
    field: 'cannotTakeEnhancements',
    value: false,
    reason: 'Q9 official lookup: Harlequins can take enhancements',
  },
  'adeptus-custodes-allies': {
    field: 'cannotTakeEnhancements',
    value: false,
    reason: 'Q9 official lookup: Anathema Psykana can take enhancements',
  },
  'aeldari-ynnari': {
    field: 'cannotBeWarlord',
    value: false,
    reason: 'Q9 official lookup: Ynnari units can be Warlord',
  },
};

/** Validates that no unknown non-empty ally section heading appears on any official page. */
export function validateAllySections(pages: GwPage[]): void {
  const known = new Set(OFFICIAL_ALLY_SECTIONS.map((s) => `${s.page}\0${s.section}`));
  for (const page of pages) {
    const sections = new Set(page.units.filter((u) => u.section !== '').map((u) => u.section));
    for (const section of Array.from(sections)) {
      if (isChapter(page.page) && section === 'SPACE MARINES') continue;
      if (page.page === SPACE_MARINES && SM_CHAPTER_SECTIONS.has(section)) continue;
      if (!known.has(`${page.page}\0${section}`)) {
        throw new Error(
          `gw-40k-rules/html/legends-shown/${page.page}.html: unknown non-empty ally section "${section}"`
        );
      }
    }
  }
}

function kdcFolderToFaction(folder: string): string {
  return FACTIONS.find((f) => f.kdc === folder)?.slug ?? folder;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function buildAllyCopyTiers(card: GwUnit, unitFile: FactionFile | undefined, targetId: string | null): CopyPointBracket[] {
  const builtUnit = targetId ? unitFile?.units.find((u) => u.id === targetId) : undefined;
  const models: ModelType[] = (builtUnit?.models ?? []).map((m) => ({
    ...m,
    keys: [looseKey(m.name)],
    names: {},
  }));
  return card.costBlocks.map((block) => ({
    ...(block.copies
      ? {
          minCopy: block.copies.from,
          ...(block.copies.to !== null ? { maxCopy: block.copies.to } : {}),
        }
      : { minCopy: null, maxCopy: null }),
    pointTiers: block.lines.map((line) => {
      const printed = line.squad.trim();
      const composition = isExtraCost(printed) ? null : parseSquad(printed, models);
      return { composition, points: line.points, printed };
    }),
  }));
}

function buildAllyPaidWargear(card: GwUnit): AllyPaidWargear[] {
  const nextId = idMaker();
  return card.wargear.map((w) => ({
    id: nextId(slugify(w.item)),
    officialId: w.id,
    name: cleanName(w.item),
    label: w.label,
    points: w.points,
  }));
}

function parseKdcPointsLimits(raw: unknown): AllyPointsLimits | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  let incursion: number | null = null;
  let strikeForce: number | null = null;
  let onslaught: number | null = null;
  for (const row of raw) {
    if (!isObject(row)) continue;
    const size = typeof row.battle_size === 'string' ? row.battle_size.toLowerCase() : '';
    const pts = typeof row.max_points === 'number' && Number.isFinite(row.max_points) ? row.max_points : null;
    if (pts === null) continue;
    if (size === 'incursion') incursion = pts;
    else if (size === 'strike-force' || size === 'strike force') strikeForce = pts;
    else if (size === 'onslaught') onslaught = pts;
  }
  if (incursion === null && strikeForce === null && onslaught === null) return null;
  return { incursion, strikeForce, onslaught };
}

function parseTextPointsLimits(texts: string[]): AllyPointsLimits | null {
  let incursion: number | null = null;
  let strikeForce: number | null = null;
  let onslaught: number | null = null;
  for (const raw of texts) {
    const text = raw.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ');
    for (const m of Array.from(text.matchAll(/(incursion|strike force|onslaught)\s*[:\-]\s*up to\s+(\d+)\s*pts?\b/gi))) {
      const size = m[1].toLowerCase();
      const pts = Number(m[2]);
      if (size === 'incursion') incursion = pts;
      else if (size === 'strike force') strikeForce = pts;
      else if (size === 'onslaught') onslaught = pts;
    }
    const allMatch = /cannot exceed\s+(\d+)\s*points?\b/i.exec(text);
    if (allMatch) {
      const pts = Number(allMatch[1]);
      incursion ??= pts;
      strikeForce ??= pts;
      onslaught ??= pts;
    }
  }
  if (incursion === null && strikeForce === null && onslaught === null) return null;
  return { incursion, strikeForce, onslaught };
}

export interface BuildAlliesContext {
  pages: GwPage[];
  kdc: KdcRulesData;
  kdcUnits: KdcUnit[];
  allOfficialUnits: OfficialUnit[];
  unitSlugs: SlugIndex;
  unitFilesByFaction: ReadonlyMap<string, FactionFile>;
  armyRulesByFaction: ReadonlyMap<string, ArmyRule[]>;
  detachmentsByFaction: ReadonlyMap<string, Detachment[]>;
}

export function buildFactionAllies(
  faction: string,
  ctx: BuildAlliesContext
): { allies: Ally[]; items: RulesReportItem[] } {
  const factionInfo = FACTIONS.find((f) => f.slug === faction)!;
  const items: RulesReportItem[] = [];
  const officialById = new Map(ctx.allOfficialUnits.map((u) => [u.id, u]));

  // Map 40kdc folder/unit-id to official unit id.
  const kdcUnitToOfficial = new Map<string, string>();
  for (const u of ctx.kdcUnits) {
    if (u.officialIds.length === 1) {
      kdcUnitToOfficial.set(`${u.folder}/${u.id}`, u.officialIds[0]);
      kdcUnitToOfficial.set(u.id, u.officialIds[0]);
    }
  }

  // Index 40kdc detachment id -> official detachment id.
  const kdcDetIdToOfficial = new Map<string, string>();
  for (const d of ctx.kdc.detachments) {
    if (d.officialIds.length === 1) kdcDetIdToOfficial.set(d.id, d.officialIds[0]);
  }

  // Index official ally section cards by kdcAllyId.
  const officialSectionCards = new Map<string, GwUnit[]>();
  for (const def of OFFICIAL_ALLY_SECTIONS) {
    const page = ctx.pages.find((p) => p.page === def.page);
    if (!page) continue;
    const cards = page.units.filter((u) => u.section === def.section);
    if (cards.length > 0) officialSectionCards.set(def.kdcAllyId, cards);
  }

  // Collect candidate 40kdc ally records where this faction is a host.
  // Chapters are named explicitly in `host_faction_ids`, so never match them via `adeptus-astartes`
  // (e.g. Deathwatch has `agents-of-the-imperium-deathwatch`, not `agents-of-the-imperium-allies`).
  const hostRecords = ctx.kdc.allies.filter((rec) => {
    const hosts = stringList(rec.host_faction_ids);
    return isChapter(faction)
      ? hosts.includes(faction)
      : hosts.includes(faction) || hosts.includes(factionInfo.kdc);
  });

  // For chapters: host_faction_ids may name the chapter slug directly; never double-include SM-only records unless listed.
  const built: Ally[] = [];

  for (const rec of hostRecords) {
    const id = typeof rec.id === 'string' ? rec.id : '';
    if (!id) continue;
    const name = typeof rec.name === 'string' ? cleanName(rec.name) : id;
    const path = `allies[${id}]`;

    // Resolve sourceFactions.
    const srcFolder = typeof rec.source_faction_id === 'string' ? rec.source_faction_id : null;
    const sourceFactions = srcFolder ? [kdcFolderToFaction(srcFolder)] : [];

    // Resolve unlocking detachments (official detachment ids).
    const kdcDetIds = stringList(rec.detachment_ids);
    const detachments = sorted(
      new Set(
        kdcDetIds.map((dId) => kdcDetIdToOfficial.get(dId) ?? dId)
      )
    );

    // 40kdc unit list mapped to official ids.
    const kdcDsIds = stringList(rec.source_datasheet_ids);
    const kdcOfficialIds = new Set<string>();
    for (const dsId of kdcDsIds) {
      const mapped =
        (srcFolder ? kdcUnitToOfficial.get(`${srcFolder}/${dsId}`) : undefined) ??
        kdcUnitToOfficial.get(dsId);
      if (mapped) kdcOfficialIds.add(mapped);
    }

    // Check if an official ally section applies to this host+ally record.
    // Rule: EVERY MODEL HAS THE IMPERIUM KEYWORD applies to non-Imperial-Agents hosts of agents-of-the-imperium-allies.
    const hasOfficialSection =
      officialSectionCards.has(id) &&
      !(id === 'agents-of-the-imperium-allies' && faction === 'imperial-agents');
    const officialCards = hasOfficialSection ? (officialSectionCards.get(id) ?? []) : [];

    let units: AllyUnit[];
    let crossChecked: boolean;

    if (hasOfficialSection) {
      crossChecked = true;
      // Deduplicate official cards by id (keep first).
      const byCardId = new Map<string, GwUnit>();
      for (const card of officialCards) {
        if (!byCardId.has(card.id)) byCardId.set(card.id, card);
      }
      units = Array.from(byCardId.values())
        .sort((a, b) => compareText(a.id, b.id))
        .map((card) => {
          const target = officialById.get(card.id) ?? null;
          const targetFaction = target?.faction ?? null;
          const targetId = target ? (ctx.unitSlugs.get(target.id) ?? slugify(target.name)) : null;
          const targetFile = targetFaction ? ctx.unitFilesByFaction.get(targetFaction) : undefined;
          return {
            officialId: card.id,
            targetFaction,
            targetId,
            copyPointTiers: buildAllyCopyTiers(card, targetFile, targetId),
            paidWargear: buildAllyPaidWargear(card),
          };
        });

      const offIds = new Set(units.map((u) => u.officialId));
      const onlyOfficial = sorted(Array.from(offIds).filter((oid) => !kdcOfficialIds.has(oid)));
      const onlyKdc = sorted(Array.from(kdcOfficialIds).filter((oid) => !offIds.has(oid)));
      if (kdcDsIds.length > 0 && (onlyOfficial.length > 0 || onlyKdc.length > 0)) {
        items.push({
          scope: 'ally',
          faction,
          unit: id,
          unitName: name,
          category: 'disagreement',
          kind: 'ally-units',
          path: `${path}.units`,
          values: {
            official: `${offIds.size} units`,
            kdc: `${kdcOfficialIds.size} units`,
          },
          detail: `only official: ${onlyOfficial.length}; only 40kdc: ${onlyKdc.length}`,
        });
      }
    } else {
      crossChecked = false;
      units = sorted(kdcOfficialIds).map((oid) => {
        const target = officialById.get(oid) ?? null;
        return {
          officialId: oid,
          targetFaction: target?.faction ?? null,
          targetId: target ? (ctx.unitSlugs.get(target.id) ?? slugify(target.name)) : null,
        };
      });
      items.push({
        scope: 'ally',
        faction,
        unit: id,
        unitName: name,
        category: 'note',
        kind: 'ally-single-source',
        path,
        detail: `no official ally section for "${name}"; unit list comes from 40kdc only`,
      });
    }

    // Points limits voted between 40kdc `points_limits` and matching rule text.
    // Army-wide allies (`detachments.length === 0`) only scan armyRules, not unrelated detachments.
    const kdcLimits = parseKdcPointsLimits(rec.points_limits);
    const ruleTexts: string[] = [];
    for (const ar of ctx.armyRulesByFaction.get(faction) ?? []) {
      if (ar.text) ruleTexts.push(ar.text);
    }
    if (detachments.length > 0) {
      for (const det of ctx.detachmentsByFaction.get(faction) ?? []) {
        if (!detachments.includes(det.officialId)) continue;
        for (const r of det.rules) if (r.text) ruleTexts.push(r.text);
      }
    }
    const textLimits = parseTextPointsLimits(ruleTexts);

    let pointsLimits: AllyPointsLimits | undefined;
    if (kdcLimits && textLimits) {
      const same =
        kdcLimits.incursion === textLimits.incursion &&
        kdcLimits.strikeForce === textLimits.strikeForce &&
        kdcLimits.onslaught === textLimits.onslaught;
      if (!same) {
        items.push({
          scope: 'ally',
          faction,
          unit: id,
          unitName: name,
          category: 'disagreement',
          kind: 'ally-points-limit',
          path: `${path}.pointsLimits`,
          values: {
            kdc: JSON.stringify(kdcLimits),
            gdc: JSON.stringify(textLimits),
          },
          result: JSON.stringify(kdcLimits),
        });
      }
      pointsLimits = kdcLimits;
    } else if (kdcLimits) {
      pointsLimits = kdcLimits;
    } else if (textLimits) {
      pointsLimits = textLimits;
    }

    // Keyword limits copied from 40kdc when present.
    const keywordLimits =
      Array.isArray(rec.keyword_limits) && rec.keyword_limits.length > 0
        ? rec.keyword_limits
        : undefined;

    // Flags with Q9 overrides.
    let cannotBeWarlord = rec.cannot_be_warlord === true;
    let cannotTakeEnhancements = rec.cannot_take_enhancements === true;
    const exclusive = rec.exclusive === true;

    const override = Q9_OVERRIDES[id];
    if (override) {
      const before = override.field === 'cannotBeWarlord' ? cannotBeWarlord : cannotTakeEnhancements;
      if (override.field === 'cannotBeWarlord') cannotBeWarlord = override.value;
      else cannotTakeEnhancements = override.value;
      items.push({
        scope: 'ally',
        faction,
        unit: id,
        unitName: name,
        category: 'note',
        kind: 'q9-flag-override',
        path: `${path}.${override.field}`,
        detail: `${override.reason} (40kdc had ${override.field}=${String(before)}, overridden to ${String(override.value)})`,
      });
    }

    built.push({
      id,
      name,
      sourceFactions,
      detachments,
      units,
      ...(pointsLimits ? { pointsLimits } : {}),
      ...(keywordLimits ? { keywordLimits } : {}),
      cannotBeWarlord,
      cannotTakeEnhancements,
      exclusive,
      crossChecked,
    });
  }

  built.sort((a, b) => compareText(a.id, b.id));
  return { allies: built, items };
}
