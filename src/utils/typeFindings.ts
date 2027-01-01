/**
 * What is wrong with a unit's models and wargear, as structured findings (task 8.03). This is
 * the data behind two things: the type-level warnings (`typeWarnings.ts`) and the judge that
 * refuses a type click which would make things worse (`introducesViolation`; design 8.00
 * section 3.5, "no new violation"). A finding is a model count over its effective maximum or
 * below its minimum; a required choice unpicked; a group, option or unit-wide option cap over
 * its effective limit (only ModelGroups with models are read for wargear); a shared limit
 * (`sharedOver` / `sharedUnder`, `sharedLimits.ts`); unit-level gear (`unitGear.ts`); and two
 * that only a stored army can hold: more models in the unit than its largest priced size
 * (`getUnitModelCeiling`), and a required model missing from a type of several loadouts
 * (`isRequiredSplitModel`). The limit arithmetic is `wargearSelection.ts`'s, so what a click
 * allows and what is found cannot differ.
 */

import type { ModelGroup, Unit, WargearOption } from '@/types/army';
import { getBaseMember, getModelTypes, isRequiredSplitModel } from './modelTypes';
import type { ModelType } from './modelTypes';
import { getUsableTiers } from './pointTiers';
import { findSharedBreaches } from './sharedLimits';
import type { SharedBreach } from './sharedLimits';
import { getUnitModelCeiling, hasSizeRaisedMin } from './unitUtils';
import { effectiveModelBounds, ownEntry } from './wargearLimits';
import type { LimitContext } from './wargearLimits';
import { collectUnitGearFindings } from './unitGear';
import type { UnitGearFinding } from './unitGear';
import {
  countAt,
  effectiveWargear,
  groupCap,
  groupRequired,
  groupTotal as groupPicks,
  modelsOf,
  optionCap,
  optionsOf as optionsOfGroup,
  optionUnitMax as optionUnitCap,
  totalModels as totalModelsOf,
  unitTotal as unitCopies,
} from './wargearSelection';
import type { WargearCounts } from './wargearSelection';

export {
  countAt,
  groupCap,
  groupPicks,
  groupRequired,
  modelsOf,
  optionCap,
  optionsOfGroup,
  totalModelsOf,
};

export type Finding =
  | { kind: 'totalOver'; count: number; limit: number }
  | { kind: 'modelsOver'; groupId: string; count: number; limit: number }
  | { kind: 'modelsUnder'; groupId: string; count: number; limit: number }
  | { kind: 'typeUnder'; typeId: string; count: number; limit: number }
  | { kind: 'choose'; groupId: string; choiceGroupId: string; missing: number }
  | { kind: 'groupOver'; groupId: string; choiceGroupId: string; total: number; limit: number }
  | { kind: 'optionOver'; groupId: string; optionId: string; count: number; limit: number }
  | { kind: 'unitOptionOver'; optionId: string; count: number; limit: number }
  | SharedBreach
  | UnitGearFinding;

const groupList = (unit: Pick<Unit, 'modelGroups'>): ModelGroup[] =>
  unit.modelGroups === undefined ? [] : Object.values(unit.modelGroups);

export const optionLabel = (option: WargearOption): string => option.name ?? option.description;

/**
 * Every finding in the state `composition` + `picks` (a normalised composition). Pass `effective`
 * (`effectiveWargear` of the same state) when the caller has it already.
 */
export const collectFindings = (
  unit: Unit,
  composition: Record<string, number>,
  picks: WargearCounts | undefined,
  effective: WargearCounts = effectiveWargear(unit, composition, picks),
  unitPicks: Record<string, number> | undefined = unit.unitWargear
): Finding[] => {
  const ctx: LimitContext = { composition, wargear: effective };
  const findings: Finding[] = [];
  const total = totalModelsOf(unit, composition);
  const ceiling = getUnitModelCeiling(unit);
  if (ceiling !== undefined && total > ceiling) {
    findings.push({ kind: 'totalOver', count: total, limit: ceiling });
  }
  groupList(unit).forEach((group) => {
    const count = ownEntry(composition, group.id) ?? 0;
    const bounds = effectiveModelBounds(unit, group.id, ctx);
    if (bounds === undefined) return;
    if (count > bounds.max) {
      findings.push({ kind: 'modelsOver', groupId: group.id, count, limit: bounds.max });
    } else if (count < bounds.min) {
      findings.push({ kind: 'modelsUnder', groupId: group.id, count, limit: bounds.min });
    }
  });
  getModelTypes(unit).forEach((type) => {
    if (!isRequiredSplitModel(unit, type)) return;
    if (type.members.every((m) => modelsOf(composition, m.id) === 0)) {
      findings.push({ kind: 'typeUnder', typeId: type.id, count: 0, limit: 1 });
    }
  });
  const unitWide = new Set<string>();
  groupList(unit).forEach((modelGroup) => {
    if (modelsOf(composition, modelGroup.id) <= 0) return;
    (modelGroup.wargearGroups ?? []).forEach((group) => {
      const total = groupPicks(effective, modelGroup.id, optionsOfGroup(modelGroup, group));
      const required = groupRequired(unit, modelGroup.id, group, ctx);
      const limit = groupCap(unit, modelGroup.id, group, ctx);
      if (total < required) {
        findings.push({
          kind: 'choose',
          groupId: modelGroup.id,
          choiceGroupId: group.id,
          missing: required - total,
        });
      }
      if (limit !== null && total > limit) {
        findings.push({
          kind: 'groupOver',
          groupId: modelGroup.id,
          choiceGroupId: group.id,
          total,
          limit,
        });
      }
    });
    modelGroup.availableOptions.forEach((option) => {
      const count = countAt(effective, modelGroup.id, option.id);
      if (count === 0) return;
      const cap = optionCap(unit, modelGroup.id, option, ctx);
      if (cap !== null && count > cap) {
        findings.push({
          kind: 'optionOver',
          groupId: modelGroup.id,
          optionId: option.id,
          count,
          limit: cap,
        });
      }
      const unitCap = optionUnitCap(unit, modelGroup.id, option, ctx);
      if (unitCap !== null && !unitWide.has(option.id)) {
        const all = unitCopies(unit, effective, option.id);
        if (all > unitCap) {
          findings.push({
            kind: 'unitOptionOver',
            optionId: option.id,
            count: all,
            limit: unitCap,
          });
          unitWide.add(option.id);
        }
      }
    });
  });
  findings.push(...findSharedBreaches(unit, ctx));
  findings.push(...collectUnitGearFindings(unit, composition, effective, unitPicks));
  return findings;
};

const keyOf = (f: Finding): string => {
  switch (f.kind) {
    case 'totalOver':
      return f.kind;
    case 'modelsOver':
    case 'modelsUnder':
      return `${f.kind}|${f.groupId}`;
    case 'typeUnder':
      return `${f.kind}|${f.typeId}`;
    case 'choose':
    case 'groupOver':
      return `${f.kind}|${f.groupId}|${f.choiceGroupId}`;
    case 'optionOver':
      return `${f.kind}|${f.groupId}|${f.optionId}`;
    case 'unitOptionOver':
      return `${f.kind}|${f.optionId}`;
    case 'unitGearChoose':
    case 'unitGearGroupOver':
      return `${f.kind}|${f.choiceGroupId}`;
    case 'unitGearOptionOver':
      return `${f.kind}|${f.optionId}`;
    case 'sharedOver':
    case 'sharedUnder':
      return `${f.kind}|${f.limitId}`;
  }
};

/** How far past its limit the finding is (a missing choice: how many are missing). */
const excessOf = (f: Finding): number => {
  switch (f.kind) {
    case 'totalOver':
    case 'modelsOver':
    case 'optionOver':
    case 'unitOptionOver':
    case 'unitGearOptionOver':
    case 'sharedOver':
      return f.count - f.limit;
    case 'modelsUnder':
    case 'typeUnder':
    case 'sharedUnder':
      return f.limit - f.count;
    case 'groupOver':
    case 'unitGearGroupOver':
      return f.total - f.limit;
    case 'choose':
    case 'unitGearChoose':
      return f.missing;
  }
};

const excessByKey = (findings: Finding[], withChoose: boolean): Map<string, number> => {
  const map = new Map<string, number>();
  findings.forEach((f) => {
    const isChoose = f.kind === 'choose' || f.kind === 'unitGearChoose';
    if (isChoose && !withChoose) return;
    if (!isChoose && withChoose) return;
    map.set(keyOf(f), excessOf(f));
  });
  return map;
};

const anyWorse = (before: Map<string, number>, after: Map<string, number>): boolean => {
  let worse = false;
  after.forEach((excess, key) => {
    if (excess > (before.get(key) ?? 0)) worse = true;
  });
  return worse;
};

/**
 * Whether `after` has a limit violation (a model count, group, option or unit-wide cap) that is
 * new or further past its limit than in `before`. A violation that stays or shrinks is allowed,
 * so a click may still move a count down toward a limit it is outside of. Unpicked required
 * choices are not limit violations: see `introducesUnpicked`.
 */
export const introducesViolation = (before: Finding[], after: Finding[]): boolean =>
  anyWorse(excessByKey(before, false), excessByKey(after, false));

/**
 * How far `after` is past its limits beyond where `before` already was, summed over the findings
 * `counts` accepts. Something missing and an unpicked choice are not counted: 0 means the click
 * made no new or larger excess.
 */
export const excessAdded = (
  before: Finding[],
  after: Finding[],
  counts: (f: Finding) => boolean = () => true
): number => {
  const was = excessByKey(before, false);
  return after.reduce((sum, f) => {
    if (isMissing(f) || f.kind === 'choose' || f.kind === 'unitGearChoose' || !counts(f)) {
      return sum;
    }
    return sum + Math.max(0, excessOf(f) - (was.get(keyOf(f)) ?? 0));
  }, 0);
};

/** The first shared limit `after` breaks that `before` did not break as far, if any. */
export const grownSharedBreach = (
  before: Finding[],
  after: Finding[]
): SharedBreach | undefined => {
  const was = excessByKey(before, false);
  return after.find(
    (f): f is SharedBreach =>
      (f.kind === 'sharedOver' || f.kind === 'sharedUnder') &&
      excessOf(f) > (was.get(keyOf(f)) ?? 0)
  );
};

/** Whether the finding is something missing: fewer than a minimum. */
export const isMissing = (f: Finding): boolean =>
  f.kind === 'modelsUnder' || f.kind === 'typeUnder' || f.kind === 'sharedUnder';

/**
 * Whether `f` is a type's base member short of nothing but a minimum a larger size raised
 * (`hasSizeRaisedMin`): it still has its `minQuantity`. A "-" is not held back by it (task 21.93):
 * the data's plain trooper "at least 12 above 10 models" would otherwise take every special weapon
 * off a squad on the way down.
 */
export const isRaisedBaseShortfall = (unit: Unit, f: Finding): boolean => {
  if (f.kind !== 'modelsUnder') return false;
  const group = ownEntry(unit.modelGroups, f.groupId);
  if (group === undefined || !hasSizeRaisedMin(group) || f.count < group.minQuantity) return false;
  const type = getModelTypes(unit).find((t) => t.members.some((m) => m.id === group.id));
  return type !== undefined && getBaseMember(unit, type).id === group.id;
};

/** Whether `total` lies between two priced sizes and is none of them. */
const isBetweenSizes = (unit: Unit, total: number): boolean => {
  const sizes = getUsableTiers(unit).map((tier) =>
    Object.values(tier.composition).reduce((sum, n) => sum + n, 0)
  );
  return !sizes.includes(total) && sizes.some((n) => n < total) && sizes.some((n) => n > total);
};

/**
 * A minimum the datasheet does not print (task 21.93): a base member short only of a size-raised
 * minimum (`isRaisedBaseShortfall`), in a type where other loadouts share its models, at a size
 * between two printed ones. At a printed size, and for a member alone in its type, the warning
 * and refusal stand.
 */
export const isDerivedShortfall = (
  unit: Unit,
  composition: Record<string, number>,
  f: Finding,
  type: ModelType | undefined
): boolean =>
  type !== undefined &&
  type.members.length > 1 &&
  isRaisedBaseShortfall(unit, f) &&
  isBetweenSizes(unit, totalModelsOf(unit, composition));

/** Whether `after` has a required choice unpicked that is new or larger than in `before`. */
export const introducesUnpicked = (before: Finding[], after: Finding[]): boolean =>
  anyWorse(excessByKey(before, true), excessByKey(after, true));
