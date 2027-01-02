// Builds detachments, ownership, chapter shared detachment checks, and detachment rules. Pure.

import type { CsvRow } from '../csv';
import { FACTIONS, isChapter, SPACE_MARINES } from '../factions';
import type { GdcRulesData } from '../gdc';
import type { GwDetachment, GwPage } from '../gwPage';
import { isObject, recordList } from '../json';
import type { JsonObject } from '../json';
import type { KdcRulesData, KdcRulesDetachment, KdcUnit } from '../kdc';
import type { MatchResult } from '../match';
import type { OfficialUnit } from '../official';
import { compareBy, compareText, sorted } from '../text';
import { idMaker } from '../unit/ids';
import type { SlugIndex } from '../unit/links';
import { cleanName, nameKey, slugify, wordingKey } from '../unit/notation';
import type { WahaRulesData, WahaUnit } from '../wahapedia';
import { buildEnhancements } from './enhancements';
import {
  joinGdcRuleParts,
  ruleMatchKey,
  shouldCompleteFromWahapedia,
  textField,
} from './match';
import type { RuleNameAliases } from './match';
import { buildStratagems } from './stratagems';
import type {
  Detachment,
  DetachmentRule,
  RulesReportItem,
  RulesSource,
  RulesSourceRefs,
  SharedDetachment,
} from './types';

export interface OwnedDetachment {
  faction: string;
  card: GwDetachment;
  id: string;
  /** Chapter pages that also list this detachment under `sharedDetachments`. */
  sharedBy: string[];
}

function detachmentFingerprint(card: GwDetachment): string {
  return JSON.stringify({
    dp: card.detachmentPoints,
    dispositions: card.forceDispositions,
    uniqueTags: card.uniqueTags,
    enhancements: card.enhancements
      .map((e) => [e.id, e.name, e.points])
      .sort((a, b) => compareText(String(a[0]), String(b[0]))),
  });
}

/**
 * Resolves detachment ownership (`space-marines` wins when listed there) and verifies that every
 * chapter page printing a shared detachment agrees on DP, dispositions, uniqueTags, enhancements,
 * and enhancement prices. Fails the run immediately on any mismatch.
 */
export function resolveDetachments(pages: GwPage[]): {
  owned: OwnedDetachment[];
  sharedByFaction: Map<string, SharedDetachment[]>;
} {
  const byId = new Map<string, { page: string; card: GwDetachment }[]>();
  for (const page of pages) {
    for (const card of page.detachments) {
      const list = byId.get(card.id) ?? [];
      list.push({ page: page.page, card });
      byId.set(card.id, list);
    }
  }

  const ownedRaw: { faction: string; card: GwDetachment; sharedBy: string[] }[] = [];
  const sharedByFaction = new Map<string, SharedDetachment[]>();

  for (const [id, listings] of Array.from(byId.entries()).sort((a, b) => compareText(a[0], b[0]))) {
    const owner = listings.find((l) => l.page === SPACE_MARINES) ?? listings[0];
    const ownerFp = detachmentFingerprint(owner.card);
    const sharedBy: string[] = [];
    for (const other of listings) {
      if (other.page === owner.page) continue;
      if (isChapter(other.page) && owner.page === SPACE_MARINES) {
        if (detachmentFingerprint(other.card) !== ownerFp) {
          throw new Error(
            `gw-40k-rules/html/legends-shown/${other.page}.html: shared detachment "${owner.card.name}" (${id}) disagrees with ${owner.page}.html`
          );
        }
        sharedBy.push(other.page);
      }
    }
    ownedRaw.push({ faction: owner.page, card: owner.card, sharedBy: sorted(sharedBy) });
  }

  // Assign deterministic slug ids unique within each faction (`-2`, `-3` in official id order).
  const ordered = [...ownedRaw].sort(
    compareBy<typeof ownedRaw[number]>(
      (d) => d.faction,
      (d) => slugify(d.card.name),
      (d) => d.card.id
    )
  );
  const makers = new Map<string, (base: string) => string>();
  const owned: OwnedDetachment[] = ordered.map((d) => {
    const next = makers.get(d.faction) ?? idMaker();
    makers.set(d.faction, next);
    const slug = next(slugify(d.card.name));
    for (const ch of d.sharedBy) {
      const list = sharedByFaction.get(ch) ?? [];
      list.push({ officialId: d.card.id, id: slug, faction: d.faction });
      sharedByFaction.set(ch, list);
    }
    return { ...d, id: slug };
  });

  for (const [ch, list] of Array.from(sharedByFaction.entries())) {
    list.sort((a, b) => compareText(a.id, b.id));
    sharedByFaction.set(ch, list);
  }

  return { owned, sharedByFaction };
}

function gdcForceDispositions(record: JsonObject): string[] {
  const plural = record.forceDispositions;
  if (Array.isArray(plural) && plural.length > 0) {
    return plural
      .map((entry) => (isObject(entry) && typeof entry.name === 'string' ? entry.name.trim() : ''))
      .filter(Boolean);
  }
  if (isObject(record.forceDisposition) && typeof record.forceDisposition.name === 'string') {
    const name = record.forceDisposition.name.trim();
    return name ? [name] : [];
  }
  return [];
}

function gdcUniqueTags(record: JsonObject): string[] {
  if (!Array.isArray(record.uniqueTags)) return [];
  return record.uniqueTags
    .map((entry) => (isObject(entry) && typeof entry.name === 'string' ? entry.name.trim() : ''))
    .filter(Boolean);
}

function buildDetachmentRules(
  faction: string,
  detOfficialId: string,
  detName: string,
  gdcDetRules: { file: string; record: JsonObject } | undefined,
  wahaDetAbilities: CsvRow[],
  items: RulesReportItem[]
): DetachmentRule[] {
  const groups = new Map<
    string,
    {
      name: string;
      gdc?: { text: string; hasEmptyTitledPart: boolean };
      waha?: CsvRow;
    }
  >();

  if (gdcDetRules) {
    const noop = (): void => undefined;
    for (const rule of recordList(gdcDetRules.record.rules, 'rules', noop)) {
      const rName = textField(rule, 'name');
      if (!rName) continue;
      const key = ruleMatchKey(rName);
      const joined = joinGdcRuleParts(rule.rules);
      const existing = groups.get(key) ?? { name: cleanName(rName) };
      existing.gdc = joined;
      groups.set(key, existing);
    }
  }
  for (const row of wahaDetAbilities) {
    if (!row.name.trim()) continue;
    const key = ruleMatchKey(row.name);
    const existing = groups.get(key) ?? { name: cleanName(row.name) };
    if (!existing.waha) existing.waha = row;
    groups.set(key, existing);
  }

  const nextId = idMaker();
  const out: DetachmentRule[] = [];
  for (const key of sorted(groups.keys())) {
    const g = groups.get(key)!;
    const id = nextId(slugify(g.name));
    const path = `detachments[${detOfficialId}].rules[${id}]`;
    const gdcText = g.gdc?.text ?? '';
    const wahaText = g.waha?.description?.trim() ?? '';

    let text: string | null = null;
    let textSource: DetachmentRule['textSource'] = null;
    if (g.gdc && gdcText) {
      if (wahaText && shouldCompleteFromWahapedia(gdcText, wahaText, g.gdc.hasEmptyTitledPart)) {
        text = wahaText;
        textSource = 'wahapedia';
        items.push({
          scope: 'detachment',
          faction,
          unit: detOfficialId,
          unitName: detName,
          category: 'note',
          kind: 'text-completed',
          path: `${path}.text`,
          detail: g.gdc.hasEmptyTitledPart
            ? `rule "${g.name}": game-datacards has an empty titled part; completed from Wahapedia`
            : `rule "${g.name}": game-datacards text is a strict substring of Wahapedia; completed from Wahapedia`,
        });
      } else {
        text = gdcText;
        textSource = 'gdc';
        if (wahaText && wordingKey(gdcText) !== wordingKey(wahaText)) {
          items.push({
            scope: 'detachment',
            faction,
            unit: detOfficialId,
            unitName: detName,
            category: 'disagreement',
            kind: 'rules-wording',
            path: `${path}.text`,
            values: { gdc: gdcText, wahapedia: wahaText },
            result: gdcText,
          });
        }
      }
    } else if (wahaText) {
      text = wahaText;
      textSource = 'wahapedia';
    } else {
      items.push({
        scope: 'detachment',
        faction,
        unit: detOfficialId,
        unitName: detName,
        category: 'gap',
        kind: 'no-rules-text',
        path: `${path}.text`,
        detail: `no source provides text for detachment rule "${g.name}"`,
      });
    }

    if ((g.gdc && !g.waha) || (!g.gdc && g.waha)) {
      items.push({
        scope: 'detachment',
        faction,
        unit: detOfficialId,
        unitName: detName,
        category: 'disagreement',
        kind: 'rules-presence',
        path,
        values: {
          gdc: g.gdc ? g.name : '(no row)',
          wahapedia: g.waha ? g.waha.name : '(no row)',
        },
        result: g.name,
      });
    }

    out.push({ id, name: g.name, text, textSource });
  }

  out.sort((a, b) => compareText(a.id, b.id));
  return out;
}

export interface BuildDetachmentsContext {
  owned: OwnedDetachment[];
  kdc: KdcRulesData;
  gdc: GdcRulesData;
  waha: WahaRulesData;
  allOfficialUnits: OfficialUnit[];
  unitSlugs: SlugIndex;
  match: MatchResult;
  kdcUnitsByRef: ReadonlyMap<string, KdcUnit>;
  wahaUnitsById: ReadonlyMap<string, WahaUnit>;
  aliases: RuleNameAliases;
}

export function buildFactionDetachments(
  faction: string,
  ctx: BuildDetachmentsContext
): { detachments: Detachment[]; items: RulesReportItem[]; detOfficialToSlug: Map<string, string> } {
  const factionInfo = FACTIONS.find((f) => f.slug === faction)!;
  const mine = ctx.owned.filter((d) => d.faction === faction);
  const items: RulesReportItem[] = [];
  const detOfficialToSlug = new Map<string, string>();
  const built: Detachment[] = [];

  // Index 40kdc enhancements by official id for fast lookup.
  const kdcEnhByOfficialId = new Map<string, typeof ctx.kdc.enhancements>();
  for (const enh of ctx.kdc.enhancements) {
    for (const oid of enh.officialIds) {
      const list = kdcEnhByOfficialId.get(oid) ?? [];
      list.push(enh);
      kdcEnhByOfficialId.set(oid, list);
    }
  }

  // Index 40kdc detachments by official id.
  const kdcDetByOfficialId = new Map<string, KdcRulesDetachment[]>();
  for (const det of ctx.kdc.detachments) {
    for (const oid of det.officialIds) {
      const list = kdcDetByOfficialId.get(oid) ?? [];
      list.push(det);
      kdcDetByOfficialId.set(oid, list);
    }
  }

  for (const own of mine) {
    const { card, id } = own;
    detOfficialToSlug.set(card.id, id);
    const path = `detachments[${card.id}]`;

    // Match 40kdc detachment by mfm id: prefer faction folder, else adeptus-astartes, else first in code-unit order.
    const kdcMatches = kdcDetByOfficialId.get(card.id) ?? [];
    const kdc =
      kdcMatches.find((d) => d.folder === factionInfo.kdc) ??
      kdcMatches.find((d) => d.folder === 'adeptus-astartes') ??
      [...kdcMatches].sort((a, b) => compareText(a.folder, b.folder))[0];

    // Match game-datacards detachment by official id.
    const gdc = ctx.gdc.detachments.find((row) => textField(row.record, 'id') === card.id);

    // Match Wahapedia detachment by faction (SM for Space Marines & chapters) and match key / alias.
    const wahaFaction = isChapter(faction) ? 'SM' : factionInfo.wahapedia;
    const waha = wahaFaction
      ? ctx.waha.detachments.find(
          (row) =>
            row.faction_id === wahaFaction &&
            ctx.aliases.matches(card.id, 'wahapedia', card.name, row.name)
        )
      : undefined;

    const sourceRefs: RulesSourceRefs = {
      kdc: kdc ? `${kdc.folder}/${kdc.id}` : null,
      gdc: gdc ? `${gdc.file}:${card.id}` : null,
      wahapedia: waha ? waha.id : null,
    };

    // Display name: first of gdc, wahapedia, kdc whose name key equals officialName, else cleaned officialName.
    const officialKey = nameKey(card.name);
    const gdcName = textField(gdc?.record, 'name');
    const wahaName = waha?.name?.trim() || null;
    const kdcName = kdc?.name?.trim() || null;
    const displayName =
      (gdcName && nameKey(gdcName) === officialKey ? cleanName(gdcName) : null) ??
      (wahaName && nameKey(wahaName) === officialKey ? cleanName(wahaName) : null) ??
      (kdcName && nameKey(kdcName) === officialKey ? cleanName(kdcName) : null) ??
      cleanName(card.name);
    if (
      (gdcName && nameKey(gdcName) !== officialKey) ||
      (wahaName && nameKey(wahaName) !== officialKey) ||
      (kdcName && nameKey(kdcName) !== officialKey)
    ) {
      items.push({
        scope: 'detachment',
        faction,
        unit: card.id,
        unitName: displayName,
        category: 'note',
        kind: 'name-differs',
        path: `${path}.name`,
        values: {
          official: card.name,
          ...(kdcName ? { kdc: kdcName } : {}),
          ...(gdcName ? { gdc: gdcName } : {}),
          ...(wahaName ? { wahapedia: wahaName } : {}),
        },
        result: displayName,
      });
    }

    // Card notices.
    for (const notice of card.notices) {
      items.push({
        scope: 'detachment',
        faction,
        unit: card.id,
        unitName: displayName,
        category: 'note',
        kind: 'card-notice',
        path,
        detail: notice,
      });
    }

    // Chapter lock: gdc faction (non-empty and != "Adeptus Astartes") and kdc folder (single folder != "adeptus-astartes").
    const gdcChapter = (() => {
      const f = textField(gdc?.record, 'faction');
      if (!f || nameKey(f) === 'adeptus astartes' || nameKey(f) === nameKey(factionInfo.name)) {
        return null;
      }
      return slugify(f);
    })();
    const kdcFolders = sorted(new Set(kdcMatches.map((d) => d.folder)));
    const kdcChapter =
      kdcFolders.length === 1 &&
      kdcFolders[0] !== 'adeptus-astartes' &&
      kdcFolders[0] !== factionInfo.kdc
        ? kdcFolders[0]
        : null;
    let chapter: string | undefined;
    if (gdcChapter && kdcChapter) {
      if (gdcChapter === kdcChapter) chapter = gdcChapter;
      else {
        items.push({
          scope: 'detachment',
          faction,
          unit: card.id,
          unitName: displayName,
          category: 'disagreement',
          kind: 'detachment-chapter',
          path: `${path}.chapter`,
          values: { kdc: kdcChapter, gdc: gdcChapter },
          result: gdcChapter,
        });
        chapter = gdcChapter;
      }
    } else if (gdcChapter || kdcChapter) {
      chapter = gdcChapter ?? kdcChapter ?? undefined;
    }

    // Detachment points (official wins).
    if (card.detachmentPoints !== null) {
      const dpVals: Partial<Record<'official' | RulesSource, string>> = {
        official: String(card.detachmentPoints),
      };
      const odd: string[] = [];
      if (kdc?.detachmentPoints !== null && kdc?.detachmentPoints !== undefined) {
        dpVals.kdc = String(kdc.detachmentPoints);
        if (kdc.detachmentPoints !== card.detachmentPoints) odd.push('kdc');
      }
      const gdcDp =
        typeof gdc?.record.detachmentPoints === 'number' ? gdc.record.detachmentPoints : null;
      if (gdcDp !== null) {
        dpVals.gdc = String(gdcDp);
        if (gdcDp !== card.detachmentPoints) odd.push('gdc');
      }
      const wahaDp = waha?.dp && /^\d+$/.test(waha.dp.trim()) ? Number(waha.dp.trim()) : null;
      if (wahaDp !== null) {
        dpVals.wahapedia = String(wahaDp);
        if (wahaDp !== card.detachmentPoints) odd.push('wahapedia');
      }
      if (odd.length > 0) {
        items.push({
          scope: 'detachment',
          faction,
          unit: card.id,
          unitName: displayName,
          category: 'disagreement',
          kind: 'detachment-points',
          path: `${path}.detachmentPoints`,
          values: dpVals,
          odd,
          result: String(card.detachmentPoints),
        });
      }
    }

    // Force dispositions (official printed order wins; compared as sets).
    const offSet = JSON.stringify(sorted(new Set(card.forceDispositions.map(nameKey))));
    const dispVals: Partial<Record<'official' | RulesSource, string>> = {
      official: sorted(card.forceDispositions).join(', ') || '(none)',
    };
    const dispOdd: string[] = [];
    if (kdc) {
      const kList = kdc.forceDispositions;
      if (kList.length > 0) {
        dispVals.kdc = sorted(kList).join(', ');
        if (JSON.stringify(sorted(new Set(kList.map(nameKey)))) !== offSet) dispOdd.push('kdc');
      }
    }
    if (gdc) {
      const gList = gdcForceDispositions(gdc.record);
      if (gList.length > 0) {
        dispVals.gdc = sorted(gList).join(', ');
        if (JSON.stringify(sorted(new Set(gList.map(nameKey)))) !== offSet) dispOdd.push('gdc');
      }
    }
    if (waha && waha.force_disposition?.trim()) {
      const wList = waha.force_disposition
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      dispVals.wahapedia = sorted(wList).join(', ');
      if (JSON.stringify(sorted(new Set(wList.map(nameKey)))) !== offSet) dispOdd.push('wahapedia');
    }
    if (dispOdd.length > 0) {
      items.push({
        scope: 'detachment',
        faction,
        unit: card.id,
        unitName: displayName,
        category: 'disagreement',
        kind: 'force-disposition',
        path: `${path}.forceDispositions`,
        values: dispVals,
        odd: dispOdd,
        result: dispVals.official,
      });
    }

    // Unique tags (official wins; compared against kdc tags & gdc uniqueTags by nameKey).
    const offTagSet = JSON.stringify(sorted(new Set(card.uniqueTags.map(nameKey))));
    const tagVals: Partial<Record<'official' | RulesSource, string>> = {
      official: sorted(card.uniqueTags).join(', ') || '(none)',
    };
    const tagOdd: string[] = [];
    if (kdc) {
      const kTags = kdc.tags;
      tagVals.kdc = sorted(kTags).join(', ') || '(none)';
      if (JSON.stringify(sorted(new Set(kTags.map(nameKey)))) !== offTagSet) tagOdd.push('kdc');
    }
    if (gdc) {
      const gTags = gdcUniqueTags(gdc.record);
      tagVals.gdc = sorted(gTags).join(', ') || '(none)';
      if (JSON.stringify(sorted(new Set(gTags.map(nameKey)))) !== offTagSet) tagOdd.push('gdc');
    }
    if (tagOdd.length > 0) {
      items.push({
        scope: 'detachment',
        faction,
        unit: card.id,
        unitName: displayName,
        category: 'disagreement',
        kind: 'unique-tag',
        path: `${path}.uniqueTags`,
        values: tagVals,
        odd: tagOdd,
        result: tagVals.official,
      });
    }

    // Detachment rules.
    const gdcDetRules = ctx.gdc.detachmentRules.find(
      (r) => textField(r.record, 'detachment_id') === card.id
    );
    const wahaDetAbilities = waha
      ? ctx.waha.detachmentAbilities.filter((r) => r.detachment_id === waha.id)
      : [];
    const rules = buildDetachmentRules(
      faction,
      card.id,
      displayName,
      gdcDetRules,
      wahaDetAbilities,
      items
    );

    // Enhancements (eligible units across detachment faction + sharing chapters).
    const eligibleFactions = sorted(new Set([faction, ...own.sharedBy]));
    const eligibleUnits = ctx.allOfficialUnits
      .filter((u) => eligibleFactions.includes(u.faction))
      .sort((a, b) => compareText(a.id, b.id));
    const gdcDetEnh = gdc
      ? ctx.gdc.enhancements.filter((r) => textField(r.record, 'detachment_id') === card.id)
      : [];
    const wahaDetEnh = waha
      ? ctx.waha.enhancements.filter((r) => r.detachment_id === waha.id)
      : [];
    const kdcWeaponsInFaction = kdc
      ? (ctx.kdc.weaponsByFolder.get(kdc.folder) ?? [])
      : (ctx.kdc.weaponsByFolder.get(factionInfo.kdc) ?? []);

    const enhResult = buildEnhancements(card.enhancements, {
      faction,
      detachmentOfficialId: card.id,
      detachmentName: displayName,
      eligibleFactions,
      eligibleUnits,
      allOfficialUnits: ctx.allOfficialUnits,
      unitSlugs: ctx.unitSlugs,
      match: ctx.match,
      kdcUnitsByRef: ctx.kdcUnitsByRef,
      wahaUnitsById: ctx.wahaUnitsById,
      kdcEnhancementsByOfficialId: kdcEnhByOfficialId,
      kdcDetachmentId: kdc?.id ?? null,
      kdcWeaponsInFaction,
      gdcDetachmentEnhancements: gdcDetEnh,
      wahaDetachmentEnhancements: wahaDetEnh,
      wahaDatasheetEnhancements: ctx.waha.datasheetEnhancements,
      wahaEnhancementWargear: ctx.waha.enhancementWargear,
      aliases: ctx.aliases,
    });
    items.push(...enhResult.items);

    // Stratagems.
    const kdcDetStrats = kdc
      ? ctx.kdc.stratagems.filter((s) => s.folder === kdc.folder && s.detachmentId === kdc.id)
      : [];
    const gdcDetStrats = gdc
      ? ctx.gdc.stratagems.filter((s) => textField(s.record, 'detachment_id') === card.id)
      : [];
    const wahaDetStrats = waha
      ? ctx.waha.stratagems.filter((s) => s.detachment_id === waha.id)
      : [];
    const stratResult = buildStratagems({
      scope: 'stratagem',
      faction,
      ownerOfficialId: card.id,
      ownerName: displayName,
      pathPrefix: `${path}.stratagems`,
      kdc: kdcDetStrats,
      gdc: gdcDetStrats,
      waha: wahaDetStrats,
      aliases: ctx.aliases,
    });
    items.push(...stratResult.items);

    built.push({
      id,
      officialId: card.id,
      officialName: card.name,
      name: displayName,
      ...(chapter ? { chapter } : {}),
      detachmentPoints: card.detachmentPoints,
      forceDispositions: card.forceDispositions,
      uniqueTags: card.uniqueTags,
      rules,
      enhancements: enhResult.enhancements,
      stratagems: stratResult.stratagems,
      sourceRefs,
    });
  }

  built.sort((a, b) => compareText(a.id, b.id));
  return { detachments: built, items, detOfficialToSlug };
}
