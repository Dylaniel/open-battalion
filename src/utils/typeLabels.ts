import type { Unit } from '@/types/army';
import { getModelTypes } from './modelTypes';

/**
 * The names the unit screen shows for a unit's model types (task 8.04), by type id. A type shows
 * its `typeName`; when two types of one unit share a name (Indomitor Kill Team [Legends] has two
 * "Kill Team Heavy Intercessor" types, one with jump packs), the second and later get
 * " (2)", " (3)" so the blocks and statlines can be told apart. Pure, no React.
 */
export const getTypeLabels = (unit: Pick<Unit, 'modelGroups'>): Record<string, string> => {
  const labels: Record<string, string> = {};
  const seen = new Map<string, number>();
  const used = new Set<string>();
  for (const type of getModelTypes(unit)) {
    let n = (seen.get(type.name) ?? 0) + 1;
    let label = n === 1 ? type.name : `${type.name} (${n})`;
    // A real name that already ends like a suffix ("Squad (2)") must not collide either.
    while (used.has(label)) {
      n += 1;
      label = `${type.name} (${n})`;
    }
    seen.set(type.name, n);
    used.add(label);
    labels[type.id] = label;
  }
  return labels;
};

/**
 * Formats a count and singular noun naturally: `"1 Grenadier"`, `"2 Grenadiers"`, `"2× Guardsman"`
 * when a simple plural suffix would be awkward. Used by effect hints and blocking reasons.
 */
export const formatCountName = (count: number, name: string): string => {
  const n = Math.abs(count);
  if (n === 1) return `1 ${name}`;
  if (/(?:[sxzo]|ch|sh|f|fe|y)$/i.test(name)) return `${n}× ${name}`;
  if (/man$/i.test(name)) return `${n} ${name.slice(0, -3)}men`;
  if (/[a-z]$/i.test(name)) return `${n} ${name}s`;
  return `${n}× ${name}`;
};
