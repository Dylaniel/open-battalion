import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { NOTHING_REMOVED } from '../utils/unitTypeWargear';
import type { RemovedPicks } from '../utils/unitTypeWargear';

/**
 * What the unit screen's "Removed" line tells: what the last click that took something away took.
 * `listVersion` changes when the stored list is put back (a refused save) or replaced (another
 * tab wrote); the line is then cleared, because it may name what is back.
 */
export function useRemovedPicks(
  listVersion: string
): [RemovedPicks, Dispatch<SetStateAction<RemovedPicks>>] {
  const [removed, setRemoved] = useState<RemovedPicks>(NOTHING_REMOVED);
  // Adjusted during render, so the old line is never drawn over the new list.
  const [lastVersion, setLastVersion] = useState(listVersion);
  if (lastVersion !== listVersion) {
    setLastVersion(listVersion);
    setRemoved(NOTHING_REMOVED);
  }
  return [removed, setRemoved];
}
