import type { Unit } from '../types/army';

interface UnitUnresolvedNoteProps {
  unit: Pick<Unit, 'unresolvedAbilities' | 'unresolvedKeywords' | 'unresolvedFactionKeywords'>;
}

/**
 * Subtle non-blocking note on datasheet cards when 11th source data left any ability, keyword,
 * or faction keyword unresolved. Renders nothing when all lists are absent or empty.
 */
export default function UnitUnresolvedNote({ unit }: UnitUnresolvedNoteProps) {
  const parts: string[] = [];
  if (Array.isArray(unit.unresolvedAbilities) && unit.unresolvedAbilities.length > 0) {
    parts.push(`abilities: ${unit.unresolvedAbilities.join(', ')}`);
  }
  if (Array.isArray(unit.unresolvedKeywords) && unit.unresolvedKeywords.length > 0) {
    parts.push(`keywords: ${unit.unresolvedKeywords.join(', ')}`);
  }
  if (Array.isArray(unit.unresolvedFactionKeywords) && unit.unresolvedFactionKeywords.length > 0) {
    parts.push(`faction keywords: ${unit.unresolvedFactionKeywords.join(', ')}`);
  }
  if (parts.length === 0) return null;
  return (
    <p
      role="status"
      className="rounded-control border border-of-border bg-of-inset px-3 py-2 text-xs text-of-muted dark:border-of-border-dark dark:bg-of-inset-dark dark:text-of-muted-dark"
    >
      Some source details are unresolved ({parts.join('; ')}).
    </p>
  );
}
