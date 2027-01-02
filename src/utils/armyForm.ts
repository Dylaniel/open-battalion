import type { Army, ArmyEdition, BattleSize, DetachmentMeta } from '../types/army';
import { getPointsLimitError } from './armyLimits';
import {
  getDetachmentBudgetError,
  getDetachmentEditError,
  type DetachmentSelectionState,
} from './battleSize';
import { sanitizeArmyNote } from './storedArmyShape';
import { getDetachmentMetaList } from './subFactions';

export interface ArmyFormValues {
  armyName: string;
  faction: string;
  subFaction?: string;
  detachment: string;
  detachments?: string[];
  battleSize?: BattleSize;
  edition?: ArmyEdition;
  points: number;
  /** Optional override for 11th detachment metadata; defaults to the registry's list. */
  detachmentMeta?: readonly DetachmentMeta[];
  /** Previous saved selection when editing, so already-over-budget armies may be renamed/reduced. */
  previousDetachments?: DetachmentSelectionState;
  /** Metadata list for `previousDetachments` when faction/sub-faction changed during edit. */
  previousDetachmentMeta?: readonly DetachmentMeta[];
}

/** What the New Army form holds once checked: `points` is the parsed number. */
export interface NewArmyValues extends ArmyFormValues {
  subFaction: string | undefined;
  note: string;
}

/** A new, empty army of `edition` (the toggle's) from the checked form; a blank note is left out. */
export const buildNewArmy = (values: NewArmyValues, edition: ArmyEdition): Omit<Army, 'id'> => {
  const { note, points, detachments, battleSize, edition: _ignored, ...rest } = values;
  void _ignored;
  const trimmedNote = note.trim();
  const isEleventh = edition === '11th';
  const nextDetachments = isEleventh && detachments !== undefined ? [...detachments] : undefined;
  const primaryDetachment =
    nextDetachments !== undefined ? (nextDetachments[0] ?? rest.detachment) : rest.detachment;
  return {
    ...rest,
    detachment: primaryDetachment,
    ...(nextDetachments === undefined ? {} : { detachments: nextDetachments }),
    ...(isEleventh && battleSize !== undefined ? { battleSize } : {}),
    edition,
    ...(trimmedNote === '' ? {} : { note: trimmedNote }),
    points,
    characters: [],
    battleline: [],
    dedicatedTransports: [],
    otherDatasheets: [],
    alliedUnits: [],
  };
};

/**
 * Merges edited form fields onto `prevArmy`, keeping `prevArmy.id` and `prevArmy.edition` (the
 * units are that edition's, whatever the form data carries), normalizing `note` via
 * `sanitizeArmyNote`, and removing `note` / `subFaction` properties completely when absent.
 * 10th armies always omit `detachments` and `battleSize`.
 */
export const applyArmyEdit = (prevArmy: Army, updatedData: Partial<Army>): Army => {
  const merged = { ...prevArmy, ...updatedData, id: prevArmy.id, edition: prevArmy.edition };
  const {
    note: rawNote,
    subFaction,
    detachments: rawDetachments,
    battleSize: rawBattleSize,
    ...rest
  } = merged;
  const { note } = sanitizeArmyNote(rawNote);
  const isEleventh = prevArmy.edition === '11th';
  const hasDetachments = isEleventh && Array.isArray(rawDetachments);
  const detachment =
    isEleventh && updatedData.detachments !== undefined
      ? (updatedData.detachments[0] ?? '')
      : rest.detachment;
  return {
    ...rest,
    detachment,
    ...(subFaction === undefined ? {} : { subFaction }),
    ...(hasDetachments ? { detachments: [...rawDetachments] } : {}),
    ...(isEleventh && rawBattleSize !== undefined ? { battleSize: rawBattleSize } : {}),
    ...(note === undefined ? {} : { note }),
  };
};

/**
 * Reads what was typed in a points field. Plain digits (with an optional leading minus, so the
 * error can say why "-5" is refused) give that number; anything else ("1.5", "1e3", "", "abc")
 * gives NaN, so `getPointsLimitError` refuses it instead of the field quietly changing it. A digit
 * string too long to be a finite number counts as huge, so it gets the ceiling message.
 */
export const parsePointsText = (text: string): number => {
  const trimmed = text.trim();
  if (!/^-?\d+$/.test(trimmed)) return NaN;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
};

/** The reason the typed points can't be used, or null when it is a whole number from 1 to the ceiling. */
export const getPointsTextError = (text: string): string | null =>
  getPointsLimitError(parsePointsText(text));

/** The first reason the army form can't be saved, or null when it is valid. */
export const getArmyFormError = (values: ArmyFormValues): string | null => {
  if (values.armyName.trim() === '') return 'Enter an army name.';
  if (values.faction === '') return 'Select a faction.';
  const isMulti = values.edition === '11th' || values.detachments !== undefined;
  const selected = isMulti
    ? (values.detachments ?? (values.detachment.trim() === '' ? [] : [values.detachment]))
    : [];
  if (isMulti) {
    if (selected.length === 0 || selected.every((det) => det.trim() === '')) {
      return 'Select at least one detachment before saving.';
    }
  } else if (values.detachment === '') {
    return 'Select a detachment before saving.';
  }
  const pointsError = getPointsLimitError(values.points);
  if (pointsError !== null || !isMulti) return pointsError;
  const metaList =
    values.detachmentMeta ??
    (values.edition === '11th'
      ? getDetachmentMetaList(values.faction, values.subFaction, '11th')
      : []);
  const nextState = {
    detachments: selected,
    battleSize: values.battleSize,
    points: values.points,
  };
  if (values.previousDetachments !== undefined) {
    return getDetachmentEditError(
      values.previousDetachments,
      nextState,
      metaList,
      values.previousDetachmentMeta ?? metaList
    );
  }
  return getDetachmentBudgetError(selected, metaList, values.battleSize, values.points);
};

/** Checks a form edit against `prevArmy` (for 11th detachment over-budget edits). */
export const getArmyEditFormError = (
  prevArmy: Pick<
    Army,
    'edition' | 'faction' | 'subFaction' | 'detachment' | 'detachments' | 'battleSize' | 'points'
  >,
  values: ArmyFormValues
): string | null => {
  const isEleventh = prevArmy.edition === '11th';
  return getArmyFormError({
    ...values,
    edition: prevArmy.edition,
    previousDetachments: isEleventh
      ? {
          detachments: prevArmy.detachments ?? (prevArmy.detachment ? [prevArmy.detachment] : []),
          battleSize: prevArmy.battleSize,
          points: prevArmy.points,
        }
      : undefined,
    previousDetachmentMeta:
      values.previousDetachmentMeta ??
      (isEleventh
        ? getDetachmentMetaList(prevArmy.faction, prevArmy.subFaction, '11th')
        : undefined),
  });
};
