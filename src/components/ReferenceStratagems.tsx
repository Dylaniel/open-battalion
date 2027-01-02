import type { StratagemEntry, StratagemTurn } from '../types/reference';
import ReferenceExtras from './ReferenceExtras';

const TURN_LABELS: Record<StratagemTurn, string> = {
  yours: 'Your turn',
  enemy: 'Enemy turn',
  either: 'Either turn',
};

interface ReferenceStratagemsProps {
  entries: StratagemEntry[];
  /** Adds a label saying whose turn each one is used in. */
  showTurn?: boolean;
  /** Adds a phase tag when restricted (also shown automatically when timing is blank). */
  showPhases?: boolean;
}

/** Stratagems: name and CP cost, then when and what. */
export default function ReferenceStratagems({
  entries,
  showTurn = false,
  showPhases = false,
}: ReferenceStratagemsProps) {
  return (
    <>
      {entries.map((entry) => {
        const timing = entry.timing.trim();
        const body = entry.body.trim();
        const showPhaseTag =
          showTurn &&
          entry.phases !== 'Any' &&
          entry.phases.length > 0 &&
          (showPhases || timing === '');
        return (
          <div key={entry.id}>
            <p className="flex items-start justify-between gap-2">
              <strong className="min-w-0 uppercase">{entry.heading}</strong>
              <span className="shrink-0 font-semibold">
                {entry.cpCost === null ? '— CP' : `${entry.cpCost} CP`}
              </span>
            </p>
            {showTurn && (
              <div className="my-0.5 flex flex-wrap items-center gap-1.5">
                <span className="inline-block rounded border border-of-border bg-of-inset px-1.5 py-0.5 text-[10px] font-bold uppercase text-of-muted dark:border-of-border-dark dark:bg-of-inset-dark dark:text-of-muted-dark">
                  {TURN_LABELS[entry.turn]}
                </span>
                {showPhaseTag && entry.phases !== 'Any' && (
                  <span className="inline-block rounded border border-of-border bg-of-inset px-1.5 py-0.5 text-[10px] font-semibold uppercase text-of-muted dark:border-of-border-dark dark:bg-of-inset-dark dark:text-of-muted-dark">
                    {entry.phases.join(' / ')}
                  </span>
                )}
              </div>
            )}
            {timing !== '' && <p className="italic">{entry.timing}</p>}
            {body !== '' && <p>{entry.body}</p>}
            <ReferenceExtras entry={entry} />
          </div>
        );
      })}
    </>
  );
}
