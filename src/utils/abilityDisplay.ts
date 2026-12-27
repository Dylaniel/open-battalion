/**
 * How a unit rule is shown. Pure: no I/O, no React.
 *
 * The private full library gives every rule its text; the public prose-free data gives a bare
 * name or `{ name, phase }`. `abilityParts` reads either, so a view prints `Name: text` only when
 * there is text and never invents filler for a rule without it.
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
