/**
 * How a unit rule is shown. Pure: no I/O, no React.
 *
 * The private full library gives every rule its text; the public prose-free data gives a bare
 * name or `{ name, phase, group }`. `abilityParts` reads either, so a view prints `Name: text`
 * only when there is text and never invents filler for a rule without it.
 */
import type { Ability } from '../types/army';

export interface AbilityParts {
  name: string;
  /** The trimmed text; omitted when the rule has none or it is blank. */
  description?: string;
}

export const abilityParts = (ability: string | Ability): AbilityParts => {
  if (typeof ability === 'string') return { name: ability };
  const description = ability.description?.trim();
  return description === undefined || description === ''
    ? { name: ability.name }
    : { name: ability.name, description };
};

export const abilityGroup = (ability: string | Ability): string | undefined => {
  if (typeof ability === 'string') return undefined;
  const trimmed = ability.group?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
};

export type GroupedAbilityEntry =
  | { kind: 'single'; ability: string | Ability }
  | { kind: 'group'; group: string; abilities: (string | Ability)[] };

/**
 * Groups abilities sharing the same non-empty `group` heading at the position of their first
 * member, leaving ungrouped abilities in order.
 */
export const groupAbilitiesByChoice = (
  abilities: readonly (string | Ability)[]
): GroupedAbilityEntry[] => {
  const out: GroupedAbilityEntry[] = [];
  const byGroup = new Map<string, Extract<GroupedAbilityEntry, { kind: 'group' }>>();
  for (const ability of abilities) {
    const group = abilityGroup(ability);
    if (group === undefined) {
      out.push({ kind: 'single', ability });
      continue;
    }
    const existing = byGroup.get(group);
    if (existing !== undefined) {
      existing.abilities.push(ability);
    } else {
      const bucket: Extract<GroupedAbilityEntry, { kind: 'group' }> = {
        kind: 'group',
        group,
        abilities: [ability],
      };
      byGroup.set(group, bucket);
      out.push(bucket);
    }
  }
  return out;
};

/**
 * Deduplicates a [Crucible] option's ability line against the option's own label when the ability
 * has no description (public prose-free data). Returns `null` for an exact case-insensitive match,
 * `{ name: '(Aura)' }` for `<label> (Aura)`, and otherwise preserves the ability as-is.
 */
export const crucibleOptionAbilityLine = (
  ability: string | Ability,
  optionLabel: string
): AbilityParts | null => {
  const parts = abilityParts(ability);
  if (parts.description !== undefined) return parts;
  const normLabel = optionLabel.trim().toLowerCase();
  if (normLabel === '') return parts;
  const normName = parts.name.trim().toLowerCase();
  if (normName === normLabel) return null;
  if (normName === `${normLabel} (aura)`) return { name: '(Aura)' };
  return parts;
};
