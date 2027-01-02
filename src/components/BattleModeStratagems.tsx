import type { StratagemEntry } from '../types/reference';
import ReferenceStratagems from './ReferenceStratagems';
import SurfaceCard from './SurfaceCard';

interface BattleModeStratagemsProps {
  entries: StratagemEntry[];
  /** Section heading; defaults to `'Core Stratagems'`. */
  title?: string;
  /** Shows explicit phase tags alongside the turn pill (always shown when timing is blank). */
  showPhases?: boolean;
}

/** Stratagems for the chosen phase, drawn as the Reference tab draws them. */
export default function BattleModeStratagems({
  entries,
  title = 'Core Stratagems',
  showPhases = false,
}: BattleModeStratagemsProps) {
  return (
    <SurfaceCard padding="sm">
      <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-of-ink dark:text-of-ink-dark">
        {title}
      </h3>
      <div className="space-y-3 break-words text-sm text-of-muted dark:text-of-muted-dark">
        <ReferenceStratagems entries={entries} showTurn showPhases={showPhases} />
      </div>
    </SurfaceCard>
  );
}
