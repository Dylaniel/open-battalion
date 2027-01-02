'use client';

import type { BattleSize } from '../types/army';
import type { PortGap, PortPlan } from '../utils/portToEleventh';
import { formatFactionLabel } from '../utils/subFactions';
import BattleSizePicker from './BattleSizePicker';
import DetachmentPicker from './DetachmentPicker';

interface PortDetachmentStepProps {
  plan: PortPlan;
  battleSize: BattleSize;
  points: number;
  previewTotal: number;
  detachments: string[];
  onBattleSizeChange: (nextSize: BattleSize, nextPointsText?: string) => void;
  onDetachmentsChange: (next: string[]) => void;
}

const SECTION_CLASS =
  'rounded-control border border-of-border bg-of-inset px-3 py-2 dark:border-of-border-dark dark:bg-of-inset-dark';
const HEADING_CLASS =
  'mb-1.5 text-xs font-bold uppercase tracking-wide text-of-muted dark:text-of-muted-dark';

const gapToneClass = (severity: PortGap['severity']): string =>
  severity === 'action-needed'
    ? 'text-of-danger-ink dark:text-of-danger-ink-dark'
    : severity === 'warning'
      ? 'text-of-warning-ink dark:text-of-warning-ink-dark'
      : 'text-of-muted dark:text-of-muted-dark';

/** Port modal summary header and gap category 1 (battle size & 11th detachments). */
export default function PortDetachmentStep({
  plan,
  battleSize,
  points,
  previewTotal,
  detachments,
  onBattleSizeChange,
  onDetachmentsChange,
}: PortDetachmentStepProps) {
  const targetFactionText = plan.factionMapping.mapped
    ? formatFactionLabel({
        edition: '11th',
        faction: plan.factionMapping.targetFaction,
        subFaction: plan.factionMapping.targetSubFaction,
      })
    : 'Unmapped faction';

  return (
    <>
      <div className={SECTION_CLASS}>
        <div className="text-xs text-of-muted dark:text-of-muted-dark">
          {formatFactionLabel(plan.sourceArmy)} →{' '}
          <strong className="text-of-ink dark:text-of-ink-dark">{targetFactionText}</strong>
        </div>
        <div className="mt-1 text-xs font-semibold text-of-ink dark:text-of-ink-dark">
          Points: {plan.sourceTotalPoints} → {previewTotal} / {points} pts
        </div>
      </div>
      <section className={SECTION_CLASS}>
        <h4 className={HEADING_CLASS}>1. Battle Size &amp; Detachments</h4>
        {plan.gaps.detachment.length > 0 && (
          <ul className="mb-2 space-y-1">
            {plan.gaps.detachment.map((gap, index) => (
              <li
                key={`${gap.category}-${gap.unitId ?? index}-${index}`}
                className={`text-xs ${gapToneClass(gap.severity)}`}
              >
                {gap.message}
              </li>
            ))}
          </ul>
        )}
        <BattleSizePicker value={battleSize} onSelect={onBattleSizeChange} />
        <DetachmentPicker
          faction={plan.factionMapping.targetFaction}
          selected={detachments}
          options={plan.offeredDetachments}
          metaList={plan.detachmentMetaList}
          battleSize={battleSize}
          points={points}
          onChange={onDetachmentsChange}
        />
      </section>
    </>
  );
}
