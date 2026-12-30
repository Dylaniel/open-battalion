interface ArmyNoticeProps {
  message: string | null;
  onDismiss: () => void;
}

/**
 * What a change to the army did besides what was asked (the Warlord mark moved). The `status`
 * region stays mounted so screen readers announce it, and sticks below the top bar so it is seen
 * from deep in the unit picker.
 */
export default function ArmyNotice({ message, onDismiss }: ArmyNoticeProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={
        message === null
          ? 'sr-only'
          : 'sticky top-of-topbar z-50 mx-4 mb-3 flex items-start justify-between gap-2 rounded-card border border-of-border-strong bg-of-inset px-3 py-2 text-sm text-of-ink shadow-card dark:border-of-border-strong-dark dark:bg-of-inset-dark dark:text-of-ink-dark dark:shadow-card-dark'
      }
    >
      {message !== null && (
        <>
          <span className="min-w-0 flex-1 break-words">{message}</span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss message"
            className="shrink-0 px-1 font-bold leading-none hover:opacity-75"
          >
            ×
          </button>
        </>
      )}
    </div>
  );
}
