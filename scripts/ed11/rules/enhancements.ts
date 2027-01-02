// Builds enhancements for a detachment (FORMAT.md "## Rules files" -> "Enhancement"). Pure.

import type { CsvRow } from '../csv';
import { isObject, recordList } from '../json';
import type { JsonObject } from '../json';
import type { KdcRulesEnhancement, KdcUnit } from '../kdc';
import type { MatchResult } from '../match';
import type { OfficialUnit } from '../official';
import { compareText, sorted } from '../text';
import { kdcTag } from '../unit/fromKdc';
import { idMaker } from '../unit/ids';
import { resolveTarget } from '../unit/links';
import type { Link, SlugIndex } from '../unit/links';
import {
  cleanName,
  formatTag,
  nameKey,
  outputValue,
  parseTag,
  skillValue,
  slugify,
  statValue,
  wordingKey,
} from '../unit/notation';
import { WEAPON_KEYS } from '../unit/sheet';
import type { SheetWeapon } from '../unit/sheet';
import type { WahaUnit } from '../wahapedia';
import {
  cleanEnhancementName,
  isOnePerArmyName,
  isUpgradeName,
  ruleMatchKey,
  shouldCompleteFromWahapedia,
  textField,
} from './match';
import type { RuleNameAliases } from './match';
import type { GwEnhancement } from '../gwPage';
import type {
  Enhancement,
  EnhancementWeapon,
  RulesReportItem,
  RulesSource,
  RulesSourceRefs,
} from './types';

export interface EnhancementBuildContext {
  faction: string;
  detachmentOfficialId: string;
  detachmentName: string;
  /** Factions whose units may take this detachment (detachment faction + chapters sharing it). */
  eligibleFactions: string[];
  /** Official units belonging to `eligibleFactions`. */
  eligibleUnits: OfficialUnit[];
  /** All official units (for resolving `LEADER:`/`SUPPORT:` target links). */
  allOfficialUnits: OfficialUnit[];
  unitSlugs: SlugIndex;
  match: MatchResult;
  kdcUnitsByRef: ReadonlyMap<string, KdcUnit>;
  wahaUnitsById: ReadonlyMap<string, WahaUnit>;
  kdcEnhancementsByOfficialId: ReadonlyMap<string, KdcRulesEnhancement[]>;
  kdcDetachmentId: string | null;
  kdcWeaponsInFaction: JsonObject[];
  gdcDetachmentEnhancements: { file: string; record: JsonObject }[];
  wahaDetachmentEnhancements: CsvRow[];
  wahaDatasheetEnhancements: ReadonlyMap<string, ReadonlySet<string>>;
  wahaEnhancementWargear: ReadonlyMap<string, CsvRow[]>;
  aliases: RuleNameAliases;
}

export interface EnhancementBuildResult {
  enhancements: Enhancement[];
  items: RulesReportItem[];
}

function parseGdcCost(record: JsonObject | undefined): number | null {
  if (!record) return null;
  const raw = record.cost;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const m = /^(\d+)$/.exec(raw.trim());
    if (m) return Number(m[1]);
  }
  return null;
}

function parseWahaCost(row: CsvRow | undefined): number | null {
  if (!row) return null;
  const m = /^(\d+)$/.exec((row.cost ?? '').trim());
  return m ? Number(m[1]) : null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string');
}

function unitMatchesKdcRestrictions(unit: KdcUnit, enh: KdcRulesEnhancement): boolean {
  const rec = enh.record;
  const unitKeywords = new Set(
    [...unit.keywords, ...unit.factionKeywords].map((kw) => nameKey(kw))
  );
  const hasKw = (kw: string): boolean => unitKeywords.has(nameKey(kw));

  const kwRestr = stringArray(rec.keyword_restrictions);
  const kwGroupsRaw = Array.isArray(rec.keyword_restriction_groups)
    ? rec.keyword_restriction_groups
    : [];
  const dsGroupsRaw = Array.isArray(rec.datasheet_restriction_groups)
    ? rec.datasheet_restriction_groups
    : [];

  const hasAnyPos = kwRestr.length > 0 || kwGroupsRaw.length > 0 || dsGroupsRaw.length > 0;
  if (hasAnyPos) {
    let ok = false;
    if (kwRestr.length > 0 && kwRestr.every(hasKw)) ok = true;
    if (!ok && kwGroupsRaw.length > 0) {
      for (const group of kwGroupsRaw) {
        if (Array.isArray(group)) {
          const list = stringArray(group);
          if (list.length > 0 && list.every(hasKw)) {
            ok = true;
            break;
          }
        } else if (isObject(group)) {
          const list = stringArray(group.keywords ?? group.all_of ?? group.required_keywords);
          if (list.length > 0 && list.every(hasKw)) {
            ok = true;
            break;
          }
        }
      }
    }
    if (!ok && dsGroupsRaw.length > 0) {
      for (const group of dsGroupsRaw) {
        const ids = new Set<string>();
        if (typeof group === 'string') ids.add(group);
        else if (Array.isArray(group)) {
          for (const item of group) {
            if (typeof item === 'string') ids.add(item);
            else if (isObject(item) && typeof item.unit_id === 'string') ids.add(item.unit_id);
          }
        } else if (isObject(group)) {
          if (typeof group.unit_id === 'string') ids.add(group.unit_id);
          for (const item of stringArray(group.unit_ids ?? group.datasheet_ids)) ids.add(item);
        }
        if (ids.has(unit.id)) {
          ok = true;
          break;
        }
      }
    }
    if (!ok) return false;
  }

  const exclusions = stringArray(rec.exclusion_keywords);
  if (exclusions.some(hasKw)) return false;

  const isUpgrade = enh.upgradeTag === true;
  const allowNonChar = rec.equipable_by_non_character === true;
  if (!isUpgrade && !allowNonChar && !hasKw('character')) return false;

  const allowEpic = rec.equipable_by_epic_hero === true;
  if (!allowEpic && hasKw('epic hero')) return false;

  return true;
}

function kdcWeaponToSheet(weapon: JsonObject): SheetWeapon[] {
  const noop = (): void => undefined;
  const profiles = recordList(weapon.profiles, 'profiles', noop);
  const whole = cleanName(typeof weapon.name === 'string' ? weapon.name : '');
  const out: SheetWeapon[] = [];
  for (const profile of profiles) {
    const kind: 'ranged' | 'melee' = profile.range === 'Melee' ? 'melee' : 'ranged';
    const part = cleanName(typeof profile.name === 'string' ? profile.name : '');
    const several = profiles.filter((p) => (p.range === 'Melee' ? 'melee' : 'ranged') === kind).length > 1;
    const stats = isObject(profile.stats) ? profile.stats : {};
    const values: SheetWeapon['values'] = {};
    const columns = [
      ['range', profile.range],
      ['attacks', stats.A],
      ['skill', kind === 'melee' ? stats.WS : stats.BS],
      ['strength', stats.S],
      ['armourPenetration', stats.AP],
      ['damage', stats.D],
    ] as const;
    for (const [key, raw] of columns) {
      const value = statValue(raw);
      if (value !== null) values[key] = value;
    }
    values.skill ??= '-';
    const full = nameKey(part).startsWith(nameKey(whole)) ? part : `${whole} - ${part}`;
    out.push({
      name: several && nameKey(part) !== nameKey(whole) ? full : whole,
      kind,
      values,
      tags: recordList(profile.keywords, 'keywords', noop)
        .map((k) => kdcTag(k, noop))
        .filter((tag) => tag !== null),
    });
  }
  return out;
}

function wahaEnhWeaponToSheet(row: CsvRow): SheetWeapon {
  const values: SheetWeapon['values'] = {};
  const columns = [
    ['range', 'range'],
    ['attacks', 'A'],
    ['skill', 'BS_WS'],
    ['strength', 'S'],
    ['armourPenetration', 'AP'],
    ['damage', 'D'],
  ] as const;
  for (const [key, column] of columns) {
    const value = key === 'skill' ? skillValue(row[column]) : statValue(row[column]);
    if (value !== null) values[key] = value;
  }
  return {
    name: cleanName(row.name),
    kind: row.type === 'Melee' ? 'melee' : 'ranged',
    values,
    tags: (row.description ?? '')
      .replace(/<[^<>]*>/g, '')
      .split(',')
      .map(parseTag)
      .filter((tag) => tag !== null),
  };
}

function buildEnhancementWeapons(
  enhKey: string,
  detachmentId: string | null,
  kdcWeapons: JsonObject[],
  wahaRows: CsvRow[],
  faction: string,
  enhOfficialId: string,
  enhName: string,
  path: string,
  items: RulesReportItem[]
): EnhancementWeapon[] | undefined {
  // Prefer 40kdc weapon whose id includes the detachment id when multiple match the name.
  const kdcMatching = kdcWeapons.filter(
    (w) => typeof w.name === 'string' && ruleMatchKey(w.name) === enhKey
  );
  const kdcPreferred =
    detachmentId && kdcMatching.length > 1
      ? kdcMatching.filter((w) => typeof w.id === 'string' && w.id.includes(detachmentId))
      : kdcMatching;
  const kdcChosen = kdcPreferred.length > 0 ? kdcPreferred[0] : kdcMatching[0];
  const kdcSheets = kdcChosen ? kdcWeaponToSheet(kdcChosen) : [];
  const wahaSheets = wahaRows.filter((r) => r.name.trim()).map(wahaEnhWeaponToSheet);

  if (!kdcSheets.length && !wahaSheets.length) return undefined;

  const groups = new Map<string, { kind: 'ranged' | 'melee'; kdc?: SheetWeapon; waha?: SheetWeapon }>();
  for (const row of wahaSheets) {
    const key = `${row.kind}/${ruleMatchKey(row.name)}`;
    const entry = groups.get(key) ?? { kind: row.kind };
    entry.waha = row;
    groups.set(key, entry);
  }
  for (const row of kdcSheets) {
    const key = `${row.kind}/${ruleMatchKey(row.name)}`;
    const entry = groups.get(key) ?? { kind: row.kind };
    entry.kdc = row;
    groups.set(key, entry);
  }

  const nextId = idMaker();
  const out: EnhancementWeapon[] = [];
  for (const key of sorted(groups.keys())) {
    const g = groups.get(key)!;
    const wName = g.waha?.name ?? g.kdc!.name;
    const slug = slugify(wName);
    const id = nextId(slug);
    const wPath = `${path}.weapons[${id}]`;

    const values: Partial<Record<(typeof WEAPON_KEYS)[number], string | null>> = {};
    let disagreed = false;
    for (const wk of WEAPON_KEYS) {
      const kVal = g.kdc?.values[wk];
      const wVal = g.waha?.values[wk];
      if (kVal !== undefined && wVal !== undefined) {
        if (kVal === wVal) values[wk] = wVal;
        else {
          values[wk] = wVal;
          disagreed = true;
          items.push({
            scope: 'enhancement',
            faction,
            unit: enhOfficialId,
            unitName: enhName,
            category: 'disagreement',
            kind: 'enhancement-weapon',
            path: `${wPath}.${wk}`,
            values: { kdc: kVal, wahapedia: wVal },
            result: wVal,
          });
        }
      } else {
        values[wk] = wVal ?? kVal ?? null;
      }
    }

    const tagKeys = sorted(
      new Set([...(g.waha?.tags ?? []).map((t) => t.key), ...(g.kdc?.tags ?? []).map((t) => t.key)])
    );
    const abilities: string[] = [];
    const unresolved: string[] = [];
    for (const tk of tagKeys) {
      const wTag = g.waha?.tags.find((t) => t.key === tk);
      const kTag = g.kdc?.tags.find((t) => t.key === tk);
      const wStr = wTag ? wTag.value || 'present' : 'absent';
      const kStr = kTag ? kTag.value || 'present' : 'absent';
      if (g.waha && g.kdc) {
        if (wStr === kStr) {
          if (wStr !== 'absent') abilities.push(formatTag({ key: tk, value: wStr === 'present' ? '' : wStr }));
        } else {
          disagreed = true;
          unresolved.push(formatTag(wTag ?? kTag!));
          items.push({
            scope: 'enhancement',
            faction,
            unit: enhOfficialId,
            unitName: enhName,
            category: 'disagreement',
            kind: 'enhancement-weapon',
            path: `${wPath}.abilities[${tk}]`,
            values: { kdc: kStr, wahapedia: wStr },
            result: null,
          });
        }
      } else {
        const only = wTag ?? kTag;
        if (only) abilities.push(formatTag(only));
      }
    }
    if (!g.waha || !g.kdc) {
      if (!disagreed) {
        items.push({
          scope: 'enhancement',
          faction,
          unit: enhOfficialId,
          unitName: enhName,
          category: 'disagreement',
          kind: 'enhancement-weapon',
          path: wPath,
          values: { kdc: g.kdc ? g.kdc.name : '(no row)', wahapedia: g.waha ? g.waha.name : '(no row)' },
          result: wName,
        });
      }
    }

    const skill = values.skill === '-' ? undefined : outputValue(values.skill ?? null);
    const [group, profile] = wName.split(' - ');
    out.push({
      id,
      name: wName,
      ...(profile ? { profileGroup: group } : {}),
      range: outputValue(values.range ?? null),
      attacks: outputValue(values.attacks ?? null),
      ...(skill !== undefined
        ? { [g.kind === 'melee' ? 'weaponSkill' : 'ballisticSkill']: skill }
        : {}),
      strength: outputValue(values.strength ?? null),
      armourPenetration: outputValue(values.armourPenetration ?? null),
      damage: outputValue(values.damage ?? null),
      abilities,
      ...(unresolved.length ? { unresolvedAbilities: unresolved } : {}),
    });
  }
  return out;
}

export function buildEnhancements(
  officialEnhancements: GwEnhancement[],
  ctx: EnhancementBuildContext
): EnhancementBuildResult {
  const items: RulesReportItem[] = [];
  const nextId = idMaker();
  const built: Enhancement[] = [];

  const matchByUnitId = new Map(ctx.match.units.map((m) => [m.unit.id, m]));

  for (const offEnh of officialEnhancements) {
    const cleanDisplayName = cleanEnhancementName(offEnh.name);
    const id = nextId(slugify(cleanDisplayName));
    const path = `detachments[${ctx.detachmentOfficialId}].enhancements[${id}]`;
    const upgrade = isUpgradeName(offEnh.name);
    const copies = upgrade && !isOnePerArmyName(offEnh.name) ? 3 : 1;

    // 40kdc match: by official id in external_refs (namespace: "mfm") AND matching name / alias.
    const kdcCandidates = ctx.kdcEnhancementsByOfficialId.get(offEnh.id) ?? [];
    let kdc: KdcRulesEnhancement | undefined;
    const kdcMatched = kdcCandidates.filter((c) =>
      ctx.aliases.matches(offEnh.id, 'kdc', offEnh.name, c.name)
    );
    if (kdcMatched.length > 0) {
      kdc =
        kdcMatched.find((c) => ctx.kdcDetachmentId !== null && c.detachmentId === ctx.kdcDetachmentId) ??
        kdcMatched[0];
    } else if (kdcCandidates.length > 0) {
      // FORMAT.md: a 40kdc record carrying the official id with another unmatched name is NOT used.
      const other = kdcCandidates[0];
      items.push({
        scope: 'enhancement',
        faction: ctx.faction,
        unit: offEnh.id,
        unitName: cleanDisplayName,
        category: 'note',
        kind: 'record-not-used',
        path: `${path}.sourceRefs.kdc`,
        detail: `40kdc record ${other.folder}/${other.id} ("${other.name}") carries official id ${offEnh.id} but its name does not match "${offEnh.name}"`,
      });
    }

    // game-datacards match within same detachment.
    const gdc = ctx.gdcDetachmentEnhancements.find((row) => {
      const rName = textField(row.record, 'name');
      return rName !== null && ctx.aliases.matches(offEnh.id, 'gdc', offEnh.name, rName);
    });

    // Wahapedia match within same detachment.
    const waha = ctx.wahaDetachmentEnhancements.find((row) =>
      ctx.aliases.matches(offEnh.id, 'wahapedia', offEnh.name, row.name)
    );

    const sourceRefs: RulesSourceRefs = {
      kdc: kdc ? `${kdc.folder}/${kdc.id}` : null,
      gdc: gdc ? `${gdc.file}:${textField(gdc.record, 'id') ?? ''}` : null,
      wahapedia: waha ? waha.id : null,
    };

    // Points: official wins (e.g., Singularity Matrix = 45, not gdc prose "+55").
    const kdcCost = kdc?.cost ?? null;
    const gdcCost = parseGdcCost(gdc?.record);
    const wahaCost = parseWahaCost(waha);
    if (offEnh.points !== null) {
      const costValues: Partial<Record<'official' | RulesSource, string>> = {
        official: String(offEnh.points),
      };
      const odd: string[] = [];
      if (kdcCost !== null) {
        costValues.kdc = String(kdcCost);
        if (kdcCost !== offEnh.points) odd.push('kdc');
      }
      if (gdcCost !== null) {
        costValues.gdc = String(gdcCost);
        if (gdcCost !== offEnh.points) odd.push('gdc');
      }
      if (wahaCost !== null) {
        costValues.wahapedia = String(wahaCost);
        if (wahaCost !== offEnh.points) odd.push('wahapedia');
      }
      if (odd.length > 0) {
        items.push({
          scope: 'enhancement',
          faction: ctx.faction,
          unit: offEnh.id,
          unitName: cleanDisplayName,
          category: 'disagreement',
          kind: 'enhancement-points',
          path: `${path}.points`,
          values: costValues,
          odd,
          result: String(offEnh.points),
        });
      }
    }

    // Upgrade flag comparison (ignore gdc equipableByNonCharacter).
    const wahaUpgrade =
      waha?.upgrade === 'true' ? true : waha?.upgrade === 'false' ? false : null;
    const kdcUpgrade = kdc?.upgradeTag ?? null;
    const upgradeOdd: string[] = [];
    const upgradeVals: Partial<Record<'official' | RulesSource, string>> = {
      official: String(upgrade),
    };
    if (kdcUpgrade !== null) {
      upgradeVals.kdc = String(kdcUpgrade);
      if (kdcUpgrade !== upgrade) upgradeOdd.push('kdc');
    }
    if (wahaUpgrade !== null) {
      upgradeVals.wahapedia = String(wahaUpgrade);
      if (wahaUpgrade !== upgrade) upgradeOdd.push('wahapedia');
    }
    if (upgradeOdd.length > 0) {
      items.push({
        scope: 'enhancement',
        faction: ctx.faction,
        unit: offEnh.id,
        unitName: cleanDisplayName,
        category: 'disagreement',
        kind: 'enhancement-upgrade',
        path: `${path}.upgrade`,
        values: upgradeVals,
        odd: upgradeOdd,
        result: String(upgrade),
      });
    }

    // Copies comparison against 40kdc max_targets.
    if (kdc?.maxTargets !== null && kdc?.maxTargets !== undefined && kdc.maxTargets !== copies) {
      items.push({
        scope: 'enhancement',
        faction: ctx.faction,
        unit: offEnh.id,
        unitName: cleanDisplayName,
        category: 'disagreement',
        kind: 'enhancement-copies',
        path: `${path}.copies`,
        values: { official: String(copies), kdc: String(kdc.maxTargets) },
        odd: ['kdc'],
        result: String(copies),
      });
    }

    // Optional attachment (LEADER: / SUPPORT:).
    let attachment: Enhancement['attachment'];
    if (offEnh.attachment) {
      const links: Link[] = offEnh.attachment.units.map((uName) => {
        const target = resolveTarget(uName, ctx.faction, ctx.allOfficialUnits);
        return target
          ? {
              name: uName,
              targetId: ctx.unitSlugs.get(target.id) ?? slugify(target.name),
              targetOfficialId: target.id,
              targetFaction: target.faction,
            }
          : { name: uName, targetId: null, targetOfficialId: null, targetFaction: null };
      });
      attachment = { type: offEnh.attachment.type, units: links };
    }

    // Eligible units across detachment faction + sharing chapters.
    const wahaAllowedIds = waha ? ctx.wahaDatasheetEnhancements.get(waha.id) : undefined;
    const yesBoth: string[] = [];
    const unsettled: string[] = [];
    const disagreedUnits: string[] = [];
    for (const unit of ctx.eligibleUnits) {
      const matched = matchByUnitId.get(unit.id);
      const kdcRef = matched?.matches.kdc.status === 'matched' ? matched.matches.kdc.refs[0] : '';
      const wahaRef =
        matched?.matches.wahapedia.status === 'matched' ? matched.matches.wahapedia.refs[0] : '';
      const kdcUnit = kdcRef ? ctx.kdcUnitsByRef.get(kdcRef) : undefined;
      const wahaUnit = wahaRef ? ctx.wahaUnitsById.get(wahaRef) : undefined;

      const kdcSays: boolean | null =
        kdc && kdcUnit ? unitMatchesKdcRestrictions(kdcUnit, kdc) : null;
      const wahaSays: boolean | null =
        waha && wahaUnit ? (wahaAllowedIds ? wahaAllowedIds.has(wahaUnit.id) : false) : null;

      if (kdcSays === true && wahaSays === true) {
        yesBoth.push(unit.id);
      } else if (kdcSays !== null && wahaSays !== null && kdcSays !== wahaSays) {
        unsettled.push(unit.id);
        disagreedUnits.push(`${unit.name} (${kdcSays ? 'kdc' : 'wahapedia'})`);
      } else if (kdcSays === true || wahaSays === true) {
        unsettled.push(unit.id);
      }
    }
    yesBoth.sort(compareText);
    unsettled.sort(compareText);

    if (disagreedUnits.length > 0) {
      items.push({
        scope: 'enhancement',
        faction: ctx.faction,
        unit: offEnh.id,
        unitName: cleanDisplayName,
        category: 'disagreement',
        kind: 'enhancement-units',
        path: `${path}.units`,
        detail: `${disagreedUnits.length} unit(s) differ between 40kdc and Wahapedia: ${disagreedUnits.slice(0, 8).join(', ')}${disagreedUnits.length > 8 ? ', ...' : ''}`,
      });
    }
    if (yesBoth.length === 0 && unsettled.length === 0) {
      items.push({
        scope: 'enhancement',
        faction: ctx.faction,
        unit: offEnh.id,
        unitName: cleanDisplayName,
        category: 'gap',
        kind: 'no-eligible-units',
        path: `${path}.units`,
        detail: `no eligible units found for enhancement "${cleanDisplayName}"`,
      });
    }

    // Weapons (40kdc + Wahapedia Enhancements_wargear.csv).
    const wahaWargearRows = waha ? (ctx.wahaEnhancementWargear.get(waha.id) ?? []) : [];
    const weapons = buildEnhancementWeapons(
      ruleMatchKey(cleanDisplayName),
      ctx.kdcDetachmentId,
      ctx.kdcWeaponsInFaction,
      wahaWargearRows,
      ctx.faction,
      offEnh.id,
      cleanDisplayName,
      path,
      items
    );

    // Rules text (gdc else wahapedia, with Q8 text-completed).
    const gdcDesc = textField(gdc?.record, 'description');
    const wahaDesc = waha?.description ? waha.description.trim() || null : null;
    let text: string | null = null;
    let textSource: Enhancement['textSource'] = null;
    if (gdcDesc) {
      if (wahaDesc && shouldCompleteFromWahapedia(gdcDesc, wahaDesc, false)) {
        text = wahaDesc;
        textSource = 'wahapedia';
        items.push({
          scope: 'enhancement',
          faction: ctx.faction,
          unit: offEnh.id,
          unitName: cleanDisplayName,
          category: 'note',
          kind: 'text-completed',
          path: `${path}.text`,
          detail: 'game-datacards text is a strict substring of Wahapedia; completed from Wahapedia',
        });
      } else {
        text = gdcDesc;
        textSource = 'gdc';
        if (wahaDesc && wordingKey(gdcDesc) !== wordingKey(wahaDesc)) {
          items.push({
            scope: 'enhancement',
            faction: ctx.faction,
            unit: offEnh.id,
            unitName: cleanDisplayName,
            category: 'disagreement',
            kind: 'rules-wording',
            path: `${path}.text`,
            values: { gdc: gdcDesc, wahapedia: wahaDesc },
            result: gdcDesc,
          });
        }
      }
    } else if (wahaDesc) {
      text = wahaDesc;
      textSource = 'wahapedia';
    } else {
      items.push({
        scope: 'enhancement',
        faction: ctx.faction,
        unit: offEnh.id,
        unitName: cleanDisplayName,
        category: 'gap',
        kind: 'no-rules-text',
        path: `${path}.text`,
        detail: `no source provides rules text for enhancement "${cleanDisplayName}"`,
      });
    }

    // Check Singularity Matrix-style prose price mismatch (informational only; official already wins).
    built.push({
      id,
      officialId: offEnh.id,
      officialName: offEnh.name,
      name: cleanDisplayName,
      points: offEnh.points,
      upgrade,
      copies,
      ...(attachment ? { attachment } : {}),
      units: yesBoth,
      ...(unsettled.length > 0 ? { unsettledUnits: unsettled } : {}),
      ...(weapons && weapons.length > 0 ? { weapons } : {}),
      text,
      textSource,
      sourceRefs,
    });
  }

  built.sort((a, b) => compareText(a.id, b.id));
  return { enhancements: built, items };
}
