import type { DetachmentMeta } from '../types/army';
import ActionButton from './ActionButton';

const BADGE_BASE = 'inline-block rounded-control border px-1.5 py-0.5 text-[10px] font-semibold';
export const DP_BADGE_CLASS = `${BADGE_BASE} border-of-points-border bg-of-points-bg text-of-points-ink dark:border-of-points-border-dark dark:bg-of-points-bg-dark dark:text-of-points-ink-dark`;
export const DP_OVER_BADGE_CLASS = `${BADGE_BASE} border-of-danger-border bg-of-danger-bg text-of-danger-ink dark:border-of-danger-border-dark dark:bg-of-danger-bg-dark dark:text-of-danger-ink-dark`;
const DISPOSITION_BADGE = `${BADGE_BASE} border-of-border-strong bg-of-inset text-of-muted dark:border-of-border-strong-dark dark:bg-of-inset-dark dark:text-of-muted-dark`;
const UNIQUE_BADGE = `${BADGE_BASE} border-of-warning-border bg-of-warning-bg text-of-warning-ink dark:border-of-warning-border-dark dark:bg-of-warning-bg-dark dark:text-of-warning-ink-dark`;
const CARD_ROW =
  'rounded-control border border-of-border bg-of-inset p-2 dark:border-of-border-dark dark:bg-of-inset-dark';

interface DetachmentRowProps {
  name: string;
  meta?: DetachmentMeta;
  actionLabel: 'Add' | 'Remove';
  ariaLabel: string;
  variant: 'create' | 'secondary';
  disabled?: boolean;
  reason?: string | null;
  reasonId?: string;
  onAction: () => void;
}

/** One selected or candidate 11th-edition detachment row with DP, disposition and UNIQUE badges. */
export default function DetachmentRow({
  name,
  meta,
  actionLabel,
  ariaLabel,
  variant,
  disabled = false,
  reason = null,
  reasonId,
  onAction,
}: DetachmentRowProps) {
  return (
    <li className={CARD_ROW}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="break-words text-sm font-semibold text-of-ink dark:text-of-ink-dark">
            {name}
          </div>
          {meta && (
            <div className="flex flex-wrap gap-1">
              <span className={DP_BADGE_CLASS}>{meta.dpCost} DP</span>
              {meta.forceDispositions.map((disp) => (
                <span key={disp} className={DISPOSITION_BADGE}>
                  {disp}
                </span>
              ))}
              {meta.uniqueTags.map((tag) => (
                <span key={tag} className={UNIQUE_BADGE}>
                  UNIQUE: {tag}
                </span>
              ))}
            </div>
          )}
          {disabled && reason !== null && (
            <p id={reasonId} className="text-xs text-of-muted dark:text-of-muted-dark">
              {reason}
            </p>
          )}
        </div>
        <ActionButton
          size="sm"
          variant={variant}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-describedby={disabled && reason !== null ? reasonId : undefined}
          title={reason ?? undefined}
          onClick={onAction}
        >
          {actionLabel}
        </ActionButton>
      </div>
    </li>
  );
}
