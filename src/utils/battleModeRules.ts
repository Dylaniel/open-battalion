/**
 * What Battle Mode lists for an army in a phase. Pure: no I/O, no React.
 *
 * A rule's phases are its own `phase` field when the data has one, else what its text says
 * (`readPhases`, deliberately narrow; a rule without text has none to read). A rule with neither
 * belongs to no phase and is listed in every one. A rule without text lists its name alone. "All" lists everything in one group, in the army's order.
 */
import type {
  Army,
  DetachmentBonus,
  DetachmentEnhancementMeta,
  DetachmentMeta,
  DetachmentStratagemMeta,
  GamePhase,
  Unit,
} from '../types/army';
import type { DataPack } from '../types/dataPack';
import type { StratagemEntry, StratagemTurn } from '../types/reference';
import { abilityGroup, abilityParts } from './abilityDisplay';
import { getArmyUnits } from './armyDefinitions';
import { getEnhancementPoints } from './armyPricing';
import { findDetachmentMeta } from './battleSize';
import { shownAbilities } from './chapterRule';
import { applyDataPackToDetachmentMeta, applyDataPackToUnit } from './dataPackImport';
import { invulnerableSaveRuleNames } from './invulnerableSave';
import { drawItemEffects, itemSaveRuleNames } from './itemEffects';
import { getReferenceGuide } from './referenceData';
import { resolveUnit } from './resolveUnit';
import { isGamePhase, readPhases } from './rulePhases';
import { getArmyDetachments, getDetachmentMetaList } from './subFactions';
import { getAttachmentRole } from './unitAttachment';

export type RuleSource =
  | 'Ability'
  | 'Unit Detachment Bonus'
  | 'Weapon Detachment Bonus'
  | 'Detachment Rule'
  | 'Enhancement';

export interface BattleModeRule {
  /** Army-unit instance id, keeping duplicate copies of a datasheet separate when grouping. */
  unitId?: string;
  unitName: string;
  ruleName: string;
  /** Absent for a rule the data gives no text (the public prose-free data). */
  description?: string;
  /** Optional heading for selectable abilities printed as a "choose one" section. */
  group?: string;
  source: RuleSource;
  weaponName?: string;
  /** 11th edition: owning detachment name for detachment rules and enhancements. */
  detachmentName?: string;
  /** 11th edition: compact role, attachment, enhancement and upgrade pills. */
  badges?: readonly string[];
  /** Empty when the rule is tied to no phase. */
  phases: GamePhase[];
}

export type GroupedBattleModeEntry =
  | { kind: 'single'; rule: BattleModeRule }
  | { kind: 'group'; unitId?: string; unitName: string; group: string; rules: BattleModeRule[] };

/**
 * Groups Battle Mode rules sharing the same unit instance and non-empty `group` heading at the
 * position of their first member. Prefers `unitId` when present, falling back to `unitName` for
 * legacy callers without `unitId`.
 */
export const groupBattleModeRules = (
  rules: readonly BattleModeRule[]
): GroupedBattleModeEntry[] => {
  const out: GroupedBattleModeEntry[] = [];
  const byKey = new Map<string, Extract<GroupedBattleModeEntry, { kind: 'group' }>>();
  for (const rule of rules) {
    const group = rule.group?.trim();
    if (group === undefined || group === '') {
      out.push({ kind: 'single', rule });
      continue;
    }
    const unitKey = rule.unitId !== undefined ? `id:${rule.unitId}` : `name:${rule.unitName}`;
    const key = `${unitKey}\0${group}`;
    const existing = byKey.get(key);
    if (existing !== undefined) {
      existing.rules.push(rule);
    } else {
      const bucket: Extract<GroupedBattleModeEntry, { kind: 'group' }> = {
        kind: 'group',
        ...(rule.unitId === undefined ? {} : { unitId: rule.unitId }),
        unitName: rule.unitName,
        group,
        rules: [rule],
      };
      byKey.set(key, bucket);
      out.push(bucket);
    }
  }
  return out;
};

export interface BattleModeRules {
  /** The rules for the chosen phase; every rule when the choice is "All". */
  forPhase: BattleModeRule[];
  /** The rules tied to no phase, which apply to whichever one is chosen; empty for "All". */
  noPhase: BattleModeRule[];
  /** The Core Stratagems usable then; only an 11th edition army has any. */
  stratagems: StratagemEntry[];
  /** The selected detachments' stratagems usable then; empty when none are defined. */
  detachmentStratagems: StratagemEntry[];
}

const trimOrUndefined = (text: string | undefined): string | undefined => {
  if (typeof text !== 'string') return undefined;
  const trimmed = text.trim();
  return trimmed === '' ? undefined : trimmed;
};

/** An explicit phase wins over the text. "Any" in the data is no phase. */
const resolvePhases = (explicit: readonly string[] | undefined, text?: string): GamePhase[] => {
  if (explicit === undefined || explicit.length === 0) {
    return text === undefined ? [] : readPhases(text).phases;
  }
  return explicit.includes('Any') ? [] : explicit.filter(isGamePhase);
};

const resolveDetachmentKeys = (
  army: Army,
  detachment?: string | readonly string[]
): readonly string[] => {
  if (detachment !== undefined) {
    return typeof detachment === 'string' ? [detachment] : detachment;
  }
  return getArmyDetachments(army);
};

const selectedDetachmentMeta = (
  offered: readonly DetachmentMeta[],
  keys: readonly string[]
): readonly DetachmentMeta[] => {
  if (keys.length === 0 || offered.length === 0) return [];
  const selected: DetachmentMeta[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    const meta = findDetachmentMeta(key, offered);
    if (meta === undefined || seen.has(meta.id)) continue;
    seen.add(meta.id);
    selected.push(meta);
  }
  return selected;
};

const bonusRules = (
  bonuses: DetachmentBonus[] | undefined,
  keys: readonly string[],
  unitId: string,
  unitName: string,
  source: RuleSource,
  weaponName?: string,
  badges?: readonly string[]
): BattleModeRule[] =>
  (bonuses ?? [])
    .filter((bonus) => bonus.validationKeys.some((key) => keys.includes(key)))
    .map((bonus) => {
      const { name, description } = abilityParts(bonus);
      return {
        unitId,
        unitName,
        ruleName: name,
        ...(description === undefined ? {} : { description }),
        source,
        ...(weaponName === undefined ? {} : { weaponName }),
        ...(badges === undefined || badges.length === 0 ? {} : { badges }),
        phases: resolvePhases(bonus.phase, description),
      };
    });

const detachmentRuleEntries = (metas: readonly DetachmentMeta[]): BattleModeRule[] =>
  metas.flatMap((meta) =>
    (meta.rules ?? []).map((rule) => {
      const description = trimOrUndefined(rule.description);
      return {
        unitName: meta.name,
        ruleName: rule.name,
        ...(description === undefined ? {} : { description }),
        source: 'Detachment Rule' as const,
        detachmentName: meta.name,
        phases: resolvePhases(rule.phase, description),
      };
    })
  );

const getEleventhAttachmentBadges = (
  unit: Unit,
  bodyguardNamesById: ReadonlyMap<string, string>
): string[] => {
  const badges: string[] = [];
  const role = getAttachmentRole(unit);
  if (role === 'leader') badges.push('Leader');
  if (role === 'support') badges.push('Support');
  if (unit.attachedToUnitId !== undefined) {
    const bodyguardName = bodyguardNamesById.get(unit.attachedToUnitId);
    if (bodyguardName !== undefined) {
      badges.push(`Attached to ${bodyguardName}`);
    }
  }
  return badges;
};

const getEnhancementMeta = (
  detachmentName: string,
  enhancementId: string,
  selected: readonly DetachmentMeta[],
  offered: readonly DetachmentMeta[]
): DetachmentEnhancementMeta | undefined => {
  const meta =
    findDetachmentMeta(detachmentName, selected) ?? findDetachmentMeta(detachmentName, offered);
  return meta?.enhancements.find((entry) => entry.id === enhancementId);
};

const enhancementRuleEntry = (
  unit: Unit,
  selectedMetas: readonly DetachmentMeta[],
  offeredMetas: readonly DetachmentMeta[],
  attachmentBadges: readonly string[]
): BattleModeRule | null => {
  const enh = unit.enhancement;
  if (enh === undefined) return null;
  const meta = getEnhancementMeta(enh.detachment, enh.id, selectedMetas, offeredMetas);
  const description = trimOrUndefined(meta?.description);
  const badges: string[] = [...attachmentBadges];
  if (enh.upgrade === true || meta?.upgrade === true) badges.push('Upgrade');
  const enhPts = getEnhancementPoints(unit);
  if (enhPts > 0) badges.push(`+${enhPts} pts`);
  return {
    unitId: unit.id,
    unitName: unit.name,
    ruleName: enh.name,
    ...(description === undefined ? {} : { description }),
    source: 'Enhancement',
    detachmentName: enh.detachment,
    ...(badges.length === 0 ? {} : { badges }),
    phases: resolvePhases(undefined, description),
  };
};

const unitRules = (
  stored: Unit,
  keys: readonly string[],
  army: Army,
  selectedMetas: readonly DetachmentMeta[],
  offeredMetas: readonly DetachmentMeta[],
  bodyguardNamesById: ReadonlyMap<string, string>,
  dataPack?: DataPack | null
): BattleModeRule[] => {
  // A stand-in for a datasheet that wasn't found has no rules to show.
  if (stored.missingDatasheet) return [];
  // A [Crucible] character's abilities and weapons are the ones its picks give it.
  const unit = applyDataPackToUnit(resolveUnit(stored), dataPack);
  const isEleventh = army.edition === '11th';
  const attachmentBadges = isEleventh ? getEleventhAttachmentBadges(unit, bodyguardNamesById) : [];
  const unitBadges = [...attachmentBadges];
  if (isEleventh && unit.enhancement !== undefined) {
    const enhPts = getEnhancementPoints(unit);
    unitBadges.push(
      enhPts > 0
        ? `Enhancement: ${unit.enhancement.name} (+${enhPts} pts)`
        : `Enhancement: ${unit.enhancement.name}`
    );
  }
  const badgeField = isEleventh && unitBadges.length > 0 ? { badges: unitBadges } : {};
  // Battle Mode draws no statline: a 10th unit's save is listed here, in place of its datasheet
  // line, and so is a save only some of its models' items give.
  const items = drawItemEffects(unit, { heldOnly: true });
  const saves: BattleModeRule[] = (
    army.edition === '10th'
      ? [...invulnerableSaveRuleNames(items.unit), ...itemSaveRuleNames(items)]
      : []
  ).map((ruleName) => ({
    unitId: unit.id,
    unitName: unit.name,
    ruleName,
    source: 'Ability',
    phases: [],
  }));
  const abilities: BattleModeRule[] = shownAbilities(unit, army).map((ability) => {
    const { name, description } = abilityParts(ability);
    const group = abilityGroup(ability);
    return {
      unitId: unit.id,
      unitName: unit.name,
      ruleName: name,
      ...(description === undefined ? {} : { description }),
      ...(group === undefined ? {} : { group }),
      source: 'Ability',
      ...badgeField,
      phases: resolvePhases(typeof ability === 'string' ? undefined : ability.phase, description),
    };
  });
  const enhancement = isEleventh
    ? enhancementRuleEntry(unit, selectedMetas, offeredMetas, attachmentBadges)
    : null;
  return [
    ...saves,
    ...abilities,
    ...bonusRules(
      unit.detachmentBonuses,
      keys,
      unit.id,
      unit.name,
      'Unit Detachment Bonus',
      undefined,
      isEleventh ? unitBadges : undefined
    ),
    ...(unit.weapons ?? []).flatMap((weapon) =>
      bonusRules(
        weapon.detachmentBonuses,
        keys,
        unit.id,
        unit.name,
        'Weapon Detachment Bonus',
        weapon.name,
        isEleventh ? unitBadges : undefined
      )
    ),
    ...(enhancement === null ? [] : [enhancement]),
  ];
};

const normalizeStratagemTurn = (turn: DetachmentStratagemMeta['turn']): StratagemTurn => {
  if (turn === 'opponent') return 'enemy';
  if (turn === 'yours') return 'yours';
  return 'either';
};

const resolveStratagemPhases = (strat: DetachmentStratagemMeta): GamePhase[] | 'Any' => {
  if (strat.phase !== undefined && strat.phase.length > 0) {
    if ((strat.phase as readonly string[]).includes('Any')) return 'Any';
    const filtered = strat.phase.filter(isGamePhase);
    return filtered.length > 0 ? filtered : 'Any';
  }
  const combined = [trimOrUndefined(strat.when), trimOrUndefined(strat.effect)]
    .filter((part): part is string => part !== undefined)
    .join('\n');
  if (combined === '') return 'Any';
  const parsed = readPhases(combined).phases;
  return parsed.length > 0 ? parsed : 'Any';
};

const toStratagemEntry = (meta: DetachmentMeta, strat: DetachmentStratagemMeta): StratagemEntry => {
  const when = trimOrUndefined(strat.when);
  const effect = trimOrUndefined(strat.effect);
  const bullets: string[] = [];
  const target = trimOrUndefined(strat.target);
  const secondaryEffect = trimOrUndefined(strat.secondaryEffect);
  const restrictions = trimOrUndefined(strat.restrictions);
  if (target !== undefined) bullets.push(`Target: ${target}`);
  if (secondaryEffect !== undefined) bullets.push(`Secondary effect: ${secondaryEffect}`);
  if (restrictions !== undefined) bullets.push(`Restrictions: ${restrictions}`);
  return {
    id: `detachment:${meta.id}:${strat.id}`,
    heading: strat.name,
    cpCost: strat.cp,
    turn: normalizeStratagemTurn(strat.turn),
    phases: resolveStratagemPhases(strat),
    timing: when ?? '',
    body: effect ?? '',
    ...(bullets.length > 0 ? { bullets } : {}),
  };
};

const stratagemsFromMeta = (
  metas: readonly DetachmentMeta[],
  phase: GamePhase | 'All'
): StratagemEntry[] => {
  const all = metas.flatMap((meta) =>
    (meta.stratagems ?? []).map((strat) => toStratagemEntry(meta, strat))
  );
  if (phase === 'All') return all;
  return all.filter(({ phases }) => phases === 'Any' || phases.includes(phase));
};

/** Stratagems from the army's selected detachments usable in `phase`. */
export const detachmentStratagems = (
  army: Army,
  phase: GamePhase | 'All',
  detachment?: string | readonly string[],
  dataPack?: DataPack | null
): StratagemEntry[] => {
  const keys = resolveDetachmentKeys(army, detachment);
  const rawOffered = getDetachmentMetaList(army.faction, army.subFaction, army.edition);
  const offered = dataPack
    ? rawOffered.map((meta) => applyDataPackToDetachmentMeta(meta, dataPack))
    : rawOffered;
  return stratagemsFromMeta(selectedDetachmentMeta(offered, keys), phase);
};

const coreStratagems = (army: Army, phase: GamePhase | 'All'): StratagemEntry[] => {
  if (army.edition !== '11th') return [];
  const all = getReferenceGuide('11th').sections.flatMap((section) =>
    section.kind === 'stratagems' ? section.entries : []
  );
  if (phase === 'All') return all;
  return all.filter(({ phases }) => phases === 'Any' || phases.includes(phase));
};

export const getBattleModeRules = (
  army: Army,
  phase: GamePhase | 'All',
  detachment?: string | readonly string[],
  dataPack?: DataPack | null
): BattleModeRules => {
  const keys = resolveDetachmentKeys(army, detachment);
  const rawOfferedMetas = getDetachmentMetaList(army.faction, army.subFaction, army.edition);
  const offeredMetas = dataPack
    ? rawOfferedMetas.map((meta) => applyDataPackToDetachmentMeta(meta, dataPack))
    : rawOfferedMetas;
  const selectedMetas = selectedDetachmentMeta(offeredMetas, keys);
  const units = getArmyUnits(army);
  const bodyguardNamesById = new Map<string, string>();
  if (army.edition === '11th') {
    for (const unit of units) {
      if (unit.missingDatasheet !== true) bodyguardNamesById.set(unit.id, unit.name);
    }
  }
  const rules = [
    ...detachmentRuleEntries(selectedMetas),
    ...units.flatMap((unit) =>
      unitRules(unit, keys, army, selectedMetas, offeredMetas, bodyguardNamesById, dataPack)
    ),
  ];
  const stratagems = coreStratagems(army, phase);
  const detStratagems = stratagemsFromMeta(selectedMetas, phase);
  if (phase === 'All') {
    return { forPhase: rules, noPhase: [], stratagems, detachmentStratagems: detStratagems };
  }
  return {
    forPhase: rules.filter((rule) => rule.phases.includes(phase)),
    noPhase: rules.filter((rule) => rule.phases.length === 0),
    stratagems,
    detachmentStratagems: detStratagems,
  };
};
