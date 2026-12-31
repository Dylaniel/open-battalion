import React from 'react';
import { ModelGroup, PickChanges, Unit } from '../types/army';
import { hasInvulnerableSave } from '../utils/characteristics';
import { formatStatsCardKeywords } from '../utils/crucibleView';
import { drawItemEffects, itemNoteLine } from '../utils/itemEffects';
import { getStatlines } from '../utils/resolveUnit';
import { unitNumberLabels } from '../utils/unitNumbers';
import StatGrid from './StatGrid';
import SurfaceCard from './SurfaceCard';
import WeaponRows from './WeaponRows';

interface UnitStatsCardProps {
  unit: Unit;
  modelGroups: Record<string, ModelGroup> | null;
  /** The shown name per type id (`getTypeLabels`, built once by `UnitDetailTab`). */
  typeLabels: Record<string, string>;
  /** Held-pick changes for [Crucible] units (`describePickChanges` on the raw unit). */
  changes?: PickChanges;
}

export default function UnitStatsCard({
  unit,
  modelGroups,
  typeLabels,
  changes,
}: UnitStatsCardProps) {
  // The statlines as the held items make them; the drawn unit goes nowhere else.
  const items = drawItemEffects(unit);
  // One statline per model type (`getStatlines`).
  const statlines = modelGroups ? getStatlines(items.unit, typeLabels) : [];
  const showInvulnerable = hasInvulnerableSave(items.unit);
  const changedOn = (key: string) => [
    ...(changes?.characteristics ?? []),
    ...(items.changed[key] ?? []),
  ];
  const notesOn = (key: string) => items.notes[key]?.map(itemNoteLine);
  const changedBy = Array.from(
    new Set([
      ...(changes && changes.characteristics.length > 0 ? changes.changedBy : []),
      ...Object.values(items.changedBy).flat(),
    ])
  );
  const keywordLine = changes
    ? formatStatsCardKeywords(changes.keywordsGained, changes.keywordsLost)
    : null;
  const isCrucible = unit.crucible === true && unit.missingDatasheet !== true;
  const hasWeapons = Boolean(unit.weapons && unit.weapons.length > 0);
  const numbers = unitNumberLabels(unit);

  return (
    <SurfaceCard>
      <h2 className="mb-3 text-xl font-bold uppercase text-of-ink dark:text-of-ink-dark">
        {unit.name}
      </h2>

      {/* Stat Block */}
      <div className="mb-4">
        <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-of-muted dark:text-of-muted-dark">
          Stats
        </h4>

        {modelGroups ? (
          <div className="space-y-2">
            {statlines.map(({ key, label, stats }) => (
              <StatGrid
                key={key}
                label={label}
                stats={stats}
                showInvulnerable={showInvulnerable}
                changed={changedOn(key)}
                notes={notesOn(key)}
              />
            ))}
          </div>
        ) : (
          <StatGrid
            stats={unit.stats}
            showInvulnerable={showInvulnerable}
            changed={changes?.characteristics}
          />
        )}

        {/* Statlines of no model of the unit (a pilot), each with its own weapons */}
        {items.unit.extraProfiles?.map((profile) => (
          <div key={profile.name} className="mt-2 space-y-1">
            <StatGrid
              label={profile.name}
              stats={profile.stats}
              showInvulnerable={showInvulnerable}
              changed={items.changed[profile.name]}
              notes={notesOn(profile.name)}
            />
            {profile.weapons && <WeaponRows weapons={profile.weapons} />}
          </div>
        ))}

        {numbers.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-x-3 text-xs font-bold text-of-muted dark:text-of-muted-dark">
            {numbers.map((number) => (
              <span key={number}>{number}</span>
            ))}
          </p>
        )}

        {changedBy.length > 0 && (
          <p className="mt-2 break-words text-xs text-of-primary dark:text-of-primary-dark">
            * Changed by {changedBy.join(', ')}.
          </p>
        )}
        {keywordLine !== null && (
          <p className="mt-1 text-xs text-of-ink dark:text-of-ink-dark">{keywordLine}</p>
        )}
      </div>

      {/* Weapons */}
      {(hasWeapons || isCrucible) && (
        <div>
          <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-of-muted dark:text-of-muted-dark">
            Weapons
          </h4>
          {hasWeapons ? (
            <WeaponRows weapons={unit.weapons} />
          ) : (
            <p className="text-sm text-of-muted dark:text-of-muted-dark">No weapons chosen yet.</p>
          )}
        </div>
      )}
    </SurfaceCard>
  );
}
