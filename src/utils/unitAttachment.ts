import type { Army, AttachTarget, Unit } from '../types/army';
import { CATEGORIES, getArmyUnits } from './armyDefinitions';

/**
 * Pure muster-time `Leader` / `Support` attachment rules (11th edition, Core Rules 19, 24.22,
 * 24.34, 25.04). Leaf module: imports only `types/army.ts` and `armyDefinitions.ts` so
 * `enhancements.ts`, `armyActions.ts` and `armyCompositionWarnings11e.ts` can import it with no
 * cycles.
 */

export type AttachmentRole = 'leader' | 'support' | null;

export interface AttachedUnits {
  leader: Unit | null;
  support: Unit | null;
  all: Unit[];
}

export interface CanAttachUnitResult {
  allowed: boolean;
  reason: string | null;
}

export interface AttachUnitResult {
  army: Army;
  error: string | null;
}

const normalize = (value: string): string => value.trim().toLowerCase();

const hasKeyword = (unit: Unit, target: string): boolean => {
  if (!Array.isArray(unit.keywords)) return false;
  const upper = target.toUpperCase();
  return unit.keywords.some((kw) => typeof kw === 'string' && kw.trim().toUpperCase() === upper);
};

/** True when `unit` is a Leader (flag, `leaderTargets`, `enhancement.grantsLeader`, or keyword). */
export const isLeaderUnit = (unit: Unit): boolean =>
  unit.isLeader === true ||
  (Array.isArray(unit.leaderTargets) && unit.leaderTargets.length > 0) ||
  (Array.isArray(unit.enhancement?.grantsLeader) && unit.enhancement.grantsLeader.length > 0) ||
  hasKeyword(unit, 'LEADER');

/** True when `unit` is a Support unit (flag, `supportTargets`, or `SUPPORT` keyword). */
export const isSupportUnit = (unit: Unit): boolean =>
  unit.isSupport === true ||
  (Array.isArray(unit.supportTargets) && unit.supportTargets.length > 0) ||
  hasKeyword(unit, 'SUPPORT');

/** Determines whether `unit` attaches as a `'leader'`, `'support'`, or neither (`null`). */
export const getAttachmentRole = (unit: Unit): AttachmentRole => {
  if (unit.isLeader === true) return 'leader';
  if (unit.isSupport === true) return 'support';
  if (isLeaderUnit(unit)) return 'leader';
  if (isSupportUnit(unit)) return 'support';
  return null;
};

/**
 * Deduplicated effective Leader targets for `unit`: combines datasheet `leaderTargets` with any
 * targets granted by `unit.enhancement.grantsLeader`.
 */
export const getEffectiveLeaderTargets = (unit: Unit): readonly string[] => {
  const seen = new Set<string>();
  const results: string[] = [];
  const push = (raw: string | null | undefined): void => {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (trimmed === '') return;
    const key = normalize(trimmed);
    if (seen.has(key)) return;
    seen.add(key);
    results.push(trimmed);
  };
  if (Array.isArray(unit.leaderTargets)) {
    for (const target of unit.leaderTargets) {
      push(target.targetId ?? target.name);
    }
  }
  if (Array.isArray(unit.enhancement?.grantsLeader)) {
    for (const granted of unit.enhancement.grantsLeader) {
      push(granted);
    }
  }
  return results;
};

const matchesStringTarget = (raw: string, candidate: Unit): boolean => {
  const key = normalize(raw);
  if (key === '') return false;
  if (typeof candidate.datasheetId === 'string' && normalize(candidate.datasheetId) === key) {
    return true;
  }
  if (typeof candidate.id === 'string' && normalize(candidate.id) === key) {
    return true;
  }
  return typeof candidate.name === 'string' && normalize(candidate.name) === key;
};

const matchesAttachTarget = (target: AttachTarget, candidate: Unit): boolean => {
  if (typeof target.targetId === 'string' && target.targetId.trim() !== '') {
    const idKey = normalize(target.targetId);
    if (
      (typeof candidate.datasheetId === 'string' && normalize(candidate.datasheetId) === idKey) ||
      (typeof candidate.id === 'string' && normalize(candidate.id) === idKey)
    ) {
      return true;
    }
  }
  return typeof target.name === 'string' && matchesStringTarget(target.name, candidate);
};

/**
 * True when `attacher` may join `candidate` as its Bodyguard. Matches `targetId` against
 * `datasheetId`/`id` and normalized names, plus `enhancement.grantsLeader` for Leaders.
 */
export const isEligibleBodyguard = (attacher: Unit, candidate: Unit): boolean => {
  if (attacher.missingDatasheet === true || candidate.missingDatasheet === true) return false;
  if (attacher.id === candidate.id) return false;
  const role = getAttachmentRole(attacher);
  if (role === null) return false;
  if (isLeaderUnit(candidate) || isSupportUnit(candidate)) return false;

  if (role === 'leader') {
    const fromSheet =
      Array.isArray(attacher.leaderTargets) &&
      attacher.leaderTargets.some((target) => matchesAttachTarget(target, candidate));
    if (fromSheet) return true;
    return (
      Array.isArray(attacher.enhancement?.grantsLeader) &&
      attacher.enhancement.grantsLeader.some((raw) => matchesStringTarget(raw, candidate))
    );
  }

  return (
    Array.isArray(attacher.supportTargets) &&
    attacher.supportTargets.some((target) => matchesAttachTarget(target, candidate))
  );
};

/** Returns non-stub units currently attached to `bodyguardId`. */
export const getAttachedUnits = (army: Army, bodyguardId: string): AttachedUnits => {
  const all: Unit[] = [];
  let leader: Unit | null = null;
  let support: Unit | null = null;
  for (const unit of getArmyUnits(army)) {
    if (!unit || unit.missingDatasheet === true || unit.id === bodyguardId) continue;
    if (unit.attachedToUnitId !== bodyguardId) continue;
    all.push(unit);
    const role = getAttachmentRole(unit);
    if (role === 'leader' && leader === null) leader = unit;
    if (role === 'support' && support === null) support = unit;
  }
  return { leader, support, all };
};

const findUnitById = (army: Army, unitId: string): Unit | undefined =>
  getArmyUnits(army).find((unit) => unit && unit.id === unitId);

/**
 * Returns every non-stub unit carrying an enhancement in the same attached unit group as `unitId`
 * (the Bodyguard plus all attached Leaders and Supports).
 */
export const getAttachedGroupEnhancements = (army: Army, unitId: string): Unit[] => {
  const unit = findUnitById(army, unitId);
  if (unit === undefined || unit.missingDatasheet === true) return [];
  const parent =
    unit.attachedToUnitId !== undefined ? findUnitById(army, unit.attachedToUnitId) : undefined;
  const rootId = parent !== undefined && parent.missingDatasheet !== true ? parent.id : unit.id;
  const rootUnit = rootId === unit.id ? unit : parent;
  const members: Unit[] = [];
  if (rootUnit !== undefined && rootUnit.missingDatasheet !== true) members.push(rootUnit);
  for (const attached of getAttachedUnits(army, rootId).all) {
    if (!members.some((m) => m.id === attached.id)) members.push(attached);
  }
  return members.filter((member) => member.enhancement !== undefined);
};

/**
 * Checks whether `unitId` may attach to `bodyguardId` in `army` (owner decision 2026-12-24:
 * limits refuse). Enforces self-attach, missing stubs, Leader/Support role, Bodyguard eligibility,
 * max 1 Leader and 1 Support per Bodyguard, and max 1 enhancement across the attached unit group.
 */
export const canAttachUnit = (
  army: Army,
  unitId: string,
  bodyguardId: string
): CanAttachUnitResult => {
  const attacher = findUnitById(army, unitId);
  const bodyguard = findUnitById(army, bodyguardId);
  if (attacher === undefined || bodyguard === undefined) {
    return { allowed: false, reason: 'Unit not found.' };
  }
  if (attacher.missingDatasheet === true || bodyguard.missingDatasheet === true) {
    return { allowed: false, reason: 'Datasheet is unavailable.' };
  }
  if (unitId === bodyguardId) {
    return { allowed: false, reason: 'A unit cannot attach to itself.' };
  }
  const role = getAttachmentRole(attacher);
  if (role === null) {
    return { allowed: false, reason: `${attacher.name} is not a Leader or Support unit.` };
  }
  if (!isEligibleBodyguard(attacher, bodyguard)) {
    return { allowed: false, reason: `${attacher.name} cannot attach to ${bodyguard.name}.` };
  }
  const attached = getAttachedUnits(army, bodyguardId);
  if (role === 'leader' && attached.leader !== null && attached.leader.id !== unitId) {
    return {
      allowed: false,
      reason: `${bodyguard.name} already has a Leader attached (${attached.leader.name}).`,
    };
  }
  if (role === 'support' && attached.support !== null && attached.support.id !== unitId) {
    return {
      allowed: false,
      reason: `${bodyguard.name} already has a Support unit attached (${attached.support.name}).`,
    };
  }
  if (attacher.enhancement !== undefined) {
    const othersWithEnh = getAttachedGroupEnhancements(army, bodyguardId).filter(
      (member) => member.id !== unitId
    );
    if (othersWithEnh.length > 0) {
      const other = othersWithEnh[0];
      return {
        allowed: false,
        reason: `Attached units can have at most 1 enhancement (${other.name} already has ${other.enhancement?.name}).`,
      };
    }
  }
  return { allowed: true, reason: null };
};

const replaceUnit = (army: Army, unitId: string, replacement: Unit): Army => {
  for (const category of CATEGORIES) {
    const list = army[category];
    const index = list.findIndex((entry) => entry.id === unitId);
    if (index !== -1) {
      const nextList = list.slice();
      nextList[index] = replacement;
      return { ...army, [category]: nextList };
    }
  }
  return army;
};

/**
 * Attaches `unitId` to `bodyguardId`, or detaches it when `bodyguardId` is `null`.
 * Returns the original `army` reference when refused or unchanged.
 */
export const attachUnit = (
  army: Army,
  unitId: string,
  bodyguardId: string | null
): AttachUnitResult => {
  const attacher = findUnitById(army, unitId);
  if (attacher === undefined) {
    return { army, error: 'Unit not found.' };
  }
  if (bodyguardId === null) {
    if (attacher.attachedToUnitId === undefined) return { army, error: null };
    const detached: Unit = { ...attacher };
    delete detached.attachedToUnitId;
    return { army: replaceUnit(army, unitId, detached), error: null };
  }
  const check = canAttachUnit(army, unitId, bodyguardId);
  if (!check.allowed) {
    return { army, error: check.reason };
  }
  if (attacher.attachedToUnitId === bodyguardId) {
    return { army, error: null };
  }
  return {
    army: replaceUnit(army, unitId, { ...attacher, attachedToUnitId: bodyguardId }),
    error: null,
  };
};

/**
 * Clears `attachedToUnitId` on any unit referencing `deletedUnitId`. Preserves original object
 * references when no unit references `deletedUnitId`.
 */
export const detachOrphansOnDelete = (army: Army, deletedUnitId: string): Army => {
  let nextArmy: Army | null = null;
  for (const category of CATEGORIES) {
    const list = army[category];
    if (!Array.isArray(list)) continue;
    let nextList: Unit[] | null = null;
    for (let i = 0; i < list.length; i += 1) {
      const unit = list[i];
      if (unit.attachedToUnitId !== deletedUnitId) continue;
      const detached: Unit = { ...unit };
      delete detached.attachedToUnitId;
      if (nextList === null) nextList = list.slice();
      nextList[i] = detached;
    }
    if (nextList !== null) {
      if (nextArmy === null) nextArmy = { ...army };
      nextArmy[category] = nextList;
    }
  }
  return nextArmy ?? army;
};
