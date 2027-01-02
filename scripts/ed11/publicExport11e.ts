/**
 * Prose-free public export of the 11th-edition faction and rules data (task 28.60).
 * Pure: no file access, no clock, no environment reads, so the same inputs produce identical bytes
 * and Vitest can import it directly. The CLI (`scripts/export-public-11e.ts`) handles I/O.
 *
 * Pre-computes `phase` via `readPhases` from private text BEFORE stripping prose, removes all
 * verbatim GW wording (`text`, `when`, `target`, `effect`, `secondaryEffect`, `restrictions`,
 * `invulnerableSaveCondition`), validates every output file with `findProse` from
 * `scripts/publicDataShape.mjs`, and throws `Public11eExportError` if anything fails.
 */
import type {
  AttachTarget,
  Characteristic,
  GamePhase,
  ModelGroup,
  UnitRole,
  UnitStats,
  WargearChoiceGroup,
  WargearOption,
  Weapon,
} from '../../src/types/army';
import { itemKeyOf } from '../../src/utils/itemPrice';
import { GAME_PHASES, readPhases } from '../../src/utils/rulePhases';
import { getFactionDataSlug } from '../../src/utils/unitUtils';
import { findProse, MAX_ABILITY_TEXT } from '../publicDataShape.mjs';

/** Canonical display names of the five Space Marine chapters nested under `'Space Marines'`. */
export const CHAPTER_NAMES_11E: readonly string[] = [
  'Black Templars',
  'Blood Angels',
  'Dark Angels',
  'Deathwatch',
  'Space Wolves',
];

const CHAPTER_SET = new Set<string>(CHAPTER_NAMES_11E);

const LEADER_NAME_RE =
  /\b(sergeant|superior|nob|felarch|champion|aspiring|alpha|exarch|princeps|leader|commander|master|captain|lord|justicar|sybarite|acolyte|shas'ui|shas'vre|pack leader|prime|warboss)\b/i;

const PHASE_MAP: Readonly<Record<string, GamePhase>> = {
  command: 'Command',
  movement: 'Movement',
  shooting: 'Shooting',
  charge: 'Charge',
  fight: 'Fight',
};

const MAX_PROBLEMS = 50;
const MAX_OPTION_NAME = 90;
const MAX_OPTION_DESC = 160;
const MAX_STRING_LEN = 100;

export class Public11eExportError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    const shown = problems.slice(0, MAX_PROBLEMS);
    super(`Public 11th export failed (${problems.length} problem(s)):\n  ${shown.join('\n  ')}`);
    Object.setPrototypeOf(this, Public11eExportError.prototype);
    this.name = 'Public11eExportError';
    this.problems = shown;
  }
}

export interface Raw11eFactionFile {
  slug: string;
  data: Raw11eFactionData;
}

export interface Raw11eFactionData {
  formatVersion?: number;
  faction?: string;
  name: string;
  units: Raw11eUnit[];
}

interface Raw11eModel {
  id: string;
  name: string;
  min: number;
  max: number;
  statlineId: string;
}

interface Raw11eStatline {
  id: string;
  name: string;
  movement: Characteristic;
  toughness: Characteristic;
  save: Characteristic;
  wounds: Characteristic;
  leadership: Characteristic;
  objectiveControl: Characteristic;
  invulnerableSave?: Characteristic;
  invulnerableSaveCondition?: string;
}

interface Raw11ePointTier {
  composition: Record<string, number> | null;
  points: number;
  printed?: string;
}

interface Raw11eCopyBracket {
  minCopy: number;
  maxCopy?: number;
  pointTiers: Raw11ePointTier[];
}

interface Raw11ePaidWargear {
  id: string;
  name: string;
  points: number;
  itemIds?: string[];
}

interface Raw11eWeapon {
  id: string;
  name: string;
  profileGroup?: string;
  range: Characteristic;
  attacks: Characteristic;
  ballisticSkill?: Characteristic;
  weaponSkill?: Characteristic;
  strength: Characteristic;
  armourPenetration: Characteristic;
  damage: Characteristic;
  abilities?: string[];
}

interface Raw11eAbility {
  id?: string;
  type?: string;
  name: string;
  text?: string;
}

interface Raw11eLink {
  name: string;
  targetId?: string | null;
  targetFaction?: string | null;
}

interface Raw11eItemCount {
  itemId: string;
  count: number;
}

interface Raw11eStructuredOption {
  id: string;
  modelId: string | null;
  replaces: string[];
  choices: string[][];
  constraint?: {
    any_number?: boolean;
    max_count?: number;
    per_n_models?: number;
  };
}

interface Raw11eStructuredWargear {
  items?: { id: string; name: string; kind?: string; weapons?: string[] }[];
  defaults?: { modelId: string; items: Raw11eItemCount[] }[];
  options?: Raw11eStructuredOption[];
}

interface Raw11eUnit {
  id: string;
  officialId?: string;
  name: string;
  faction?: string;
  legends?: boolean;
  keywords?: string[];
  factionKeywords?: string[];
  statlines: Raw11eStatline[];
  models: Raw11eModel[];
  copyPointTiers?: Raw11eCopyBracket[];
  paidWargear?: Raw11ePaidWargear[];
  weapons?: Raw11eWeapon[];
  wargear?: {
    structured?: Raw11eStructuredWargear;
  };
  abilities?: Raw11eAbility[];
  leader?: Raw11eLink[];
  support?: Raw11eLink[];
  unresolvedAbilities?: string[];
  unresolvedKeywords?: string[];
  unresolvedFactionKeywords?: string[];
}

export interface Raw11eRulesFile {
  slug: string;
  data: Raw11eRulesData;
}

export interface Raw11eRulesData {
  formatVersion?: number;
  faction?: string;
  name: string;
  detachments: Raw11eDetachment[];
  sharedDetachments?: { id: string; officialId?: string; faction?: string }[];
  allies?: Raw11eAlly[];
}

interface Raw11eDetachmentRule {
  id: string;
  name: string;
  text?: string;
}

interface Raw11eEnhancement {
  id: string;
  name: string;
  points: number;
  upgrade?: boolean;
  copies?: number;
  units?: string[];
  attachment?: {
    type?: string;
    units?: Raw11eLink[];
  };
  text?: string;
}

export interface Raw11eStratagem {
  id: string;
  name: string;
  cpCost: number | null;
  turn?: string;
  phases?: string[];
  when?: string;
  target?: string;
  effect?: string;
  secondaryEffect?: string;
  secondaryEffectCost?: number;
  restrictions?: string;
}

interface Raw11eDetachment {
  id: string;
  name: string;
  detachmentPoints: number;
  forceDispositions?: string[];
  uniqueTags?: string[];
  rules?: Raw11eDetachmentRule[];
  enhancements?: Raw11eEnhancement[];
  stratagems?: Raw11eStratagem[];
}

interface Raw11eAlly {
  id: string;
  name: string;
  sourceFactions?: string[];
  detachments?: string[];
  units?: { officialId?: string; targetFaction: string; targetId: string }[];
  keywordLimits?: {
    keyword: string;
    battle_size: string;
    max_count: number;
    exemptions?: { donor_keywords: string[]; receiver_keywords: string[] }[];
  }[];
  cannotBeWarlord: boolean;
  cannotTakeEnhancements: boolean;
  exclusive: boolean;
  crossChecked?: boolean;
}

export interface Raw11eCoreData {
  formatVersion?: number;
  stratagems: Raw11eStratagem[];
}

export interface Public11eExportInput {
  factions: Raw11eFactionFile[];
  rules: Raw11eRulesFile[];
  core: Raw11eCoreData;
  /** Optional official chapter page unit ids (slug -> official unit ids) for `excludedBaseUnitIds`. */
  officialChapterUnitIds?: Readonly<Record<string, readonly string[]>>;
}

export interface Public11eExportFile {
  path: string;
  text: string;
}

export interface Public11eExportReport {
  factionFiles: number;
  units: number;
  legendsUnits: number;
  paidWargearUnits: number;
  nullCompositionTiers: number;
  factionsTopLevel: number;
  subFactions: number;
  detachments: number;
  enhancements: number;
  stratagems: number;
  coreStratagems: number;
  allies: number;
  conditionsStripped: number;
}

interface Public11eAbility {
  name: string;
  phase?: GamePhase[];
}

interface Public11ePointTier {
  composition: Record<string, number> | null;
  points: number;
}

interface Public11eCopyPointBracket {
  minCopy: number;
  maxCopy?: number;
  pointTiers: Public11ePointTier[];
}

interface Public11eUnit {
  id: string;
  name: string;
  faction: string;
  role: UnitRole;
  basePoints: number;
  stats: UnitStats;
  options: [];
  weapons: Weapon[];
  abilities: (string | Public11eAbility)[];
  modelGroups?: Record<string, ModelGroup>;
  pointTiers?: Public11ePointTier[];
  copyPointTiers?: Public11eCopyPointBracket[];
  wargearPoints?: Record<string, number>;
  isLeader?: boolean;
  isSupport?: boolean;
  leaderTargets?: AttachTarget[];
  supportTargets?: AttachTarget[];
  isLegends?: boolean;
  isEpicHero?: boolean;
  keywords?: string[];
  factionKeywords?: string[];
  unresolvedAbilities?: string[];
  unresolvedKeywords?: string[];
  unresolvedFactionKeywords?: string[];
}

interface Public11eStratagemMeta {
  id: string;
  name: string;
  cp: number | null;
  turn?: 'either' | 'yours' | 'opponent';
  phase?: GamePhase[];
}

interface Public11eDetachmentRuleMeta {
  id: string;
  name: string;
  phase?: GamePhase[];
}

interface Public11eEnhancementMeta {
  id: string;
  name: string;
  points: number;
  upgrade?: boolean;
  copies?: number;
  eligibleUnitIds?: string[];
  grantsLeader?: string[];
}

interface Public11eDetachmentMeta {
  id: string;
  name: string;
  dpCost: number;
  forceDispositions: string[];
  uniqueTags: string[];
  enhancements: Public11eEnhancementMeta[];
  rules?: Public11eDetachmentRuleMeta[];
  stratagems?: Public11eStratagemMeta[];
}

interface Public11eAllyOption {
  id: string;
  name: string;
  sourceFactions: string[];
  detachments: string[];
  units: { officialId?: string; targetFaction: string; targetId: string }[];
  keywordLimits?: {
    keyword: string;
    battle_size: string;
    max_count: number;
    exemptions?: { donor_keywords: string[]; receiver_keywords: string[] }[];
  }[];
  cannotBeWarlord: boolean;
  cannotTakeEnhancements: boolean;
  exclusive: boolean;
  crossChecked?: boolean;
}

export interface Public11eChapterOverlay {
  baseFaction: string;
  excludedBaseUnitIds: string[];
}

export interface Public11eRulesBundle {
  factions: string[];
  subFactions: Record<string, string[]>;
  detachments: Record<string, string[]>;
  detachmentMeta: Record<string, Public11eDetachmentMeta[]>;
  coreStratagems: Public11eStratagemMeta[];
  allyOptions11e: Record<string, Public11eAllyOption[]>;
  armyFactionKeywords: Record<string, string[]>;
  chapterOverlays: Record<string, Public11eChapterOverlay>;
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const cleanText = (text: string): string =>
  text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const cleanAbilityName = (name: string): string =>
  cleanText(name).replace(/:\s*$/, '').trim();

const sanitizeString = (text: string, maxLen = MAX_STRING_LEN): string => {
  const cleaned = cleanText(text);
  return cleaned.length <= maxLen ? cleaned : cleaned.slice(0, maxLen).trim();
};

const serializeCanonical = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';

const deriveRole = (keywords: readonly string[]): UnitRole => {
  const lower = new Set(keywords.map((kw) => kw.trim().toLowerCase()));
  if (lower.has('character')) return 'HQ';
  if (lower.has('battleline')) return 'TROOPS';
  if (lower.has('dedicated transport')) return 'DEDICATED_TRANSPORT';
  return 'ELITES';
};

const convertStats = (raw: Raw11eStatline, report: Public11eExportReport): UnitStats => {
  if (raw.invulnerableSaveCondition !== undefined) {
    report.conditionsStripped += 1;
  }
  const stats: UnitStats = {
    movement: raw.movement,
    toughness: raw.toughness,
    save: raw.save,
    wounds: raw.wounds,
    leadership: raw.leadership,
    objectiveControl: raw.objectiveControl,
  };
  if (raw.invulnerableSave !== undefined && raw.invulnerableSave !== '-') {
    stats.invulnerableSave = raw.invulnerableSave;
  }
  return stats;
};

const convertWeapon = (raw: Raw11eWeapon): Weapon => {
  const weapon: Weapon = {
    id: raw.id,
    name: sanitizeString(raw.name),
    range: raw.range,
    attacks: raw.attacks,
    strength: raw.strength,
    armourPenetration: raw.armourPenetration,
    damage: raw.damage,
    abilities: (raw.abilities ?? [])
      .map((a) => sanitizeString(a, MAX_ABILITY_TEXT))
      .filter((a) => a !== ''),
  };
  if (typeof raw.profileGroup === 'string' && raw.profileGroup.trim() !== '') {
    weapon.profileGroup = sanitizeString(raw.profileGroup);
  }
  if (raw.ballisticSkill !== undefined) weapon.ballisticSkill = raw.ballisticSkill;
  if (raw.weaponSkill !== undefined) weapon.weaponSkill = raw.weaponSkill;
  return weapon;
};

const convertAbility = (raw: Raw11eAbility): string | Public11eAbility => {
  const name = sanitizeString(cleanAbilityName(raw.name), MAX_ABILITY_TEXT);
  const phases = typeof raw.text === 'string' && raw.text.trim() !== ''
    ? readPhases(raw.text).phases
    : [];
  return phases.length > 0 ? { name, phase: phases } : name;
};

const slugify = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'option';

const formatChoiceItems = (
  itemIds: readonly string[],
  itemNames: ReadonlyMap<string, string>
): string => {
  const counts = new Map<string, number>();
  for (const id of itemIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const parts = Array.from(counts.entries()).map(([id, count]) => {
    const name = itemNames.get(id) ?? id.replace(/-/g, ' ');
    return count > 1 ? `${count}x ${name}` : name;
  });
  let label =
    parts.length <= 1
      ? (parts[0] ?? '')
      : parts.length === 2
        ? `${parts[0]} and ${parts[1]}`
        : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  if (label.length > MAX_OPTION_NAME) {
    label = parts.join(', ');
  }
  if (label.length > MAX_OPTION_NAME) {
    label = label.slice(0, MAX_OPTION_NAME - 3).trim() + '...';
  }
  return cleanText(label);
};

const buildOptionDescription = (groupName: string, optionName: string): string => {
  const full = `${cleanText(groupName)}: ${optionName}`;
  if (full.length <= MAX_OPTION_DESC && !/[.!?](\s|$)/.test(cleanText(groupName))) {
    return full;
  }
  return optionName;
};

const buildModelGroups = (
  raw: Raw11eUnit,
  report: Public11eExportReport
): Record<string, ModelGroup> | undefined => {
  if (!Array.isArray(raw.models) || raw.models.length === 0) return undefined;
  const statById = new Map<string, Raw11eStatline>();
  for (const s of raw.statlines ?? []) statById.set(s.id, s);
  const fallbackStat = raw.statlines[0];

  const structured = raw.wargear?.structured;
  const itemNames = new Map<string, string>();
  for (const it of structured?.items ?? []) itemNames.set(it.id, cleanText(it.name));

  const defaultsByModel = new Map<string, Map<string, number>>();
  for (const def of structured?.defaults ?? []) {
    const map = defaultsByModel.get(def.modelId) ?? new Map<string, number>();
    for (const ic of def.items ?? []) {
      if (ic.count > 0) map.set(ic.itemId, (map.get(ic.itemId) ?? 0) + ic.count);
    }
    defaultsByModel.set(def.modelId, map);
  }

  // Track which equipped item ids have been claimed by a choice group's `replaces` per model so
  // no item is ever replaced twice or hidden while only partially replaced.
  const replacedByModel = new Map<string, Set<string>>();
  const optionsByModel = new Map<string, Raw11eStructuredOption[]>();
  const modelIds = raw.models.map((m) => m.id);
  for (const mId of modelIds) {
    optionsByModel.set(mId, []);
    replacedByModel.set(mId, new Set<string>());
  }

  for (const opt of structured?.options ?? []) {
    if (opt.modelId !== null && optionsByModel.has(opt.modelId)) {
      optionsByModel.get(opt.modelId)!.push(opt);
      continue;
    }
    // `modelId === null`: attach to every model carrying all replaced items, or the first model
    // when nothing is replaced (or no model matches).
    const replaces = opt.replaces ?? [];
    const matching =
      replaces.length > 0
        ? modelIds.filter((mId) => {
            const defs = defaultsByModel.get(mId);
            return defs !== undefined && replaces.every((r) => (defs.get(r) ?? 0) > 0);
          })
        : [];
    const targets = matching.length > 0 ? matching : [modelIds[0]];
    for (const tId of targets) {
      optionsByModel.get(tId)?.push(opt);
    }
  }

  const groups: Record<string, ModelGroup> = {};
  raw.models.forEach((model, modelIndex) => {
    const statline = statById.get(model.statlineId) ?? fallbackStat;
    const stats = convertStats(statline, report);
    const category: 'leader' | 'follower' =
      raw.models.length > 1 && (modelIndex === 0 || LEADER_NAME_RE.test(model.name))
        ? 'leader'
        : 'follower';

    const defMap = defaultsByModel.get(model.id) ?? new Map<string, number>();
    const equippedWargear = Array.from(defMap.keys());
    const equippedCounts: Record<string, number> = {};
    const wargearNames: Record<string, string> = {};
    for (const [itemId, count] of Array.from(defMap.entries())) {
      wargearNames[itemId] = sanitizeString(itemNames.get(itemId) ?? itemId.replace(/-/g, ' '));
      if (count >= 2) equippedCounts[itemId] = count;
    }

    const wargearGroups: WargearChoiceGroup[] = [];
    const availableOptions: WargearOption[] = [];
    const claimed = replacedByModel.get(model.id)!;
    const seenOptionIds = new Set<string>();
    const uniqueOptId = (base: string): string => {
      let id = base;
      for (let n = 2; seenOptionIds.has(id); n += 1) id = `${base}-${n}`;
      seenOptionIds.add(id);
      return id;
    };

    (optionsByModel.get(model.id) ?? []).forEach((opt, optIdx) => {
      const choices = (opt.choices ?? []).filter((c) => Array.isArray(c) && c.length > 0);
      if (choices.length === 0) return;

      const replaces = opt.replaces ?? [];
      const replaceCounts = new Map<string, number>();
      for (const r of replaces) replaceCounts.set(r, (replaceCounts.get(r) ?? 0) + 1);

      // Only set `replaces` when every replaced item is equipped, unclaimed by an earlier group,
      // and its total equipped multiplicity matches the number replaced. This prevents both
      // double-counting and silently hiding unreplaced copies.
      const canReplace =
        replaces.length > 0 &&
        Array.from(replaceCounts.entries()).every(
          ([itemId, reqCount]) => !claimed.has(itemId) && (defMap.get(itemId) ?? 0) === reqCount
        );

      const groupId = `group-${optIdx + 1}-${slugify(opt.id)}`;
      const isSingleModel = model.max <= 1;
      const constraint = opt.constraint ?? {};
      const maxCount =
        typeof constraint.max_count === 'number' && constraint.max_count > 0
          ? constraint.max_count
          : undefined;
      const perModels =
        typeof constraint.per_n_models === 'number' && constraint.per_n_models > 0
          ? constraint.per_n_models
          : undefined;

      const groupName = canReplace
        ? sanitizeString(`Replace ${formatChoiceItems(replaces, itemNames)}`, 80)
        : choices.length === 1
          ? sanitizeString(formatChoiceItems(choices[0], itemNames), 80)
          : sanitizeString('Wargear Option', 80);

      const groupOptions: WargearOption[] = [];
      let defaultOptionIds: string[] = [];

      if (canReplace) {
        for (const itemId of Array.from(replaceCounts.keys())) claimed.add(itemId);
        const defaultKey = replaces.slice().sort(byCodeUnit).join('+');
        const defaultName = formatChoiceItems(replaces, itemNames);
        const defaultOptId = uniqueOptId(`${groupId}-default-${slugify(defaultKey)}`);
        defaultOptionIds = [defaultOptId];
        groupOptions.push({
          id: defaultOptId,
          name: defaultName,
          description: buildOptionDescription(groupName, defaultName),
          groupId,
        });
      }

      const seenChoiceKeys = new Set<string>(
        canReplace ? [replaces.slice().sort(byCodeUnit).join('+')] : []
      );
      for (const ch of choices) {
        const key = ch.slice().sort(byCodeUnit).join('+');
        if (seenChoiceKeys.has(key)) continue;
        seenChoiceKeys.add(key);
        const optName = formatChoiceItems(ch, itemNames);
        const optId = uniqueOptId(`${groupId}-${slugify(key)}`);
        const entry: WargearOption = {
          id: optId,
          name: optName,
          description: buildOptionDescription(groupName, optName),
          groupId,
        };
        if (!isSingleModel && maxCount !== undefined && !canReplace) {
          entry.unitMax = maxCount;
        }
        groupOptions.push(entry);
      }

      const effectiveMax = canReplace
        ? 1
        : isSingleModel && maxCount !== undefined
          ? Math.min(maxCount, groupOptions.length)
          : 1;

      if (effectiveMax === 1 && groupOptions.length > 1) {
        for (const o of groupOptions) {
          o.exclusiveWith = groupOptions.filter((other) => other.id !== o.id).map((x) => x.id);
        }
      }

      const choiceGroup: WargearChoiceGroup = {
        id: groupId,
        name: groupName,
        min: canReplace ? 1 : 0,
        max: effectiveMax,
        defaultOptionIds,
      };
      if (canReplace) {
        choiceGroup.replaces = Array.from(replaceCounts.keys());
      }
      if (!isSingleModel && perModels !== undefined && !canReplace) {
        choiceGroup.perModels = perModels;
      }

      wargearGroups.push(choiceGroup);
      availableOptions.push(...groupOptions);
    });

    const modelGroup: ModelGroup = {
      id: model.id,
      name: sanitizeString(model.name),
      category,
      stats,
      minQuantity: model.min,
      maxQuantity: model.max,
      availableOptions,
      equippedWargear,
    };
    if (wargearGroups.length > 0) modelGroup.wargearGroups = wargearGroups;
    if (Object.keys(wargearNames).length > 0) modelGroup.wargearNames = wargearNames;
    if (Object.keys(equippedCounts).length > 0) modelGroup.equippedCounts = equippedCounts;

    groups[model.id] = modelGroup;
  });

  return groups;
};

const convertTier = (raw: Raw11ePointTier, report: Public11eExportReport): Public11ePointTier => {
  if (raw.composition === null) report.nullCompositionTiers += 1;
  return {
    composition: raw.composition === null ? null : { ...raw.composition },
    points: raw.points,
  };
};

const convertLink = (
  link: Raw11eLink,
  slugToOutSlug: ReadonlyMap<string, string>
): AttachTarget => ({
  name: sanitizeString(link.name),
  targetId: link.targetId ?? null,
  targetFaction:
    link.targetFaction === undefined || link.targetFaction === null
      ? null
      : (slugToOutSlug.get(link.targetFaction) ?? link.targetFaction),
});

const convertUnit = (
  raw: Raw11eUnit,
  factionName: string,
  slugToOutSlug: ReadonlyMap<string, string>,
  report: Public11eExportReport
): Public11eUnit => {
  const keywords = (raw.keywords ?? []).map((kw) => sanitizeString(kw)).filter((kw) => kw !== '');
  const factionKeywords = (raw.factionKeywords ?? [])
    .map((kw) => sanitizeString(kw))
    .filter((kw) => kw !== '');
  const role = deriveRole(keywords);
  const copyBrackets = (raw.copyPointTiers ?? []).map(
    (bracket): Public11eCopyPointBracket => {
      const converted: Public11eCopyPointBracket = {
        minCopy: bracket.minCopy,
        pointTiers: (bracket.pointTiers ?? []).map((tier) => convertTier(tier, report)),
      };
      if (bracket.maxCopy !== undefined) converted.maxCopy = bracket.maxCopy;
      return converted;
    }
  );
  const pointTiers = copyBrackets[0]?.pointTiers ?? [];
  const basePoints =
    pointTiers.length > 0
      ? Math.min(...pointTiers.map((t) => (Number.isFinite(t.points) && t.points >= 0 ? t.points : 0)))
      : 0;

  const modelGroups = buildModelGroups(raw, report);
  const stats = convertStats(raw.statlines[0], report);
  const weapons = (raw.weapons ?? []).map(convertWeapon);
  const abilities = (raw.abilities ?? []).map(convertAbility);

  const unit: Public11eUnit = {
    id: raw.id,
    name: sanitizeString(raw.name),
    faction: factionName,
    role,
    basePoints,
    stats,
    options: [],
    weapons,
    abilities,
  };
  if (modelGroups !== undefined) unit.modelGroups = modelGroups;
  if (pointTiers.length > 0) unit.pointTiers = pointTiers;
  if (copyBrackets.length > 1) unit.copyPointTiers = copyBrackets;

  if (Array.isArray(raw.paidWargear) && raw.paidWargear.length > 0) {
    const wargearPoints: Record<string, number> = {};
    for (const pw of raw.paidWargear) {
      if (typeof pw.points === 'number' && Number.isFinite(pw.points) && pw.points >= 0) {
        wargearPoints[itemKeyOf(pw.name)] = pw.points;
      }
    }
    if (Object.keys(wargearPoints).length > 0) {
      unit.wargearPoints = wargearPoints;
      report.paidWargearUnits += 1;
    }
  }

  if (Array.isArray(raw.leader) && raw.leader.length > 0) {
    unit.isLeader = true;
    unit.leaderTargets = raw.leader.map((l) => convertLink(l, slugToOutSlug));
  }
  if (Array.isArray(raw.support) && raw.support.length > 0) {
    unit.isSupport = true;
    unit.supportTargets = raw.support.map((s) => convertLink(s, slugToOutSlug));
  }
  if (raw.legends === true) {
    unit.isLegends = true;
    report.legendsUnits += 1;
  }
  if (keywords.some((kw) => kw.toLowerCase() === 'epic hero')) {
    unit.isEpicHero = true;
  }
  if (keywords.length > 0) unit.keywords = keywords;
  if (factionKeywords.length > 0) unit.factionKeywords = factionKeywords;
  if (Array.isArray(raw.unresolvedAbilities) && raw.unresolvedAbilities.length > 0) {
    unit.unresolvedAbilities = raw.unresolvedAbilities.map((s) => sanitizeString(s));
  }
  if (Array.isArray(raw.unresolvedKeywords) && raw.unresolvedKeywords.length > 0) {
    unit.unresolvedKeywords = raw.unresolvedKeywords.map((s) => sanitizeString(s));
  }
  if (Array.isArray(raw.unresolvedFactionKeywords) && raw.unresolvedFactionKeywords.length > 0) {
    unit.unresolvedFactionKeywords = raw.unresolvedFactionKeywords.map((s) => sanitizeString(s));
  }
  return unit;
};

const normalizeTurn = (turn: string | undefined): 'either' | 'yours' | 'opponent' | undefined => {
  if (turn === 'your' || turn === 'yours') return 'yours';
  if (turn === 'either' || turn === 'opponent') return turn;
  return undefined;
};

const normalizePhases = (phases: readonly string[] | undefined): GamePhase[] => {
  if (!Array.isArray(phases) || phases.length === 0) return [];
  const mapped = new Set<GamePhase>();
  for (const p of phases) {
    const known = PHASE_MAP[p.trim().toLowerCase()];
    if (known !== undefined) mapped.add(known);
  }
  return GAME_PHASES.filter((known) => mapped.has(known));
};

const convertStratagem = (raw: Raw11eStratagem): Public11eStratagemMeta => {
  const out: Public11eStratagemMeta = {
    id: raw.id,
    name: sanitizeString(raw.name),
    cp: typeof raw.cpCost === 'number' && Number.isFinite(raw.cpCost) ? raw.cpCost : null,
  };
  const turn = normalizeTurn(raw.turn);
  if (turn !== undefined) out.turn = turn;
  const phase = normalizePhases(raw.phases);
  if (phase.length > 0) out.phase = phase;
  return out;
};

const convertDetachment = (
  raw: Raw11eDetachment,
  report: Public11eExportReport
): Public11eDetachmentMeta => {
  const enhancements: Public11eEnhancementMeta[] = (raw.enhancements ?? []).map((enh) => {
    report.enhancements += 1;
    const out: Public11eEnhancementMeta = {
      id: enh.id,
      name: sanitizeString(enh.name),
      points: enh.points,
    };
    if (enh.upgrade === true) out.upgrade = true;
    if (typeof enh.copies === 'number' && Number.isFinite(enh.copies)) out.copies = enh.copies;
    if (Array.isArray(enh.units) && enh.units.length > 0) out.eligibleUnitIds = [...enh.units];
    if (enh.attachment?.type === 'leader' && Array.isArray(enh.attachment.units) && enh.attachment.units.length > 0) {
      out.grantsLeader = enh.attachment.units.map((u) => sanitizeString(u.targetId ?? u.name));
    }
    return out;
  });

  const meta: Public11eDetachmentMeta = {
    id: raw.id,
    name: sanitizeString(raw.name),
    dpCost: raw.detachmentPoints,
    forceDispositions: (raw.forceDispositions ?? []).map((fd) => sanitizeString(fd)),
    uniqueTags: (raw.uniqueTags ?? []).map((tag) => sanitizeString(tag)),
    enhancements,
  };
  if (Array.isArray(raw.rules) && raw.rules.length > 0) {
    meta.rules = raw.rules.map((rule) => {
      const phases = typeof rule.text === 'string' && rule.text.trim() !== ''
        ? readPhases(rule.text).phases
        : [];
      const out: Public11eDetachmentRuleMeta = {
        id: rule.id,
        name: sanitizeString(rule.name),
      };
      if (phases.length > 0) out.phase = phases;
      return out;
    });
  }
  if (Array.isArray(raw.stratagems) && raw.stratagems.length > 0) {
    meta.stratagems = raw.stratagems.map((s) => {
      report.stratagems += 1;
      return convertStratagem(s);
    });
  }
  return meta;
};

const convertAlly = (
  raw: Raw11eAlly,
  slugToOutSlug: ReadonlyMap<string, string>,
  report: Public11eExportReport
): Public11eAllyOption => {
  report.allies += 1;
  const out: Public11eAllyOption = {
    id: raw.id,
    name: sanitizeString(raw.name),
    sourceFactions: (raw.sourceFactions ?? []).map((s) => slugToOutSlug.get(s) ?? s),
    detachments: [...(raw.detachments ?? [])],
    units: (raw.units ?? []).map((u) => ({
      ...(u.officialId !== undefined ? { officialId: u.officialId } : {}),
      targetFaction: slugToOutSlug.get(u.targetFaction) ?? u.targetFaction,
      targetId: u.targetId,
    })),
    cannotBeWarlord: raw.cannotBeWarlord,
    cannotTakeEnhancements: raw.cannotTakeEnhancements,
    exclusive: raw.exclusive,
  };
  if (Array.isArray(raw.keywordLimits) && raw.keywordLimits.length > 0) {
    out.keywordLimits = raw.keywordLimits.map((lim) => ({
      keyword: sanitizeString(lim.keyword),
      battle_size: sanitizeString(lim.battle_size),
      max_count: lim.max_count,
      ...(Array.isArray(lim.exemptions) && lim.exemptions.length > 0
        ? {
            exemptions: lim.exemptions.map((ex) => ({
              donor_keywords: ex.donor_keywords.map((k) => sanitizeString(k)),
              receiver_keywords: ex.receiver_keywords.map((k) => sanitizeString(k)),
            })),
          }
        : {}),
    }));
  }
  if (raw.crossChecked !== undefined) out.crossChecked = raw.crossChecked;
  return out;
};

/**
 * Builds all 30 prose-free 11th-edition faction files (`11th/factions/<appSlug>.json`) and the
 * combined rules bundle (`11th/rules.json`), validating every file with `findProse`.
 */
export const buildPublic11eExport = (
  input: Public11eExportInput
): { files: Public11eExportFile[]; report: Public11eExportReport } => {
  const problems: string[] = [];
  const report: Public11eExportReport = {
    factionFiles: 0,
    units: 0,
    legendsUnits: 0,
    paidWargearUnits: 0,
    nullCompositionTiers: 0,
    factionsTopLevel: 0,
    subFactions: 0,
    detachments: 0,
    enhancements: 0,
    stratagems: 0,
    coreStratagems: 0,
    allies: 0,
    conditionsStripped: 0,
  };
  const files: Public11eExportFile[] = [];

  // Map every source slug to the app's `getFactionDataSlug(displayName)` (handles T'au / Emperor's).
  const slugToOutSlug = new Map<string, string>();
  for (const f of input.factions) {
    slugToOutSlug.set(f.slug, getFactionDataSlug(f.data.name));
  }

  const seenOutSlugs = new Set<string>();
  const sortedFactions = [...input.factions].sort((a, b) =>
    byCodeUnit(getFactionDataSlug(a.data.name), getFactionDataSlug(b.data.name))
  );

  for (const faction of sortedFactions) {
    const outSlug = getFactionDataSlug(faction.data.name);
    if (seenOutSlugs.has(outSlug)) {
      problems.push(`${outSlug} | -: duplicate output slug`);
      continue;
    }
    seenOutSlugs.add(outSlug);

    const units: Public11eUnit[] = faction.data.units.map((u) => {
      report.units += 1;
      return convertUnit(u, faction.data.name, slugToOutSlug, report);
    });
    const proseProblems = findProse('faction11e', units);
    for (const msg of proseProblems) {
      problems.push(`11th/factions/${outSlug}.json | ${msg}`);
    }
    files.push({
      path: `11th/factions/${outSlug}.json`,
      text: serializeCanonical(units),
    });
    report.factionFiles += 1;
  }

  // Build Space Marines detachment lookup so chapters get their exact shared detachments explicitly.
  const smRules = input.rules.find((r) => r.slug === 'space-marines');
  const smDetById = new Map<string, Public11eDetachmentMeta>();
  if (smRules !== undefined) {
    for (const det of smRules.data.detachments ?? []) {
      smDetById.set(det.id, convertDetachment(det, { ...report }));
    }
  }

  const topLevelFactions: string[] = [];
  const subFactions: Record<string, string[]> = {};
  const detachments: Record<string, string[]> = {};
  const detachmentMeta: Record<string, Public11eDetachmentMeta[]> = {};
  const allyOptions11e: Record<string, Public11eAllyOption[]> = {};
  const chaptersFound: string[] = [];

  const sortedRules = [...input.rules].sort((a, b) => byCodeUnit(a.data.name, b.data.name));
  for (const ruleFile of sortedRules) {
    const name = ruleFile.data.name;
    if (CHAPTER_SET.has(name)) {
      chaptersFound.push(name);
    } else {
      topLevelFactions.push(name);
    }

    const ownMeta = (ruleFile.data.detachments ?? []).map((det) => {
      report.detachments += 1;
      return convertDetachment(det, report);
    });
    const sharedMeta: Public11eDetachmentMeta[] = [];
    for (const shared of ruleFile.data.sharedDetachments ?? []) {
      const found = smDetById.get(shared.id);
      if (found === undefined) {
        problems.push(`rules/${ruleFile.slug}.json | shared detachment '${shared.id}' not found in space-marines`);
      } else {
        sharedMeta.push(found);
      }
    }
    const allMeta = [...ownMeta, ...sharedMeta].sort((a, b) => byCodeUnit(a.name, b.name));
    detachmentMeta[name] = allMeta;
    detachments[name] = allMeta.map((d) => d.name);

    if (Array.isArray(ruleFile.data.allies) && ruleFile.data.allies.length > 0) {
      allyOptions11e[name] = ruleFile.data.allies.map((a) => convertAlly(a, slugToOutSlug, report));
    }
  }

  if (chaptersFound.length > 0) {
    subFactions['Space Marines'] = chaptersFound.sort(byCodeUnit);
  }
  const coreStratagems = (input.core.stratagems ?? []).map((s) => {
    report.coreStratagems += 1;
    return convertStratagem(s);
  });

  const armyFactionKeywords: Record<string, string[]> = {};
  for (const faction of sortedFactions) {
    const name = faction.data.name;
    if (name === 'Space Marines' || CHAPTER_SET.has(name)) {
      armyFactionKeywords[name] = ['Adeptus Astartes'];
      continue;
    }
    const keywords = new Set<string>();
    for (const u of faction.data.units) {
      for (const kw of u.factionKeywords ?? []) {
        const cleaned = sanitizeString(kw);
        if (cleaned !== '') keywords.add(cleaned);
      }
    }
    armyFactionKeywords[name] = Array.from(keywords).sort(byCodeUnit);
  }

  const chapterOverlays: Record<string, Public11eChapterOverlay> = {};
  const smFaction = input.factions.find((f) => f.slug === 'space-marines');
  for (const ruleFile of sortedRules) {
    const name = ruleFile.data.name;
    if (!CHAPTER_SET.has(name)) continue;
    const officialIds = input.officialChapterUnitIds?.[ruleFile.slug];
    const chapterFaction = input.factions.find((f) => f.slug === ruleFile.slug);
    const ownIds = new Set((chapterFaction?.data.units ?? []).map((u) => u.id));
    let excludedBaseUnitIds: string[] = [];
    if (smFaction !== undefined && officialIds !== undefined) {
      const allowed = new Set(officialIds);
      excludedBaseUnitIds = smFaction.data.units
        .filter(
          (u) =>
            u.legends !== true &&
            u.officialId !== undefined &&
            !allowed.has(u.officialId) &&
            !ownIds.has(u.id)
        )
        .map((u) => u.id)
        .sort(byCodeUnit);
    }
    chapterOverlays[name] = {
      baseFaction: 'Space Marines',
      excludedBaseUnitIds,
    };
  }

  const rulesBundle: Public11eRulesBundle = {
    factions: topLevelFactions.sort(byCodeUnit),
    subFactions,
    detachments,
    detachmentMeta,
    coreStratagems,
    allyOptions11e,
    armyFactionKeywords,
    chapterOverlays,
  };
  report.factionsTopLevel = rulesBundle.factions.length;
  report.subFactions = chaptersFound.length;

  const rulesProblems = findProse('rules11e', rulesBundle);
  for (const msg of rulesProblems) {
    problems.push(`11th/rules.json | ${msg}`);
  }
  files.push({
    path: '11th/rules.json',
    text: serializeCanonical(rulesBundle),
  });

  if (problems.length > 0) {
    throw new Public11eExportError(problems);
  }
  return { files, report };
};
