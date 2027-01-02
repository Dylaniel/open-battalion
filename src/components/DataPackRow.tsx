import type { ArmyEdition } from '../types/army';
import type { DataPackSummary } from '../types/dataPack';
import ActionButton from './ActionButton';

interface DataPackRowProps {
  edition: ArmyEdition;
  summary: DataPackSummary;
  disabled: boolean;
  onClear: (edition: ArmyEdition) => void;
}

const formatCount = (n: number, singular: string): string =>
  `${n} ${n === 1 ? singular : `${singular}s`}`;

const formatPackLine = (summary: DataPackSummary): string => {
  if (!summary.installed) return 'Not installed';
  const name = summary.label ?? 'Installed';
  return `${name} (${formatCount(summary.unitCount, 'unit')}, ${formatCount(summary.detachmentCount, 'detachment')})`;
};

/** Compact status row for one edition's optional browser-local Data Pack. */
export default function DataPackRow({ edition, summary, disabled, onClear }: DataPackRowProps) {
  const label = edition === '10th' ? '10th Ed' : '11th Ed';
  return (
    <li className="flex items-center justify-between gap-2 rounded-control border border-of-border bg-of-inset px-3 py-2 text-sm dark:border-of-border-dark dark:bg-of-inset-dark">
      <div className="min-w-0">
        <span className="font-semibold text-of-ink dark:text-of-ink-dark">{label}:</span>{' '}
        <span className="text-of-muted dark:text-of-muted-dark">{formatPackLine(summary)}</span>
      </div>
      {summary.installed && (
        <ActionButton
          size="sm"
          variant="danger"
          disabled={disabled}
          onClick={() => onClear(edition)}
        >
          Clear
        </ActionButton>
      )}
    </li>
  );
}
