'use client';

import { useId } from 'react';
import type { PortGap, PortPlan } from '../utils/portToEleventh';
import { formatRosterName } from '../utils/rosterLoader';

interface PortUnitStepProps {
  plan: PortPlan;
  variantChoices: Readonly<Record<string, string>>;
  onSelectVariant: (sourceUnitId: string, candidateId: string) => void;
}

const CARD_CLASS =
  'rounded-control border border-of-border bg-of-inset px-3 py-2 dark:border-of-border-dark dark:bg-of-inset-dark';
const HEADING_CLASS =
  'mb-1.5 text-xs font-bold uppercase tracking-wide text-of-muted dark:text-of-muted-dark';

const gapToneClass = (severity: PortGap['severity']): string =>
  severity === 'action-needed'
    ? 'text-of-danger-ink dark:text-of-danger-ink-dark'
    : severity === 'warning'
      ? 'text-of-warning-ink dark:text-of-warning-ink-dark'
      : 'text-of-muted dark:text-of-muted-dark';

function GapList({ gaps, emptyText }: { gaps: readonly PortGap[]; emptyText: string }) {
  if (gaps.length === 0) {
    return <p className="text-xs text-of-subtle dark:text-of-subtle-dark">{emptyText}</p>;
  }
  return (
    <ul className="space-y-1">
      {gaps.map((gap, index) => (
        <li
          key={`${gap.category}-${gap.unitId ?? index}-${index}`}
          className={`text-xs ${gapToneClass(gap.severity)}`}
        >
          {gap.message}
        </li>
      ))}
    </ul>
  );
}

/** Gap categories 2 (datasheets), 3 (wargear/size/points), and 4 (11th-edition rules). */
export default function PortUnitStep({ plan, variantChoices, onSelectVariant }: PortUnitStepProps) {
  const idPrefix = useId();
  const splitMappings = plan.unitMappings.filter((m) => m.matchKind === 'split');
  const renamedMappings = plan.unitMappings.filter((m) => m.matchKind === 'renamed');
  const removedMappings = plan.unitMappings.filter((m) => m.matchKind === 'removed');
  const targetLabel = plan.factionMapping.mapped
    ? formatRosterName({
        edition: '11th',
        roster: plan.factionMapping.targetSubFaction ?? plan.factionMapping.targetFaction,
      })
    : '11th Edition';

  return (
    <div className="space-y-3">
      <section className={CARD_CLASS}>
        <h4 className={HEADING_CLASS}>2. Datasheets</h4>
        {splitMappings.length === 0 &&
          renamedMappings.length === 0 &&
          removedMappings.length === 0 && (
            <p className="text-xs text-of-subtle dark:text-of-subtle-dark">
              All units matched {targetLabel} directly.
            </p>
          )}
        {splitMappings.length > 0 && (
          <div className="mb-2 space-y-2">
            {splitMappings.map((mapping) => {
              const groupId = `${idPrefix}-split-${mapping.sourceUnit.id}`;
              const selectedId = variantChoices[mapping.sourceUnit.id] ?? '';
              return (
                <fieldset
                  key={mapping.sourceUnit.id}
                  className="rounded-control border border-of-border-strong p-2 dark:border-of-border-strong-dark"
                >
                  <legend className="px-1 text-xs font-semibold text-of-ink dark:text-of-ink-dark">
                    {mapping.sourceUnit.name} (pick 11th variant)
                  </legend>
                  <div className="mt-1 space-y-1">
                    {mapping.candidates.map((candidate) => {
                      const draft = mapping.candidateDrafts[candidate.id];
                      const optionId = `${groupId}-${candidate.id}`;
                      return (
                        <label
                          key={candidate.id}
                          htmlFor={optionId}
                          className="flex cursor-pointer items-center justify-between gap-2 text-xs text-of-ink dark:text-of-ink-dark"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              id={optionId}
                              type="radio"
                              name={groupId}
                              value={candidate.id}
                              checked={selectedId === candidate.id}
                              onChange={() => onSelectVariant(mapping.sourceUnit.id, candidate.id)}
                              className="accent-of-primary dark:accent-of-primary-dark"
                            />
                            <span className="break-words">{candidate.name}</span>
                          </span>
                          {draft !== undefined && (
                            <span className="shrink-0 font-semibold text-of-muted dark:text-of-muted-dark">
                              {draft.targetPoints} pts
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}
          </div>
        )}
        {(renamedMappings.length > 0 || removedMappings.length > 0) && (
          <GapList
            gaps={plan.gaps.datasheet.filter((g) => g.severity !== 'action-needed')}
            emptyText=""
          />
        )}
      </section>

      <section className={CARD_CLASS}>
        <h4 className={HEADING_CLASS}>3. Wargear, Squad Size &amp; Points</h4>
        <GapList
          gaps={plan.gaps.wargear}
          emptyText="No squad-size, wargear, or points deltas detected."
        />
      </section>

      <section className={CARD_CLASS}>
        <h4 className={HEADING_CLASS}>4. 11th-Edition Requirements</h4>
        <GapList
          gaps={plan.gaps['eleventh-rules']}
          emptyText="No extra 11th-edition requirements flagged."
        />
      </section>
    </div>
  );
}
