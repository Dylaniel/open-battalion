import React, { useState } from 'react';
import { Unit } from '../types/army';
import { abilityParts } from '../utils/abilityDisplay';
import AccordionCard from './AccordionCard';

interface UnitAbilitiesSectionProps {
  abilities: Unit['abilities'];
}

export default function UnitAbilitiesSection({ abilities }: UnitAbilitiesSectionProps) {
  const [isAbilitiesOpen, setIsAbilitiesOpen] = useState(true);

  return (
    <AccordionCard
      title="Abilities"
      open={isAbilitiesOpen}
      onToggle={() => setIsAbilitiesOpen(!isAbilitiesOpen)}
    >
      <div className="rounded-control border border-of-border bg-of-inset p-3 dark:border-of-border-dark dark:bg-of-inset-dark">
        <ul className="list-inside list-disc space-y-1.5 text-sm text-of-muted dark:text-of-muted-dark">
          {abilities.map((ability, idx) => {
            const { name, description } = abilityParts(ability);
            return description === undefined ? (
              <li key={idx} className="text-of-ink dark:text-of-ink-dark">
                {name}
              </li>
            ) : (
              <li key={idx}>
                <span className="font-bold text-of-ink dark:text-of-ink-dark">{name}:</span>{' '}
                {description}
              </li>
            );
          })}
        </ul>
      </div>
    </AccordionCard>
  );
}
