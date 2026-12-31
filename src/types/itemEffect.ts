// What an item changes on the model that holds it (tasks 21.98 and 21.35). `ItemEffect` is the
// data's shape; the others are what `src/utils/itemEffects.ts` draws from it.
import type { Unit, UnitStats } from './army';

/** The change one item makes, on a model group or, for unit-level gear, on the unit. */
export interface ItemEffect {
  /** The datasheet ability's name. */
  name: string;
  /** Characteristics the item replaces, applied first. */
  set?: Partial<
    Pick<UnitStats, 'movement' | 'save' | 'wounds' | 'leadership' | 'invulnerableSave'>
  >;
  /** Added once per copy a model holds; a better Leadership is negative. */
  add?: Partial<Record<'toughness' | 'wounds' | 'objectiveControl' | 'leadership', number>>;
  /** The options that give the item. Absent: every model of the group holds it. */
  optionIds?: string[];
  /** Every statline, extra statlines included, while any holder is there. */
  wholeUnit?: true;
  /** The invulnerable save holds only against these attacks. */
  against?: 'ranged';
  /** A condition of play: it is told, and never changes a number. */
  when?: 'leading' | 'objective';
  /** With `wholeUnit` only: this group's statline already counts it. */
  inStatline?: true;
}

/** One characteristic in a note: the holder's value, or with `each` the amount per copy. */
export interface ItemNoteValue {
  stat: keyof UnitStats;
  value: string;
  each?: true;
}

/** A line under one statline for an item that doesn't change its numbers. */
export interface ItemNote {
  name: string;
  /** In statline order. */
  values: ItemNoteValue[];
  /** Copies of the item held; 0 on a statline with no models. */
  held: number;
  /** Every model of the statline holds it, so no count is shown. */
  all?: true;
  wholeUnit?: true;
  against?: 'ranged';
  when?: 'leading' | 'objective';
}

/**
 * A unit as its held items make it. The last three are keyed by statline (a model type's id, or
 * an extra statline's name); a statline with nothing to say has no key.
 */
export interface ItemDrawing {
  /** For drawing only, never for state. The unit itself when no number changes. */
  unit: Unit;
  notes: Record<string, ItemNote[]>;
  /** Marked characteristics that differ from the datasheet's (the invulnerable save is not marked). */
  changed: Record<string, (keyof UnitStats)[]>;
  /** The items that changed them. */
  changedBy: Record<string, string[]>;
}
