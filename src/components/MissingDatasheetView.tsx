import React from 'react';
import ActionButton from './ActionButton';
import SurfaceCard from './SurfaceCard';

interface MissingDatasheetViewProps {
  name: string;
  onBack: () => void;
}

/** Fallback view shown when a stored unit's datasheet could not be found in current data. */
export default function MissingDatasheetView({ name, onBack }: MissingDatasheetViewProps) {
  return (
    <div className="px-4 py-3 space-y-4">
      <ActionButton variant="secondary" size="sm" onClick={onBack}>
        Back to Roster
      </ActionButton>
      <SurfaceCard>
        <div role="status" className="text-sm text-of-ink dark:text-of-ink-dark">
          <p className="font-bold mb-2">{name}</p>
          <p className="text-of-muted dark:text-of-muted-dark">
            Datasheet unavailable; not counted in points. This unit&apos;s datasheet could not be
            found in the current data, so its stats and composition can&apos;t be shown. Your
            choices for it are kept. If the data failed to load, reload the page to try again.
          </p>
        </div>
      </SurfaceCard>
    </div>
  );
}
