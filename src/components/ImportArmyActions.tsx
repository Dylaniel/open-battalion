'use client';

import ActionButton from './ActionButton';

interface ImportArmyActionsProps {
  disabled: boolean;
  importing: boolean;
  importLabel: string;
  showPortOption: boolean;
  onImport: () => void;
  onPort: () => void;
}

/** Action buttons for `ImportArmyPanel`, keeping the panel within the component line cap. */
export default function ImportArmyActions({
  disabled,
  importing,
  importLabel,
  showPortOption,
  onImport,
  onPort,
}: ImportArmyActionsProps) {
  return (
    <div className="space-y-2">
      {showPortOption && (
        <ActionButton type="button" variant="create" fullWidth onClick={onPort} disabled={disabled}>
          {importing ? 'Loading…' : 'Port to 11th (without saving 10th)'}
        </ActionButton>
      )}
      <ActionButton
        type="button"
        variant="primary"
        fullWidth
        onClick={onImport}
        disabled={disabled}
      >
        {importing ? 'Importing…' : importLabel}
      </ActionButton>
    </div>
  );
}
