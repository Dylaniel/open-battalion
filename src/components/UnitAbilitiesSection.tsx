import React, { useState } from 'react';
import type { Ability, Unit } from '../types/army';
import { abilityParts, groupAbilitiesByChoice } from '../utils/abilityDisplay';
import AccordionCard from './AccordionCard';

interface UnitAbilitiesSectionProps {
  abilities: Unit['abilities'];
}

function AbilityItem({ ability }: { ability: string | Ability }) {
  const { name, description } = abilityParts(ability);
  return description === undefined ? (
    <li className="text-of-ink dark:text-of-ink-dark">{name}</li>
  ) : (
    <li>
      <span className="font-bold text-of-ink dark:text-of-ink-dark">{name}:</span> {description}
    </li>
  );
}

export default function UnitAbilitiesSection({ abilities }: UnitAbilitiesSectionProps) {
  const [isAbilitiesOpen, setIsAbilitiesOpen] = useState(true);
  const grouped = groupAbilitiesByChoice(abilities);

  return (
    <AccordionCard
      title="Abilities"
      open={isAbilitiesOpen}
      onToggle={() => setIsAbilitiesOpen(!isAbilitiesOpen)}
    >
      <div className="space-y-2.5 rounded-control border border-of-border bg-of-inset p-3 dark:border-of-border-dark dark:bg-of-inset-dark">
        {grouped.map((entry, idx) =>
          entry.kind === 'group' ? (
            <div
              key={`group-${entry.group}-${idx}`}
              className="space-y-1.5 rounded-control border border-of-border bg-of-surface/60 p-2.5 dark:border-of-border-dark dark:bg-of-surface-dark/60"
            >
              <p className="text-xs font-bold uppercase tracking-wide text-of-ink dark:text-of-ink-dark">
                {entry.group} (choose one)
              </p>
              <ul className="list-inside list-disc space-y-1.5 text-sm text-of-muted dark:text-of-muted-dark">
                {entry.abilities.map((ability, aIdx) => (
                  <AbilityItem key={aIdx} ability={ability} />
                ))}
              </ul>
            </div>
          ) : (
            <ul
              key={`single-${idx}`}
              className="list-inside list-disc text-sm text-of-muted dark:text-of-muted-dark"
            >
              <AbilityItem ability={entry.ability} />
            </ul>
          )
        )}
      </div>
    </AccordionCard>
  );
}
