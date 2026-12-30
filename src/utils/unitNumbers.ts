/**
 * The numbers shown in place of a datasheet's Transport and Orders boxes: a labelled number, and
 * nothing about who may embark or be ordered (owner, 2026-12-29). Pure: no I/O, no React. Nothing
 * here is stored or exported: the numbers come from the datasheet, the pick from the stored unit.
 */
import type { Unit } from '../types/army';
import { abilityParts } from './abilityDisplay';

type Carrier = Pick<
  Unit,
  'transportCapacity' | 'transportCapacityWith' | 'transportCountsUnits' | 'wargear'
>;

/** The capacity with the unit's current picks; undefined for a unit that is no transport. */
export const transportCapacityOf = (unit: Carrier): number | undefined => {
  const variant = unit.transportCapacityWith;
  const held =
    variant === undefined ? 0 : (unit.wargear?.[variant.modelGroupId]?.[variant.optionId] ?? 0);
  return variant !== undefined && held > 0 ? variant.capacity : unit.transportCapacity;
};

/**
 * The labelled numbers of the line under the statlines, none for a unit with neither. A capacity
 * counted in models is shown as spaces, since many models take more than one; one that counts whole
 * units is shown in units.
 */
export const unitNumberLabels = (unit: Carrier & Pick<Unit, 'orders'>): string[] => {
  const labels: string[] = [];
  const capacity = transportCapacityOf(unit);
  if (capacity !== undefined) {
    const noun = unit.transportCountsUnits ? 'unit' : 'space';
    labels.push(`Transport capacity: ${capacity} ${noun}${capacity === 1 ? '' : 's'}`);
  }
  if (unit.orders !== undefined) labels.push(`Orders: ${unit.orders}`);
  return labels;
};

/**
 * The abilities without the "Transport" and "Orders" lines whose number is shown instead. A
 * "Transport" ability of a unit with no capacity is a note of its own and stays.
 */
export const withoutNumberedAbilities = (
  abilities: Unit['abilities'],
  unit: Pick<Unit, 'transportCapacity' | 'orders'>
): Unit['abilities'] => {
  const hidden: string[] = [];
  if (unit.transportCapacity !== undefined) hidden.push('Transport');
  if (unit.orders !== undefined) hidden.push('Orders');
  if (hidden.length === 0) return abilities;
  return abilities.filter((ability) => !hidden.includes(abilityParts(ability).name));
};
