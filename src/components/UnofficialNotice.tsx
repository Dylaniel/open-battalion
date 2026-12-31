interface UnofficialNoticeProps {
  /** Compact muted line for inline placement (e.g. army list footer); card copy uses regular sizing. */
  compact?: boolean;
  className?: string;
}

export default function UnofficialNotice({
  compact = false,
  className = '',
}: UnofficialNoticeProps) {
  const textCls = compact
    ? 'text-xs leading-relaxed text-of-subtle dark:text-of-subtle-dark text-center'
    : 'text-sm leading-relaxed text-of-muted dark:text-of-muted-dark';
  return (
    <p className={`${textCls} ${className}`.trim()}>
      OpenBattalion is an unofficial, fan-made tabletop wargaming army builder. Not affiliated with
      or endorsed by Games Workshop.
    </p>
  );
}
