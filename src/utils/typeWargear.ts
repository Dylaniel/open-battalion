/**
 * The unit screen by model type (task 8.03; design `designs/8.00-wargear-by-model-type.md`).
 * The stored state does not change shape: a unit keeps `composition` (models per ModelGroup id)
 * and `wargear` (picks per ModelGroup id and option id, beyond the defaults). This module is
 * a view over that state and a way to edit it:
 *
 * - **Aggregate on read.** A type's items (`typeItems.ts`) count what its members carry.
 * - **Edit by moves.** An item's "+" / "-" never changes the type's model count: it moves one
 *   model between the type's loadout groups (`moveModel`) and sets or clears a pick, so the price
 *   changes only through paid items. The header "+" / "-" changes the count, on a plain member
 *   (`getMemberPriority`). The header "-" takes the model holding the most common weapon,
 *   standard or chosen (owner decision, task 21.93; `countDown`, `typeRemoval.ts`): where that
 *   would break a limit, the next model instead, and only where no single model will do, picks
 *   come off too. So it is refused only at the fewest models, or where no smaller legal squad
 *   exists. A base member's size-raised minimum does not count against it
 *   (`isRaisedBaseShortfall`). A dead end under shared limits can give a "+" another pick
 *   (`countByAnyModel`). Where no one model answers a header click and the datasheet has a second
 *   make-up (`Unit.modelSwap`), the click swaps to it or back (`swapState`), and its hint names
 *   what else moves (`swapEffects`).
 * - **The engine is the judge.** Every click is built as a candidate per-group state and asked
 *   of `changeWargear`, `moveModel` and `applyModelGroupDelta`, which stay the only judges of
 *   limits. On top, a multi-model item or header click is refused when its after-state has any
 *   model count, choice group, option, unit-wide cap or shared limit outside it that was not
 *   already so (`typeFindings.ts`; the header "+" may leave something missing, task 21.11; but a move is not refused over a model of another type that
 *   has to match the moved ones, `followsMove`), and an item click never leaves a required choice newly
 *   unpicked. An item click is **clean first**: it tries every way (providers, the base and then
 *   every other member as the donor, the augmenting step; for a "-" every member holding the
 *   item) that changes no other option or label item; only when the data allows nothing else
 *   does it bundle (a "+" may bring another item along but never takes away one the type can
 *   choose; a "-" may take the model's other equipment with it). The view lists those side effects
 *   (`addEffects`, `removeEffects`, `increaseEffects`, `decreaseEffects`) so the screen can show
 *   them; the losses of a header "-" are `removalNames`, from any type. Two defaults of one
 *   group that are traded for each other (`isTradedDefault`) name each other on their own buttons,
 *   so a "+" there does take one away. A "-" on another item that would undo such a trade, which
 *   no effect names, is refused (`takesUnlisted`).
 * - **Stale picks are pruned.** Picks stored on a member that has no models are invisible in
 *   the type view. Before any click on a type, the picks on its 0-model members are dropped
 *   (never on other types), so a model moved into an empty "w/ Special Weapon" group takes the
 *   weapon just chosen and does not revive an old pick. A refused click changes nothing, the
 *   pruning included.
 * - A refused click returns the state it was given (the same object), like `changeWargear`.
 *
 * A one-model type (min = max = 1, or an optional single, with one member) is drawn with
 * checkboxes: its view carries the per-group choice view (`getWargearView`) and its clicks are
 * `changeWargear` (`changeTypeWargear`), with no extra refusal: the picks a choice closes are
 * taken off by it, wherever in the unit they are (not on a [Crucible] character:
 * `dropImpossiblePicks`), and whatever else it leaves wrong is warned, not prevented. Its item
 * rows are the `fixed` items, plus the equipped copies of an item that a group offers too (shown
 * as `fixed`; the group shows the picked copies). Pure, no React.
 */

import type { LimitCount, LimitWhen, ModelGroup, Unit } from '@/types/army';
import { getItemPrice } from './itemPrice';
import {
  findModelType,
  getBaseMember,
  getMemberPriority,
  getModelTypeKind,
  getModelTypeTotals,
  getModelTypes,
  isPlainMember,
  isRequiredSplitModel,
  isSingleModelType,
} from './modelTypes';
import type { ModelType, ModelTypeKind } from './modelTypes';
import { buildItems, countItem, isTradedDefault, itemKeyOf } from './typeItems';
import type { ItemModel, ItemProvider, TypeItemClass } from './typeItems';
import {
  collectFindings,
  countAt,
  groupPicks,
  groupRequired,
  grownSharedBreach,
  introducesUnpicked,
  introducesViolation,
  isDerivedShortfall,
  isMissing,
  isRaisedBaseShortfall,
  modelsOf,
  optionsOfGroup,
  totalModelsOf,
} from './typeFindings';
import type { Finding } from './typeFindings';
import { copiesGone, leavingModels, onceEach, removalNames, trimExcess } from './typeRemoval';
import { readsModelsOnly, evaluateSharedLimits } from './sharedLimits';
import type { SharedBreach } from './sharedLimits';
import { formatCountName } from './typeLabels';
import { applyModelGroupDelta, getUnitMinModels, hasSizeRaisedMin, moveModel } from './unitUtils';
import { effectiveGroupBounds, effectiveOptionLimits, ownEntry } from './wargearLimits';
import type { LimitContext } from './wargearLimits';
import {
  changeWargear,
  effectiveWargear,
  getWargearView,
  normalizeWargearCounts,
  sameWargear,
  shiftStartPicks,
  stripRedundantDefaults,
} from './wargearSelection';
import type {
  WargearAction,
  WargearCounts,
  WargearGroupView,
  WargearSheet,
} from './wargearSelection';

/** The part of a unit these functions read and edit: models per ModelGroup id, and the picks. */
export interface TypeState {
  composition: Record<string, number>;
  wargear: WargearCounts | undefined;
  /** The unit-level picks, only where a click took some off; `{}` when none is left. */
  unitWargear?: Record<string, number>;
}

/** Another item's count change that a click brings with it ("also adds a Flamer"). */
export interface ItemEffect {
  key: string;
  name: string;
  /** The change in the item's count: positive (it also appears) or negative (it also goes). */
  delta: number;
}

export interface TypeItemView {
  /** The item's identity inside its type: its normalised display name. */
  key: string;
  name: string;
  /** Copies the type carries now (design section 3.3). */
  count: number;
  itemClass: TypeItemClass;
  /** Whether the click would change the unit (false for `fixed` and `default` items). */
  canAdd: boolean;
  canRemove: boolean;
  /**
   * What the click does to the type's other `option` and `label` items, each as a count change;
   * empty when the click is clean (or not possible). A click is clean whenever the data has a way
   * to do it alone; otherwise it brings a variant model's other equipment along ("bundled").
   */
  addEffects: ItemEffect[];
  removeEffects: ItemEffect[];
  /**
   * Only on a default that is traded for another of its group (`isTradedDefault`): its buttons work,
   * so it takes an item's reasons. `insteadAdd` names the other weapon while its "+" is enabled.
   */
  traded?: { insteadAdd?: string };
  /**
   * Only on an item whose "+" is refused because every model it could go on holds another picked
   * item, or because another item holds a shared limit slot. `takeOff` names the item whose "-"
   * frees it; absent when one "-" is not enough.
   */
  heldBy?: { takeOff?: string };
  /**
   * Only on a carried `option` item whose "-" is refused until another item is removed (`takeOff`)
   * or another weapon is added (`addFirst`).
   */
  removeBlockedBy?: { takeOff?: string; addFirst?: boolean };
  /** The price of one copy; only on a paid item. */
  points?: number;
}

export interface TypeView {
  id: string;
  name: string;
  kind: ModelTypeKind;
  /** The ModelGroup ids that make up the type, in data order. */
  memberIds: string[];
  /** Models of the type now. */
  models: number;
  /**
   * Whether the header has its "-" / number / "+" counter: every `pool` type, and a `fixed` or
   * `oneModel` type only while it holds more than its number (a saved unit above its size), so it
   * can be brought down, or while a required split model is missing (`isRequiredSplitModel`), so
   * it can be added.
   */
  showsCounter: boolean;
  /** Whether the header "+" / "-" would change the unit. */
  canIncrease: boolean;
  canDecrease: boolean;
  /** What the header click does to the type's `option` and `label` items (empty when clean). */
  increaseEffects: ItemEffect[];
  decreaseEffects: ItemEffect[];
  /** Only on a disabled header button a shared limit stands in the way of: the reason, in words. */
  increaseBlockedBy?: string;
  decreaseBlockedBy?: string;
  /** Every item once. For a one-model type only the `fixed` items (the rest is in `groups`). */
  items: TypeItemView[];
  /** One-model types only: the choice groups of its one ModelGroup, drawn as checkboxes or counters. */
  groups?: WargearGroupView[];
}

const asUnit = (unit: Unit, s: TypeState): Unit => ({
  ...unit,
  composition: s.composition,
  wargear: s.wargear,
  ...(s.unitWargear === undefined ? {} : { unitWargear: s.unitWargear }),
});

/** `s` without the picks stored on the type's members that have no models. */
const pruneStale = (s: TypeState, type: ModelType): TypeState => {
  const stale = type.members
    .filter((m) => modelsOf(s.composition, m.id) === 0 && s.wargear !== undefined)
    .map((m) => m.id)
    .filter((id) => s.wargear !== undefined && Object.prototype.hasOwnProperty.call(s.wargear, id));
  if (stale.length === 0 || s.wargear === undefined) return s;
  const next: WargearCounts = {};
  Object.entries(s.wargear).forEach(([id, counts]) => {
    if (stale.indexOf(id) < 0) next[id] = counts;
  });
  return { ...s, wargear: Object.keys(next).length > 0 ? next : undefined };
};

const typeSheet = (unit: Unit, type: ModelType): WargearSheet => ({
  modelGroups: Object.fromEntries(type.members.map((m) => [m.id, m])),
  wargearPoints: unit.wargearPoints,
});

/** `s` pruned of stale 0-model picks and redundant defaults on filled groups of `type`. */
const normalizeTypeState = (unit: Unit, s: TypeState, type: ModelType): TypeState => {
  const pruned = pruneStale(s, type);
  const wargear = stripRedundantDefaults(typeSheet(unit, type), pruned.composition, pruned.wargear);
  return sameWargear(wargear, pruned.wargear) ? pruned : { ...pruned, wargear };
};

/** What a click is judged against: the state it starts from. */
interface Judge {
  unit: Unit;
  before: Finding[];
}

/** The judge of a state, kept per state object: the view asks about one state many times. */
const judges = new WeakMap<TypeState, Judge>();

const judgeFor = (unit: Unit, s: TypeState): Judge => {
  const known = judges.get(s);
  if (known !== undefined && known.unit === unit) return known;
  const judge: Judge = { unit, before: collectFindings(unit, s.composition, s.wargear) };
  judges.set(s, judge);
  return judge;
};

/** Whether a rule reads the model count of one of these ModelGroups. */
const countsModels = (when: LimitWhen | LimitCount | undefined, ids: string[]): boolean => {
  if (when === undefined) return false;
  if ('kind' in when) {
    return when.kind === 'models' && when.modelGroupIds?.some((id) => ids.includes(id)) === true;
  }
  if ('count' in when) return countsModels(when.count, ids);
  return ('all' in when ? when.all : when.any).some((w) => countsModels(w, ids));
};

/** A click that may move models inside a type: the type, and where its models were before. */
interface Move {
  type: ModelType;
  from: Record<string, number>;
}

/**
 * Whether the finding is one a move of models is not refused for (task 21.24): too many of an
 * option or a choice group on a model of another type, whose `min` rule counts the models the
 * click moved. That is a model that has to match its squad (the Yaegir Theyn), which can only be
 * changed after the squad is: the finding stays, as a warning.
 */
const followsMove = (unit: Unit, move: Move, to: TypeState, f: Finding): boolean => {
  if (f.kind !== 'optionOver' && f.kind !== 'groupOver') return false;
  const { members } = move.type;
  if (members.some((m) => m.id === f.groupId)) return false;
  const shifts = members.map((m) => modelsOf(to.composition, m.id) - modelsOf(move.from, m.id));
  // Models moved, not added or removed.
  if (shifts.reduce((sum, n) => sum + n, 0) !== 0) return false;
  const moved = members.filter((_, i) => shifts[i] !== 0).map((m) => m.id);
  const modelGroup = ownEntry(unit.modelGroups, f.groupId);
  const choice =
    f.kind === 'optionOver'
      ? modelGroup?.availableOptions.find((o) => o.id === f.optionId)
      : modelGroup?.wargearGroups?.find((g) => g.id === f.choiceGroupId);
  return (choice?.limitModifiers ?? []).some(
    (m) => m.field === 'min' && (countsModels(m.when, moved) || countsModels(m.perCount, moved))
  );
};

const passes = (
  judge: Judge,
  s: TypeState,
  allowUnpicked: boolean,
  effective?: WargearCounts,
  move?: Move
): boolean => {
  const found = collectFindings(judge.unit, s.composition, s.wargear, effective, s.unitWargear);
  const after =
    move === undefined
      ? found
      : found.filter(
          (f) =>
            !followsMove(judge.unit, move, s, f) &&
            !isDerivedShortfall(
              judge.unit,
              s.composition,
              f,
              f.kind === 'modelsUnder'
                ? getModelTypes(judge.unit).find((t) => t.members.some((m) => m.id === f.groupId))
                : undefined
            )
        );
  if (introducesViolation(judge.before, after)) return false;
  return allowUnpicked || !introducesUnpicked(judge.before, after);
};

// ---------------------------------------------------------------------------
// Steps: one model moved, one pick added or removed
// ---------------------------------------------------------------------------

const stepMove = (unit: Unit, s: TypeState, from: ModelGroup, to: ModelGroup): TypeState | null => {
  const next = moveModel(asUnit(unit, s), s.composition, from.id, to.id, true);
  return next === s.composition ? null : { composition: next, wargear: s.wargear };
};

const stepPick = (
  unit: Unit,
  s: TypeState,
  member: ModelGroup,
  optionId: string,
  action: WargearAction
): TypeState | null => {
  // One step of an item click: the shared limits judge the finished click (`passes`).
  const next = changeWargear(unit, s.composition, s.wargear, member.id, optionId, action, false);
  return sameWargear(next, s.wargear) ? null : { composition: s.composition, wargear: next };
};

/** Everything an item click needs besides the state. */
interface ItemClick {
  unit: Unit;
  type: ModelType;
  base: ModelGroup;
  items: ItemModel[];
  item: ItemModel;
  /** The state the click starts from (stale picks pruned). */
  start: TypeState;
  judge: Judge;
  countBefore: number;
  /** The count of every item (aligned with `items`) in the start state. */
  allBefore: number[];
  /** Clean pass: no other option or label item may change its count at all. */
  strict: boolean;
}

/**
 * Whether the candidate takes copies of an item no effect would name (a traded default, on another
 * item's click) by losing a stored pick of it, as clearing what a "-" closes can. A pick dropped
 * because the defaults now give the same copies takes nothing.
 */
const takesUnlisted = (c: ItemClick, s: TypeState, effective: WargearCounts): boolean =>
  c.items.some(
    (item, i) =>
      item !== c.item &&
      item.itemClass === 'default' &&
      countItem(item, s.composition, effective) < c.allBefore[i] &&
      item.options.some(
        ({ member, option }) =>
          countAt(s.wargear, member.id, option.id) < countAt(c.start.wargear, member.id, option.id)
      )
  );

/** Whether the candidate is a legal outcome of the click: item moved the right way, nothing worse. */
const legal = (c: ItemClick, s: TypeState, direction: 1 | -1): boolean => {
  const effective = effectiveWargear(c.unit, s.composition, s.wargear);
  const now = countItem(c.item, s.composition, effective);
  if (now !== c.countBefore + direction) return false;
  if (direction < 0 && takesUnlisted(c, s, effective)) return false;
  // The clean pass takes a way that changes no other option or label item. The fallback pass
  // (only when the data allows nothing clean) never takes a copy of another such item away on a
  // "+" (a swap that drops a visible weapon is not an add); on a "-" the bundle is allowed.
  for (let i = 0; i < c.items.length; i += 1) {
    const other = c.items[i];
    if (other === c.item || (other.itemClass !== 'option' && other.itemClass !== 'label')) continue;
    const n = countItem(other, s.composition, effective);
    if (c.strict ? n !== c.allBefore[i] : direction > 0 && n < c.allBefore[i]) return false;
  }
  return passes(c.judge, s, false, effective, { type: c.type, from: c.start.composition });
};

/**
 * The first result of `accept` over the ways to move one model into `to`: out of the base
 * member first, then out of any other member of the type that has models (a swap of one variant
 * for another, which `legal` allows only when no other visible item loses a copy).
 */
const moveInto = (
  c: ItemClick,
  s: TypeState,
  to: ModelGroup,
  accept: (moved: TypeState) => TypeState | null
): TypeState | null => {
  const donors = [c.base].concat(c.type.members.filter((m) => m !== c.base && m !== to));
  for (let i = 0; i < donors.length; i += 1) {
    if (donors[i] === to || modelsOf(s.composition, donors[i].id) < 1) continue;
    const moved = stepMove(c.unit, s, donors[i], to);
    const result = moved === null ? null : accept(moved);
    if (result !== null) return result;
  }
  return null;
};

/** Picks `p.option` on `s0`, chaining its bundle parent option(s) when direct picking fails. */
const pickWithParent = (
  c: ItemClick,
  s0: TypeState,
  member: ModelGroup,
  optionId: string,
  depth = 0
): TypeState | null => {
  const direct = stepPick(c.unit, s0, member, optionId, 'add');
  if (direct !== null && legal(c, direct, 1)) return direct;
  if (depth > 4) return null;
  const opt = member.availableOptions.find((o) => o.id === optionId);
  const grp =
    opt === undefined ? undefined : (member.wargearGroups ?? []).find((g) => g.id === opt.groupId);
  if (grp?.parentOptionId === undefined) return null;
  const withParent =
    stepPick(c.unit, s0, member, grp.parentOptionId, 'add') ??
    pickWithParent(c, s0, member, grp.parentOptionId, depth + 1);
  if (withParent === null) return null;
  if (legal(c, withParent, 1)) return withParent;
  const picked = stepPick(c.unit, withParent, member, optionId, 'add');
  return picked !== null && legal(c, picked, 1) ? picked : null;
};

/** The first legal way to take one more copy of the item from one provider, from state `s`. */
const addVia = (c: ItemClick, s: TypeState, p: ItemProvider): TypeState | null => {
  if (p.kind === 'move') {
    return moveInto(c, s, p.member, (moved) => (legal(c, moved, 1) ? moved : null));
  }
  // The member has models: a pick onto one of them (a default swapped, or an unpicked slot).
  if (modelsOf(s.composition, p.member.id) > 0) {
    const picked = pickWithParent(c, s, p.member, p.option.id);
    if (picked !== null) return picked;
  }
  // Otherwise a model comes from the base first (then from another member), and takes the pick.
  return moveInto(c, s, p.member, (moved) => pickWithParent(c, moved, p.member, p.option.id));
};

const addFromProviders = (c: ItemClick, s: TypeState): TypeState | null => {
  for (let i = 0; i < c.item.providers.length; i += 1) {
    const r = addVia(c, s, c.item.providers[i]);
    if (r !== null) return r;
  }
  return null;
};

/**
 * One augmenting step when every provider is full: a pick that sits in a member this item needs
 * (and is of another item that has a second provider) is re-homed, with its model, to that
 * other provider; then the add is tried again. Battle Sisters: the Meltagun sits in "w/ Special
 * or Heavy Weapon" and a Heavy bolter needs that group, so the Meltagun goes to "w/ Special Weapon".
 */
const addAugmented = (c: ItemClick): TypeState | null => {
  const picks = c.start.wargear;
  for (let i = 0; i < c.item.providers.length; i += 1) {
    const from = c.item.providers[i].member;
    const held = Object.prototype.hasOwnProperty.call(picks ?? {}, from.id)
      ? Object.entries((picks ?? {})[from.id])
      : [];
    for (let h = 0; h < held.length; h += 1) {
      const [optionId, n] = held[h];
      const option = from.availableOptions.find((o) => o.id === optionId);
      if (option === undefined || !(n > 0)) continue;
      const otherKey = itemKeyOf(option.name ?? option.description);
      const other = c.items.find((it) => it.key === otherKey);
      if (other === undefined || other === c.item) continue;
      for (let q = 0; q < other.providers.length; q += 1) {
        const target = other.providers[q];
        if (target.kind !== 'option' || target.member === from) continue;
        const lifted = stepPick(c.unit, c.start, from, optionId, 'remove');
        const moved = lifted === null ? null : stepMove(c.unit, lifted, from, target.member);
        const placed =
          moved === null ? null : stepPick(c.unit, moved, target.member, target.option.id, 'add');
        if (placed === null) continue;
        const result = addFromProviders(c, placed);
        if (result !== null) return result;
      }
    }
  }
  return null;
};

/** A member that must pick (a required choice group with no default) and has models without a pick. */
const hasUnpickedModel = (unit: Unit, s: TypeState, member: ModelGroup): boolean => {
  const effective = effectiveWargear(unit, s.composition, s.wargear);
  const ctx = { composition: s.composition, wargear: effective };
  return (member.wargearGroups ?? []).some(
    (g) =>
      g.defaultOptionIds.length === 0 &&
      groupPicks(effective, member.id, optionsOfGroup(member, g)) <
        groupRequired(unit, member.id, g, ctx)
  );
};

/** The bundled "-" (the fallback): from the last provider that holds the item; a variant model left with no pick goes back to the base. */
const removeOne = (c: ItemClick): TypeState | null => {
  for (let i = c.item.providers.length - 1; i >= 0; i -= 1) {
    const p = c.item.providers[i];
    let next: TypeState | null = null;
    if (p.kind === 'option') {
      if (countAt(c.start.wargear, p.member.id, p.option.id) >= 1) {
        next = stepPick(c.unit, c.start, p.member, p.option.id, 'remove');
      } else {
        const grp = (p.member.wargearGroups ?? []).find((g) => g.id === p.option.groupId);
        if (
          grp?.parentOptionId !== undefined &&
          grp.defaultOptionIds.includes(p.option.id) &&
          countAt(c.start.wargear, p.member.id, grp.parentOptionId) >= 1
        ) {
          next = stepPick(c.unit, c.start, p.member, grp.parentOptionId, 'remove');
        } else {
          continue;
        }
      }
      if (next !== null && p.member !== c.base && hasUnpickedModel(c.unit, next, p.member)) {
        next = stepMove(c.unit, next, p.member, c.base);
      }
    } else if (p.member !== c.base && modelsOf(c.start.composition, p.member.id) > 0) {
      next = stepMove(c.unit, c.start, p.member, c.base);
    }
    if (next !== null && legal(c, next, -1)) return next;
  }
  return null;
};

/** The members that hold a copy of the item now: through a pick, as equipment, or as its label. */
const holdersOf = (c: ItemClick): ModelGroup[] => {
  const holders: ModelGroup[] = [];
  const add = (m: ModelGroup): void => {
    if (holders.indexOf(m) < 0 && modelsOf(c.start.composition, m.id) > 0) holders.push(m);
  };
  // Providers narrowest first (the model that has the least besides the item goes first), then
  // the other holders.
  c.item.providers.forEach((p) => add(p.member));
  c.item.equippedBy.forEach(add);
  c.item.options.forEach(({ member }) => add(member));
  if (c.item.labelOf !== undefined) add(c.item.labelOf);
  return holders;
};

/**
 * The clean "-": a copy of the item goes from any member that holds it, and the model that held
 * it moves to the base or to any other member of the type, so a model that carries the item and
 * another one can become a sibling that keeps the other one (Storm Guardians: the Fusion gun and
 * Power sword model goes back to "w/ Fusion gun" when the Power sword is taken off). Candidates
 * per holder: the pick removed and the model left in place; the pick removed and the model
 * moved; the model moved with nothing else changed (the target does not carry the item). Each
 * is judged by `legal`, which in the clean pass requires no other option or label item to change.
 */
const removeClean = (c: ItemClick): TypeState | null => {
  const holders = holdersOf(c);
  const targets = [c.base].concat(c.type.members.filter((m) => m !== c.base));
  for (let h = 0; h < holders.length; h += 1) {
    const from = holders[h];
    const moves = (s: TypeState): TypeState | null => {
      for (let t = 0; t < targets.length; t += 1) {
        if (targets[t] === from) continue;
        const moved = stepMove(c.unit, s, from, targets[t]);
        if (moved !== null && legal(c, moved, -1)) return moved;
      }
      return null;
    };
    const picks = c.item.options.filter((o) => o.member === from);
    for (let i = 0; i < picks.length; i += 1) {
      const { option } = picks[i];
      if (countAt(c.start.wargear, from.id, option.id) < 1) continue;
      const lifted = stepPick(c.unit, c.start, from, option.id, 'remove');
      if (lifted === null) continue;
      if (from !== c.base) {
        const toBase = stepMove(c.unit, lifted, from, c.base);
        if (toBase !== null && legal(c, toBase, -1)) return toBase;
      }
      if (legal(c, lifted, -1)) return lifted;
      const moved = moves(lifted);
      if (moved !== null) return moved;
    }
    const pure = moves(c.start);
    if (pure !== null) return pure;
  }
  return null;
};

const clickOn = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  items: ItemModel[],
  item: ItemModel
): ItemClick => {
  const start = pruneStale(state, type);
  const effective = effectiveWargear(unit, start.composition, start.wargear);
  const allBefore = items.map((it) => countItem(it, start.composition, effective));
  return {
    unit,
    type,
    base: getBaseMember(unit, type),
    items,
    item,
    start,
    judge: judgeFor(unit, start),
    countBefore: allBefore[items.indexOf(item)],
    allBefore,
    strict: false,
  };
};

const applyItem = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  items: ItemModel[],
  item: ItemModel,
  action: 'add' | 'remove'
): TypeState => {
  if (item.providers.length === 0) return state;
  const c = clickOn(unit, state, type, items, item);
  const run = (pass: ItemClick): TypeState | null =>
    action === 'add'
      ? (addFromProviders(pass, pass.start) ?? addAugmented(pass))
      : pass.strict
        ? removeClean(pass)
        : removeOne(pass);
  // Clean first: every way (providers, donors, the augmenting step; for a "-" every member that
  // holds the item) that changes nothing else; only then the bundle.
  const others = items.some(
    (it) => it !== item && (it.itemClass === 'option' || it.itemClass === 'label')
  );
  // With no other option or label item the two "+" passes are the same: run one.
  // (A "-" always runs the clean pass: it is the one that moves a model to a sibling.)
  const result = (others || action === 'remove' ? run({ ...c, strict: true }) : null) ?? run(c);
  return result === null ? state : normalizeTypeState(unit, result, type);
};

/**
 * One item "+" or "-" on a multi-model type (design section 3.5), or `state` itself when the click
 * is not possible: an unknown type or item, a one-model type (use `changeTypeWargear`), an item
 * nothing can change (`fixed`, `default`), or a limit it would break. The type's model count
 * never changes. Never throws.
 */
export const changeTypeItem = (
  unit: Unit,
  state: TypeState,
  typeId: string,
  itemKey: string,
  action: 'add' | 'remove'
): TypeState => {
  if (action !== 'add' && action !== 'remove') return state;
  const type = findModelType(unit, typeId);
  if (type === undefined || isSingleModelType(unit, type)) return state;
  const items = buildItems(unit, type);
  const item = items.find((it) => it.key === itemKey);
  return item === undefined ? state : applyItem(unit, state, type, items, item, action);
};

// ---------------------------------------------------------------------------
// The header counter
// ---------------------------------------------------------------------------

/**
 * The header "+" / "-" of a type (`delta` 1 or -1), or `state` itself when nothing changes.
 * "+" goes to the first plain member (tier-priority order) whose bound allows it, and "-" takes
 * the model `countDown` picks. The unit minimum, the tier ceiling and the members' effective
 * bounds are those of `applyModelGroupDelta`. A type with no plain member (a one-model type that
 * must choose a weapon) uses its first member for a "+". A "+" that would put a count further
 * over a limit is refused, and a `fixed` or one-model type at its number refuses "+". A unit
 * with shared limits gets one more try where that would leave the player stuck
 * (`countByAnyModel`).
 * Something missing is a warning, never a refusal (task 21.11): where every "+" would leave a
 * model group, type or shared limit below its minimum (a second leader a larger size requires),
 * the first member that breaks no maximum takes it, and the warnings say what to add.
 */
export const changeTypeCount = (
  unit: Unit,
  state: TypeState,
  typeId: string,
  delta: number
): TypeState => {
  if (delta !== 1 && delta !== -1) return state;
  const type = findModelType(unit, typeId);
  if (type === undefined) return state;
  return applyCount(unit, state, type, delta);
};

/** The header "+" by the rule: a new plain model, with its starting picks. */
const countByRule = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  onBlocked?: (reason: string) => void
): TypeState => {
  const start = pruneStale(state, type);
  const priority = getMemberPriority(unit, type);
  const plain = priority.filter(isPlainMember);
  const candidates = plain.length === 0 ? [priority[0]] : plain;
  const judge = judgeFor(unit, start);
  const tryMember = (member: ModelGroup, allowMissing: boolean): TypeState | null => {
    const composition = applyModelGroupDelta(asUnit(unit, start), member, 1);
    if (composition[member.id] === start.composition[member.id]) return null;
    // A new model brings its starting picks.
    const wargear = shiftStartPicks(member, modelsOf(composition, member.id), start.wargear, 1);
    const next = normalizeTypeState(unit, { composition, wargear }, type);
    const after = countFindings(unit, next, allowMissing, 1);
    if (countPasses(judge, member, after)) return next;
    const breach = grownSharedBreach(judge.before, after);
    // Only the final pass (allowMissing = true) reports what stands in the way.
    if (breach !== undefined && allowMissing) onBlocked?.(blockedReason(breach));
    return null;
  };
  for (const allowMissing of [false, true]) {
    for (const member of candidates) {
      const next = tryMember(member, allowMissing);
      if (next !== null) return next;
    }
  }
  return state;
};

/** A header "-": the state after it, and the state with only the leaving model and its gear gone. */
export interface TypeRemoval {
  state: TypeState;
  left: TypeState;
}

/** Leaving models tried with picks coming off too, at most. */
const TRIM_MODELS = 40;

/** What `countDown` last answered for a type: the question, and the answer, both as text. */
interface Answer {
  asked: string;
  removal: string | undefined;
  reason: string | undefined;
}

/**
 * The last answer of `countDown` per unit object and type. The screen's "-" button and the click
 * on it ask the same question, and a handler asks it twice. An answer is used only while the whole
 * unit and the state read the same as when it was found, and it is kept as text, so no caller can
 * change it.
 */
const answers = new WeakMap<Unit, Map<string, Answer>>();

/** `searchRemoval`, not repeated while the question stays the same. */
const countDown = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  items: ItemModel[],
  onBlocked?: (reason: string) => void
): TypeRemoval | undefined => {
  let known = answers.get(unit);
  if (known === undefined) answers.set(unit, (known = new Map()));
  const asked = JSON.stringify([unit, state]);
  let answer = known.get(type.id);
  if (answer?.asked !== asked) {
    let reason: string | undefined;
    const found = searchRemoval(unit, state, type, items, (r) => (reason = r));
    answer = { asked, removal: found === undefined ? undefined : JSON.stringify(found), reason };
    known.set(type.id, answer);
  }
  if (answer.reason !== undefined) onBlocked?.(answer.reason);
  return answer.removal === undefined ? undefined : (JSON.parse(answer.removal) as TypeRemoval);
};

/**
 * Reason when a header "-" is blocked because another model group's `max` dropped below its
 * current count (e.g. Atalan Jackals shrinking from 8 to 7 while 2 Atalan Wolfquads remain).
 */
const blockingModelsOver = (
  unit: Unit,
  type: ModelType,
  before: Finding[],
  after: Finding[]
): string | undefined => {
  const beforeExcess = new Map<string, number>();
  before.forEach((f) => {
    if (f.kind === 'modelsOver') beforeExcess.set(f.groupId, f.count - f.limit);
  });
  for (const f of after) {
    if (f.kind !== 'modelsOver') continue;
    const excess = f.count - f.limit;
    if (excess <= (beforeExcess.get(f.groupId) ?? 0)) continue;
    const group = ownEntry(unit.modelGroups, f.groupId);
    if (group === undefined || type.members.some((m) => m.id === group.id)) continue;
    const name = group.typeName ?? group.name;
    return `Remove ${formatCountName(excess, name)} first`;
  }
  return undefined;
};

/**
 * The header "-" (owner decision 2026-12-29): the first model of `leavingModels` whose leaving
 * breaks no limit; a squad that needs a smaller size's missing model is let through on a second
 * pass. Where no single model will do, the model that needs the fewest picks taken off as well
 * (`trimExcess`), and last the datasheet's swap (`swapState`). `undefined` when there is no
 * smaller legal squad.
 */
const searchRemoval = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  items: ItemModel[],
  onBlocked: (reason: string) => void
): TypeRemoval | undefined => {
  const start = pruneStale(state, type);
  const judge = judgeFor(unit, start);
  const leaving = leavingModels(unit, type, items, start);
  // A "-" never leaves a required choice newly unpicked: the leaving model takes its own.
  const passesDown = (member: ModelGroup, after: Finding[]): boolean =>
    countPasses(judge, member, after) && !introducesUnpicked(judge.before, after);
  // Models no limit tells apart (`LeavingModel.kind`) are judged once, and refused once a pass.
  const judged = new Map<string, Finding[]>();
  for (const allowMissing of [false, true]) {
    const refused = new Set<string>();
    for (const { member, state: without, kind } of leaving) {
      if (refused.has(kind)) continue;
      let next: TypeState | undefined;
      let found = judged.get(kind);
      if (found === undefined) {
        next = normalizeTypeState(unit, without(), type);
        found = collectFindings(unit, next.composition, next.wargear, undefined, next.unitWargear);
        judged.set(kind, found);
      }
      if (passesDown(member, allowedFindings(unit, found, allowMissing, -1))) {
        next ??= normalizeTypeState(unit, without(), type);
        return { state: next, left: next };
      }
      refused.add(kind);
    }
  }
  /** The fewest picks, strict first and then with something missing. */
  const best: ((TypeRemoval & { taken: number }) | undefined)[] = [undefined, undefined];
  for (const { member, state: without } of leaving.slice(0, TRIM_MODELS)) {
    const left = normalizeTypeState(unit, without(), type);
    const trimmed = trimExcess(unit, judge.before, left);
    if (trimmed.taken === 0) continue;
    const next = normalizeTypeState(unit, trimmed.state, type);
    [false, true].forEach((allowMissing, pass) => {
      const known = best[pass];
      if (known !== undefined && known.taken <= trimmed.taken) return;
      if (passesDown(member, countFindings(unit, next, allowMissing, -1))) {
        best[pass] = { state: next, left, taken: trimmed.taken };
      }
    });
    if (best[0]?.taken === 1) break;
  }
  const found = best[0] ?? best[1];
  if (found !== undefined) return { state: found.state, left: found.left };
  const swapped = swapState(unit, state, type, -1);
  if (swapped !== undefined) return { state: swapped, left: swapped };
  if (leaving.length > 0) {
    const after = countFindings(unit, leaving[0].state(), true, -1);
    const breach = grownSharedBreach(judge.before, after);
    if (breach !== undefined) onBlocked(blockedReason(breach));
    else {
      const over = blockingModelsOver(unit, type, judge.before, after);
      if (over !== undefined) onBlocked(over);
    }
  }
  return undefined;
};

/**
 * The findings of a header click's result. On pass 2 (`allowMissing`), a "+" may leave any
 * missing finding (`modelsUnder`, `typeUnder`, `sharedUnder`); a "-" may ignore ONLY a
 * `modelsUnder` finding on a group whose minimum was raised by a conditional modifier
 * (`hasSizeRaisedMin`), so shrinking across intermediate sizes never deadlocks while
 * `sharedUnder`, `typeUnder`, and all over-limit findings stay strict. A "-" ignores such a
 * finding on a base member on both passes (`isRaisedBaseShortfall`), so it never costs a weapon.
 */
const countFindings = (
  unit: Unit,
  s: TypeState,
  allowMissing: boolean,
  delta: 1 | -1
): Finding[] => {
  const found = collectFindings(unit, s.composition, s.wargear, undefined, s.unitWargear);
  return allowedFindings(unit, found, allowMissing, delta);
};

/** Those of a result's findings a header click is judged on, by pass (`countFindings`). */
const allowedFindings = (
  unit: Unit,
  found: Finding[],
  allowMissing: boolean,
  delta: 1 | -1
): Finding[] => {
  if (delta > 0) return allowMissing ? found.filter((f) => !isMissing(f)) : found;
  return found.filter((f) => {
    if (isRaisedBaseShortfall(unit, f)) return false;
    if (!allowMissing || f.kind !== 'modelsUnder') return true;
    const group = ownEntry(unit.modelGroups, f.groupId);
    return group === undefined || !hasSizeRaisedMin(group);
  });
};

/** Whether a header click that added or removed a model of `member` may end in `after`. */
const countPasses = (judge: Judge, member: ModelGroup, after: Finding[]): boolean =>
  !introducesViolation(judge.before, after) &&
  (!isPlainMember(member) || !introducesUnpicked(judge.before, after));

/** Whether the player has header buttons for the type (`TypeView.showsCounter`). */
const hasCounter = (unit: Unit, state: TypeState, type: ModelType): boolean => {
  const kind = getModelTypeKind(unit, type);
  if (kind === 'pool') return true;
  const models = type.members.reduce((sum, m) => sum + modelsOf(state.composition, m.id), 0);
  return (
    ((kind === 'fixed' || kind === 'oneModel') && models > getModelTypeTotals(unit, type).max) ||
    (models === 0 && isRequiredSplitModel(unit, type))
  );
};

/** Whether `after` breaks further a shared limit that reads models only: no pick can help. */
const beyondPicks = (unit: Unit, before: Finding[], after: Finding[]): boolean =>
  grownSharedBreach(
    before,
    after.filter(
      (f) =>
        (f.kind === 'sharedOver' || f.kind === 'sharedUnder') &&
        unit.sharedLimits?.some((l) => l.id === f.limitId && readsModelsOnly(l))
    )
  ) !== undefined;

/** Pick states tried per model at most. */
const ANY_MODEL_CAP = 300;

/** Whether an item click of the type gives the player the way to the header "+". */
const hasItemWay = (unit: Unit, state: TypeState, type: ModelType, items: ItemModel[]): boolean => {
  if (isSingleModelType(unit, type)) return false;
  // An item click has to free the place, so that the rule's own "+" then works.
  return items.some((item) =>
    (['add', 'remove'] as const).some((action) => {
      const next = applyItem(unit, state, type, items, item, action);
      return next !== state && countByRule(unit, next, type) !== next;
    })
  );
};

/**
 * The header "+"'s last try, only on a unit with shared limits (task 21.11): the rule above keeps
 * swapped models and picks, which can leave no way to another size (a new model's own weapon is
 * one too many). So where no item click gives a way, any member gains the model and, one at a
 * time, as few picks as needed go or come until the result passes. `state` when nothing does,
 * and for a type without header buttons.
 */
const countByAnyModel = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  items: ItemModel[]
): TypeState => {
  if ((unit.sharedLimits?.length ?? 0) === 0 || !hasCounter(unit, state, type)) return state;
  const start = pruneStale(state, type);
  const moved = getMemberPriority(unit, type).flatMap((member) => {
    const composition = applyModelGroupDelta(asUnit(unit, start), member, 1);
    if (composition[member.id] === start.composition[member.id]) return [];
    const wargear = shiftStartPicks(member, modelsOf(composition, member.id), start.wargear, 1);
    return [{ member, first: { composition, wargear } as TypeState }];
  });
  const judge = judgeFor(unit, start);
  const actions: WargearAction[] = ['remove', 'add'];
  for (const { member, first } of moved) {
    const queue: TypeState[] = [first];
    const seen = new Set<string>([JSON.stringify(first.wargear ?? {})]);
    for (let q = 0; q < queue.length; q += 1) {
      const next = normalizeTypeState(unit, queue[q], type);
      const after = countFindings(unit, next, true, 1);
      // The item clicks are tried last: they cost as much as the view, and matter only now.
      if (countPasses(judge, member, after)) {
        return hasItemWay(unit, state, type, items) ? state : next;
      }
      if (q === 0 && beyondPicks(unit, judge.before, after)) break;
      for (const other of type.members) {
        for (const option of other.availableOptions) {
          for (const action of actions) {
            if (queue.length >= ANY_MODEL_CAP) break;
            const step = stepPick(unit, queue[q], other, option.id, action);
            const key = JSON.stringify(step?.wargear ?? {});
            if (step === null || seen.has(key)) continue;
            seen.add(key);
            queue.push(step);
          }
        }
      }
    }
  }
  return state;
};

/**
 * The state after the datasheet's one swap between its two make-ups (`Unit.modelSwap`, task
 * 21.97), for a header click that no single model answers: "-" on a type that leaves, or "+" on
 * one that comes in, goes to the smaller make-up, and the reverse clicks go back. Only the groups
 * the swap names move, so a squad keeps its special weapons. `undefined` for any other click, and
 * where the result would have too few models or break a limit.
 */
const swapState = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  delta: 1 | -1
): TypeState | undefined => {
  const swap = unit.modelSwap;
  if (swap === undefined) return undefined;
  const isOn = (side: Record<string, number>): boolean =>
    type.members.some((m) => ownEntry(side, m.id) !== undefined);
  const leaves = isOn(swap.out);
  const comes = isOn(swap.in);
  if (!leaves && !comes) return undefined;
  const shrinks = delta < 0 ? leaves : comes;
  const [from, to] = shrinks ? [swap.out, swap.in] : [swap.in, swap.out];
  const start = pruneStale(state, type);
  const composition = { ...start.composition };
  for (const [id, n] of Object.entries(from)) composition[id] = modelsOf(composition, id) - n;
  if (Object.keys(from).some((id) => composition[id] < 0)) return undefined;
  for (const [id, n] of Object.entries(to)) composition[id] = modelsOf(composition, id) + n;
  if (totalModelsOf(unit, composition) < getUnitMinModels(unit)) return undefined;
  const next = getModelTypes(unit).reduce<TypeState>(
    (s, each) => normalizeTypeState(unit, s, each),
    { composition, wargear: start.wargear }
  );
  const judge = judgeFor(unit, start);
  return passes(judge, next, false) ? next : undefined;
};

/**
 * What a header click that swapped make-ups moves besides its own one model, by type: the hint's
 * lines. Empty for every other click, which changes its own type by one and no other.
 */
const swapEffects = (
  unit: Unit,
  from: TypeState,
  to: TypeState,
  clicked: ModelType,
  delta: 1 | -1
): ItemEffect[] => {
  if (unit.modelSwap === undefined || to === from) return [];
  return getModelTypes(unit).flatMap((type) => {
    const change = type.members.reduce(
      (sum, m) => sum + modelsOf(to.composition, m.id) - modelsOf(from.composition, m.id),
      type.id === clicked.id ? -delta : 0
    );
    return change === 0 ? [] : [{ key: `model:${type.id}`, name: type.name, delta: change }];
  });
};

const applyCount = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  delta: 1 | -1,
  items: ItemModel[] = buildItems(unit, type),
  onBlocked?: (reason: string) => void
): TypeState => {
  if (delta < 0) return countDown(unit, state, type, items, onBlocked)?.state ?? state;
  // A fixed or one-model type never grows past its number, whatever room the unit and groups leave.
  const kind = getModelTypeKind(unit, type);
  if (kind === 'fixed' || kind === 'oneModel') {
    const held = type.members.reduce((sum, m) => sum + modelsOf(state.composition, m.id), 0);
    if (held >= getModelTypeTotals(unit, type).max) return state;
  }
  const ruled = countByRule(unit, state, type, onBlocked);
  const next = ruled === state ? countByAnyModel(unit, state, type, items) : ruled;
  return next === state ? (swapState(unit, state, type, 1) ?? state) : next;
};

/** The header "-" of a type, with the leaving model's own state (to say what went with it). */
export const removeTypeModel = (
  unit: Unit,
  state: TypeState,
  typeId: string
): TypeRemoval | undefined => {
  const type = findModelType(unit, typeId);
  return type === undefined ? undefined : countDown(unit, state, type, buildItems(unit, type));
};

/** Why a header button is disabled when a shared limit is the reason. */
const blockedReason = (b: SharedBreach): string =>
  b.kind === 'sharedOver'
    ? `Would put ${b.name} over its limit of ${b.limit}`
    : `Would take ${b.name} below its minimum of ${b.limit}`;

// ---------------------------------------------------------------------------
// One-model types
// ---------------------------------------------------------------------------

/**
 * A pick on a one-model type's ModelGroup: what `changeWargear` returns for that group (design
 * section 4; section 10). A pick that takes another choice's maximum down, in any model group or
 * at unit level, takes the picks over it off (a Sternguard Sergeant's combi-weapon drops a held
 * melee pick; tasks 21.24 and 21.93); one that makes a choice required that is not yet picked (a
 * conditional minimum) is taken and the warnings say so; only `changeWargear`'s own limits
 * refuse. The type's stale picks are pruned first (design section 3.5). `state` itself when
 * refused.
 */
export const changeTypeWargear = (
  unit: Unit,
  state: TypeState,
  typeId: string,
  optionId: string,
  action: WargearAction
): TypeState => {
  const type = findModelType(unit, typeId);
  if (type === undefined || !isSingleModelType(unit, type)) return state;
  const start = pruneStale(state, type);
  const next = changeWargear(
    unit,
    start.composition,
    start.wargear,
    type.members[0].id,
    optionId,
    action
  );
  if (sameWargear(next, start.wargear)) return state;
  const clicked: TypeState = { composition: start.composition, wargear: next };
  // A limit the pick lowered anywhere in the unit takes its own excess off (task 21.93).
  const settled =
    unit.crucible === true
      ? clicked
      : trimExcess(
          unit,
          judgeFor(unit, start).before,
          clicked,
          isOverCap,
          action === 'remove' ? undefined : `${type.members[0].id}|${optionId}`
        ).state;
  return normalizeTypeState(unit, settled, type);
};

/**
 * What a one-model type's click takes something off for: a cap on picks, or on the models of a
 * variant (a Reaver Champion's blaster counts against the squad's).
 */
const isOverCap = (f: Finding): boolean =>
  f.kind === 'modelsOver' ||
  f.kind === 'groupOver' ||
  f.kind === 'optionOver' ||
  f.kind === 'unitOptionOver' ||
  f.kind === 'unitGearGroupOver' ||
  f.kind === 'unitGearOptionOver';

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

/** Whether an option provider can never be used now (its group or the option itself allows 0). */
const hiddenProvider = (unit: Unit, ctx: LimitContext, p: ItemProvider): boolean => {
  if (p.kind !== 'option') return false;
  const group = (p.member.wargearGroups ?? []).find((g) => g.id === p.option.groupId);
  const groupMax =
    group === undefined ? undefined : effectiveGroupBounds(unit, p.member.id, group.id, ctx)?.max;
  if (group !== undefined && group.max === 0 && groupMax === 0) return true;
  return effectiveOptionLimits(unit, p.member.id, p.option.id, ctx)?.max === 0;
};

const itemCounts = (unit: Unit, s: TypeState, items: ItemModel[]): number[] => {
  const effective = effectiveWargear(unit, s.composition, s.wargear);
  return items.map((it) => countItem(it, s.composition, effective));
};

/**
 * The count changes of the option and label items (but `self`) between two states of the type, and,
 * on a traded default's own click, of the defaults it is traded with.
 */
const effectsBetween = (
  unit: Unit,
  items: ItemModel[],
  before: number[],
  after: TypeState,
  self?: ItemModel
): ItemEffect[] => {
  const now = itemCounts(unit, after, items);
  const effects: ItemEffect[] = [];
  const trading = self !== undefined && isTradedDefault(self);
  items.forEach((it, i) => {
    if (it === self) return;
    const listed = it.itemClass === 'option' || it.itemClass === 'label';
    if (!listed && !(trading && isTradedDefault(it))) return;
    if (now[i] !== before[i])
      effects.push({ key: it.key, name: it.name, delta: now[i] - before[i] });
  });
  return effects;
};

/**
 * The hint of a header "-": the items it brings in, and what it takes from any model type or the
 * unit gear, by the names the screen's line gives after the click (`removalNames`). So a leaving
 * model's standard gear is said by neither.
 */
const removalEffects = (
  unit: Unit,
  items: ItemModel[],
  before: number[],
  state: TypeState,
  removal: TypeRemoval,
  typeId: string
): ItemEffect[] => {
  const from = asUnit(unit, state);
  const to = asUnit(unit, removal.state);
  const gained = effectsBetween(unit, items, before, removal.state).filter((e) => e.delta > 0);
  const { withModel, takenOff } = removalNames(from, removal.left, to, typeId);
  const names = onceEach(withModel.concat(takenOff));
  const gone = copiesGone(names, from, to);
  return gained.concat(names.map((name, i) => ({ key: itemKeyOf(name), name, delta: -gone[i] })));
};

/**
 * Whether a model of the type has no picked item: one of the base or another member no option or
 * label item moves a model into, beyond the picks stored on it.
 */
const hasFreeModel = (s: TypeState, type: ModelType, items: ItemModel[]): boolean => {
  const named = new Set<string>();
  items.forEach((item) => {
    if (item.itemClass !== 'option' && item.itemClass !== 'label') return;
    item.providers.forEach((p) => {
      if (p.kind === 'move') named.add(p.member.id);
    });
  });
  return type.members.some((member) => {
    if (named.has(member.id)) return false;
    const held = Object.values(ownEntry(s.wargear, member.id) ?? {}).reduce((sum, n) => sum + n, 0);
    return modelsOf(s.composition, member.id) > held;
  });
};

/**
 * Why a "+" on an item the type has none of is refused, when it is only that every model it could
 * go on holds another picked item: taking items off (one first, if one is enough) lets the "+"
 * through. `undefined` when something else is in the way.
 */
const heldByOthers = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  items: ItemModel[],
  item: ItemModel
): { takeOff?: string } | undefined => {
  if (hasFreeModel(pruneStale(state, type), type, items)) return undefined;
  const others = items.filter(
    (it) => it !== item && (it.itemClass === 'option' || it.itemClass === 'label')
  );
  const takeOff = (s: TypeState, other: ItemModel): TypeState =>
    applyItem(unit, s, type, items, other, 'remove');
  const addable = (s: TypeState): boolean => applyItem(unit, s, type, items, item, 'add') !== s;
  for (const other of others) {
    const next = takeOff(state, other);
    if (next !== state && addable(next)) return { takeOff: other.name };
  }
  // One is not enough: take off what comes off, stopping at a cap so absurd imported counts can't hang.
  let s = state;
  let steps = 0;
  for (const other of others) {
    for (
      let next = takeOff(s, other);
      next !== s && steps < HELD_BY_STEPS;
      next = takeOff(s, other)
    ) {
      s = next;
      steps += 1;
      if (addable(s)) return {};
    }
    if (steps >= HELD_BY_STEPS) return undefined;
  }
  const hasModels = type.members.some((m) => modelsOf(state.composition, m.id) > 0);
  const currentCount = countItem(
    item,
    state.composition,
    effectiveWargear(unit, state.composition, state.wargear)
  );
  if (hasModels && currentCount === 0) return {};
  return undefined;
};

/** Most removals `heldByOthers` tries when checking whether taking other items off frees a model. */
const HELD_BY_STEPS = 200;

/**
 * Checks whether an uncarried item's "+" is blocked by a full shared limit, returning the name of
 * another item whose "-" frees a shared-limit slot so "+" succeeds (e.g. Corsair Skyreavers).
 */
const sharedLimitHeldBy = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  items: ItemModel[],
  item: ItemModel
): { takeOff: string } | undefined => {
  if ((unit.sharedLimits?.length ?? 0) === 0) return undefined;
  const beforeShared = evaluateSharedLimits(unit, {
    composition: state.composition,
    wargear: effectiveWargear(unit, state.composition, state.wargear),
  });
  const atMax = beforeShared
    .map((s, i) => (s.max !== null && s.count >= s.max ? i : -1))
    .filter((i) => i >= 0);
  if (atMax.length === 0) return undefined;
  const others = items.filter(
    (it) => it !== item && (it.itemClass === 'option' || it.itemClass === 'label')
  );
  for (const other of others) {
    const next = applyItem(unit, state, type, items, other, 'remove');
    if (next === state) continue;
    const afterShared = evaluateSharedLimits(unit, {
      composition: next.composition,
      wargear: effectiveWargear(unit, next.composition, next.wargear),
    });
    if (
      atMax.some((i) => afterShared[i].count < beforeShared[i].count) &&
      applyItem(unit, next, type, items, item, 'add') !== next
    ) {
      return { takeOff: other.name };
    }
  }
  return undefined;
};

/**
 * Checks why a carried `option` item's "-" is refused: removing another item first (Hernkyn
 * Yaegirs specialists) or adding another weapon first (Crisis Battlesuits [Legends] burst cannon).
 */
const removeBlockedByOther = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  items: ItemModel[],
  item: ItemModel
): { takeOff?: string; addFirst?: boolean } | undefined => {
  const others = items.filter(
    (it) => it !== item && (it.itemClass === 'option' || it.itemClass === 'label')
  );
  const removable = (s: TypeState): boolean =>
    applyItem(unit, s, type, items, item, 'remove') !== s;
  for (const other of others) {
    const next = applyItem(unit, state, type, items, other, 'remove');
    if (next !== state && removable(next)) return { takeOff: other.name };
  }
  for (const other of others) {
    const next = applyItem(unit, state, type, items, other, 'add');
    if (next !== state && removable(next)) return { addFirst: true };
  }
  return undefined;
};

const typeViewOf = (
  unit: Unit,
  state: TypeState,
  type: ModelType,
  groupViews: Map<string, WargearGroupView[]>
): TypeView => {
  const kind = getModelTypeKind(unit, type);
  const single = isSingleModelType(unit, type);
  const items = buildItems(unit, type);
  const effective = effectiveWargear(unit, state.composition, state.wargear);
  const itemViews: TypeItemView[] = [];
  const before = items.map((it) => countItem(it, state.composition, effective));
  items.forEach((item) => {
    const price = getItemPrice(unit, item.key);
    // A one-model type's picks show in its groups, so its rows are what no pick changes: the fixed
    // items, and the equipped copies of an item that a group offers too (they are carried whatever
    // is chosen, and an untaken choice does not show them). Such a row counts equipped copies only.
    const equippedRow = single && item.itemClass !== 'fixed';
    if (equippedRow && (unit.crucible === true || item.equippedBy.length === 0)) {
      return;
    }
    const counted = equippedRow ? { ...item, options: [] } : item;
    const count = countItem(counted, state.composition, effective);
    if (
      count === 0 &&
      item.providers.length > 0 &&
      item.providers.every((p) =>
        hiddenProvider(unit, { composition: state.composition, wargear: effective }, p)
      )
    ) {
      return;
    }
    const click = (action: 'add' | 'remove'): { ok: boolean; effects: ItemEffect[] } => {
      if (single) return { ok: false, effects: [] };
      const next = applyItem(unit, state, type, items, item, action);
      if (next === state) return { ok: false, effects: [] };
      return { ok: true, effects: effectsBetween(unit, items, before, next, item) };
    };
    const add = click('add');
    const remove = click('remove');
    const heldBy =
      !single && !add.ok && item.providers.length > 0
        ? (heldByOthers(unit, state, type, items, item) ??
          (count === 0 ? sharedLimitHeldBy(unit, state, type, items, item) : undefined))
        : undefined;
    const removeBlockedBy =
      !single && count > 0 && !remove.ok && item.providers.length > 0 && item.itemClass === 'option'
        ? removeBlockedByOther(unit, state, type, items, item)
        : undefined;
    itemViews.push({
      key: item.key,
      name: item.name,
      count,
      itemClass: equippedRow ? 'fixed' : item.itemClass,
      canAdd: add.ok,
      canRemove: remove.ok,
      addEffects: add.effects,
      removeEffects: remove.effects,
      ...(heldBy === undefined ? {} : { heldBy }),
      ...(removeBlockedBy === undefined ? {} : { removeBlockedBy }),
      ...(price === undefined ? {} : { points: price }),
    });
  });
  // A traded default says which weapon to add when it cannot be removed.
  items.filter(isTradedDefault).forEach((item) => {
    const own = itemViews.find((v) => v.key === item.key);
    if (own === undefined) return;
    const partner = items
      .filter((other) => other !== item && isTradedDefault(other))
      .map((other) => itemViews.find((v) => v.key === other.key))
      .find((v) => v?.canAdd === true);
    own.traded = partner === undefined ? {} : { insteadAdd: partner.name };
  });
  const models = type.members.reduce((sum, m) => sum + modelsOf(state.composition, m.id), 0);
  let upBlock: string | undefined;
  let downBlock: string | undefined;
  const up = applyCount(unit, state, type, 1, items, (r) => (upBlock ??= r));
  const removal = countDown(unit, state, type, items, (r) => (downBlock ??= r));
  const down = removal?.state ?? state;
  const view: TypeView = {
    id: type.id,
    name: type.name,
    kind,
    memberIds: type.members.map((m) => m.id),
    models,
    showsCounter: hasCounter(unit, state, type),
    canIncrease: up !== state,
    canDecrease: down !== state,
    increaseEffects:
      up === state
        ? []
        : effectsBetween(unit, items, before, up).concat(swapEffects(unit, state, up, type, 1)),
    decreaseEffects:
      removal === undefined
        ? []
        : removalEffects(unit, items, before, state, removal, type.id).concat(
            swapEffects(unit, state, down, type, -1)
          ),
    items: itemViews,
    ...(up === state && upBlock !== undefined ? { increaseBlockedBy: upBlock } : {}),
    ...(down === state && downBlock !== undefined ? { decreaseBlockedBy: downBlock } : {}),
  };
  if (single) {
    const member = type.members[0];
    const models = modelsOf(state.composition, member.id);
    const raw = groupViews.get(member.id) ?? [];
    view.groups = raw.map((group) => ({
      ...group,
      options: group.options.map((option) => {
        const selecting = group.kind === 'select';
        const changes = (action: WargearAction): boolean =>
          changeTypeWargear(unit, state, type.id, option.id, action) !== state;
        return {
          ...option,
          canAdd: models > 0 && changes(selecting ? 'select' : 'add'),
          canRemove: models > 0 && changes('remove'),
        };
      }),
    }));
  }
  return view;
};

/**
 * The unit screen as data: one view per model type, in data order, for the state `composition`
 * + `picks` (a normalised composition and the stored picks). Types with no models now are
 * included (an optional single, shown off). Units without `modelGroups` have none. With `typeId`,
 * only that type's view (a screen that draws one block, or a test that walks one type).
 */
export const getTypeViews = (
  unit: Unit,
  composition: Record<string, number>,
  picks: WargearCounts | undefined,
  typeId?: string
): TypeView[] => {
  const safePicks = normalizeWargearCounts(picks);
  const state: TypeState = { composition, wargear: safePicks };
  const groupViews = new Map<string, WargearGroupView[]>();
  getWargearView(unit, composition, safePicks).forEach((v) => groupViews.set(v.id, v.groups));
  return getModelTypes(unit)
    .filter((type) => typeId === undefined || type.id === typeId)
    .map((type) => typeViewOf(unit, state, type, groupViews));
};
