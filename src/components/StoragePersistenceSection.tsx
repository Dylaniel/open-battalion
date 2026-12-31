import type { StoragePersistenceStatus } from '../utils/persistentStorage';
import SurfaceCard from './SurfaceCard';

interface StoragePersistenceSectionProps {
  status: StoragePersistenceStatus;
}

const STATUS_DISPLAY: Record<StoragePersistenceStatus, { label: string; className: string }> = {
  granted: {
    label: 'Protected',
    className:
      'border-of-create-border bg-of-create text-of-create-ink dark:border-of-create-border-dark dark:bg-of-create-dark dark:text-of-create-ink-dark',
  },
  denied: {
    label: 'Not protected',
    className:
      'border-of-warning-border bg-of-warning-bg text-of-warning-ink dark:border-of-warning-border-dark dark:bg-of-warning-bg-dark dark:text-of-warning-ink-dark',
  },
  unsupported: {
    label: 'Not supported in this browser',
    className:
      'border-of-border bg-of-inset text-of-muted dark:border-of-border-dark dark:bg-of-inset-dark dark:text-of-muted-dark',
  },
  unknown: {
    label: 'Checking…',
    className:
      'border-of-border bg-of-inset text-of-muted dark:border-of-border-dark dark:bg-of-inset-dark dark:text-of-muted-dark',
  },
};

/** Profile tab card reporting whether the browser granted persistent storage protection. */
export default function StoragePersistenceSection({ status }: StoragePersistenceSectionProps) {
  const { label, className } = STATUS_DISPLAY[status];

  return (
    <SurfaceCard className="mb-6">
      <h3 className="text-lg font-semibold mb-3 text-of-ink dark:text-of-ink-dark">
        Storage Protection
      </h3>
      <div className="mb-3">
        <span
          role="status"
          className={`inline-block rounded-control border px-2.5 py-1 text-xs font-semibold ${className}`}
        >
          {label}
        </span>
      </div>
      <p className="text-sm text-of-muted dark:text-of-muted-dark">
        When storage is not protected, some browsers (such as Safari) can clear site data after
        about a week without a visit. Save a regular backup with{' '}
        <strong className="text-of-ink dark:text-of-ink-dark">Export All Armies</strong> above.
      </p>
    </SurfaceCard>
  );
}
