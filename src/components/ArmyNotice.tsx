interface ArmyNoticeProps {
  message: string | null;
  onDismiss: () => void;
  /** On a screen with no top bar (the army list): sticks at the very top. */
  noTopBar?: boolean;
}

/**
 * What a change to the army did besides what was asked (the Warlord mark moved, units took their
 * new roster's version). The `status` region stays mounted so screen readers announce it, and
 * sticks below the top bar so it is seen from deep in the unit picker. A message may hold several
 * lines; a long one scrolls inside itself.
 */
export default function ArmyNotice({ message, onDismiss, noTopBar }: ArmyNoticeProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={
        message === null
          ? 'sr-only'
          : `sticky ${noTopBar ? 'top-0 mt-3' : 'top-of-topbar'} z-50 mx-4 mb-3 flex items-start justify-between gap-2 rounded-card border border-of-border-strong bg-of-inset px-3 py-2 text-sm text-of-ink shadow-card dark:border-of-border-strong-dark dark:bg-of-inset-dark dark:text-of-ink-dark dark:shadow-card-dark`
      }
    >
      {message !== null && (
        <>
          <span className="max-h-[40dvh] min-w-0 flex-1 overflow-y-auto whitespace-pre-line break-words">
            {message}
          </span>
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
