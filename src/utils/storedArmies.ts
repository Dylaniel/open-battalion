import { Army } from '../types/army';
import { describeSectionMoves, moveArmiesToRoleSections } from './armyCategories';
import { ARMIES_SCHEMA_VERSION, ARMIES_V2_KEY } from '../types/storedArmy';
import { getEdition } from '../editions/registry';
import { formatRosterName, isKnownRoster, loadRoster } from './rosterLoader';
import type { RosterRef } from './rosterLoader';
import { describeCompositionShrinks, hydrateArmies, toStoredArmy } from './storedArmyHydration';
import type { HydrationResult, RosterLoad } from './storedArmyHydration';
import { parseStoredEnvelope } from './storedArmyShape';

export { ARMIES_V2_KEY };
/** Starts every backup key, whatever the reason for the backup; stored keys keep this name. */
export const ARMIES_BACKUP_PREFIX = 'armies-unreadable-backup';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** True when a stored entry has the minimum shape of an army (a record with a name and faction). */
const isArmyLike = (
  entry: unknown
): entry is Record<string, unknown> & { armyName: string; faction: string } =>
  isRecord(entry) && typeof entry.armyName === 'string' && typeof entry.faction === 'string';

const isUsableArmyId = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

/**
 * One id per stored entry (task 6.19b). A usable id (a non-blank string) that no earlier army
 * uses is kept exactly. Anything else (missing, not a string, blank, or already taken) becomes
 * `legacy-<index>`, or `legacy-<index>-2`, `-3`... if that is taken too. This depends only on
 * the stored text, so two tabs loading the same data agree and never rewrite each other's ids.
 * Ids that stay valid are reserved first, so a repair never takes one that a later army keeps.
 * Entries that will be dropped neither claim an id nor are given one.
 */
export const assignArmyIds = (entries: unknown[]): (string | null)[] => {
  const taken = new Set<string>();
  const keeps: boolean[] = entries.map((entry) => {
    if (!isArmyLike(entry) || !isUsableArmyId(entry.id) || taken.has(entry.id)) return false;
    taken.add(entry.id);
    return true;
  });
  return entries.map((entry, index) => {
    if (!isArmyLike(entry)) return null;
    if (keeps[index]) return entry.id as string;
    let id = `legacy-${index}`;
    for (let n = 2; taken.has(id); n++) id = `legacy-${index}-${n}`;
    taken.add(id);
    return id;
  });
};

export interface LoadOutcome {
  armies: Army[];
  /** Visible message for the user (backup made, a roster that failed, or a problem), or null. */
  notice: string | null;
  /** True when stored data could not be used or backed up: the caller must not save over it. */
  saveBlocked: boolean;
  /**
   * True only when `saveBlocked` is set because the backup a lossy load needed could not be
   * made (task 8.31): `armies` then holds what was readable, shown but never changed or saved
   * (`src/utils/readOnlyList.ts`). False for unavailable storage, newer-version data, unreadable
   * text and every other blocked load, which return an empty list as before.
   */
  readOnly: boolean;
}

const emptyOutcome = (): LoadOutcome => ({
  armies: [],
  notice: null,
  saveBlocked: false,
  readOnly: false,
});

/** "Orks", "Orks and Necrons", "Orks, Necrons and Tyranids". */
const joinNames = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The notice for rosters that failed to load, or null when none are visible/failed. */
const describeFailedRosters = (failedRosters: readonly RosterRef[]): string | null => {
  const visible = failedRosters.filter((ref) => getEdition(ref.edition).selectable);
  if (visible.length === 0) return null;
  const known = visible.filter((ref) => isKnownRoster(ref.roster, ref.edition));
  const missing = visible.filter((ref) => !isKnownRoster(ref.roster, ref.edition));
  const parts: string[] = [];
  if (known.length > 0) {
    parts.push(
      `The ${joinNames(known.map(formatRosterName))} faction data could not be loaded, so those units show as unavailable and are not counted in points. Your choices for them are kept; reload the page to try again.`
    );
  }
  if (missing.length > 0) {
    parts.push(
      `The ${joinNames(missing.map(formatRosterName))} faction data is not available, so those units show as unavailable and are not counted in points. Your choices for them are kept.`
    );
  }
  return parts.join(' ');
};

/**
 * Keeps the stored text before a load saves over it without a Warlord it held (task 21.92) or
 * with lowered model counts. The same key rules as `backUpStoredText`, with its own wording:
 * nothing was unreadable.
 */
const backUpBeforeAdjusting = (
  storage: Storage,
  source: string,
  reasonLabel: string
): { notice: string; saveBlocked: boolean } => {
  try {
    const key = writeBackup(storage, source);
    return {
      notice: `A copy of your armies as they were stored was kept under "${key}" in this browser's local storage.`,
      saveBlocked: false,
    };
  } catch (error) {
    console.error(`Could not back up stored armies before ${reasonLabel}:`, error);
    return {
      notice:
        'A backup could not be made, so your stored armies were left untouched, and nothing will be saved until you reload the page.',
      saveBlocked: true,
    };
  }
};

/**
 * The outcome when a lossy load's backup could not be made: the readable armies are returned for
 * display only. Saving stays blocked and nothing was written (task 8.31).
 */
const readOnlyOutcome = (
  armies: Army[],
  backupNotice: string,
  failedRosters: HydrationResult['failedRosters']
): LoadOutcome => ({
  ...emptyOutcome(),
  armies,
  notice: joinNotices([backupNotice, describeFailedRosters(failedRosters)]),
  saveBlocked: true,
  readOnly: true,
});

/**
 * The outcome for a lossy load whose backup could not be made. Read-only only when at least one
 * army was read: a store whose every entry was junk has nothing to show, so it is the plain
 * blocked load (no armies, `readOnly` false), as unreadable text is (task 8.32).
 */
const unbackedUpOutcome = (readable: HydrationResult, backupNotice: string): LoadOutcome =>
  readable.armies.length > 0
    ? readOnlyOutcome(readable.armies, backupNotice, readable.failedRosters)
    : { ...emptyOutcome(), notice: backupNotice, saveBlocked: true };

/** An outcome with no armies that stops the app saving, with the reason shown to the user. */
export const blockedOutcome = (notice: string): LoadOutcome => ({
  ...emptyOutcome(),
  notice,
  saveBlocked: true,
});

export const NEWER_VERSION_NOTICE =
  'Your saved armies were saved by a newer version of OpenBattalion, so this version did not open them. Nothing will be saved here, so they are not overwritten. Open the newer version to use them.';

const SAVE_FAILED_MESSAGE =
  'Your armies could not be saved to this browser (storage may be full or blocked).';

const isBackupKey = (key: string): boolean => key.startsWith(ARMIES_BACKUP_PREFIX);

/** Finds an existing backup key holding exactly this text, or null. */
const findBackupKey = (storage: Storage, text: string): string | null => {
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null && isBackupKey(key) && storage.getItem(key) === text) {
      return key;
    }
  }
  return null;
};

/** Picks a backup key that does not exist yet (timestamped, with a suffix on collision). */
const newBackupKey = (storage: Storage): string => {
  const base = `${ARMIES_BACKUP_PREFIX}-${new Date().toISOString()}`;
  let key = base;
  for (let n = 2; storage.getItem(key) !== null; n++) key = `${base}-${n}`;
  return key;
};

/**
 * Keeps only the lexicographically first backup holding `source`, removing later duplicates safely.
 * Because concurrent tabs sort identically, both converge on keeping `matching[0]` and never remove
 * the sole copy. Errors during cleanup are swallowed so a completed backup still succeeds.
 */
const removeDuplicateBackups = (storage: Storage, source: string, keepFallback: string): string => {
  try {
    const matching: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null && isBackupKey(key) && storage.getItem(key) === source) {
        matching.push(key);
      }
    }
    if (matching.length <= 1) return matching[0] ?? keepFallback;
    matching.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const kept = matching[0];
    for (let i = 1; i < matching.length; i++) {
      try {
        storage.removeItem(matching[i]);
      } catch (error) {
        console.error('Could not remove duplicate backup:', error);
      }
    }
    return kept;
  } catch (error) {
    console.error('Could not scan for duplicate backups:', error);
    return keepFallback;
  }
};

/** Puts `source` under a backup key (an identical backup is reused) and returns it; may throw. */
const writeBackup = (storage: Storage, source: string): string => {
  const key = findBackupKey(storage, source) ?? newBackupKey(storage);
  if (storage.getItem(key) !== source) storage.setItem(key, source);
  return removeDuplicateBackups(storage, source, key);
};

/**
 * Copies stored text that could not be fully read to a NEW backup key before
 * any save can overwrite it. Existing backups are never overwritten and an identical one is
 * reused. If the backup cannot be written, `saveBlocked` is set so nothing is saved over it.
 */
const backUpStoredText = (
  storage: Storage,
  source: string,
  partial: boolean
): { notice: string; saveBlocked: boolean } => {
  try {
    const key = writeBackup(storage, source);
    console.error(
      `Stored armies were ${partial ? 'partly ' : ''}unreadable; backed up to "${key}".`
    );
    return {
      notice: partial
        ? `Some of your saved armies or units could not be read and were set aside. A copy of everything that was stored was kept under "${key}" in this browser's local storage.`
        : `Your stored armies could not be read. A copy was kept under "${key}" in this browser's local storage.`,
      saveBlocked: false,
    };
  } catch (error) {
    console.error('Could not back up unreadable stored armies:', error);
    return {
      notice: partial
        ? 'Some of your saved armies or units could not be read, and a backup could not be made. Your stored armies were left untouched, and nothing will be saved until you reload the page.'
        : 'Your stored armies could not be read and could not be backed up. They were left untouched, and nothing will be saved until you reload the page.',
      saveBlocked: true,
    };
  }
};

/** The `armies-v2` text for a list: the envelope of references, compact. Prices and datasheets are never stored. */
export const serializeStoredArmies = (armies: Army[]): string =>
  JSON.stringify({ schemaVersion: ARMIES_SCHEMA_VERSION, armies: armies.map(toStoredArmy) });

const joinNotices = (parts: (string | null)[]): string | null => {
  const present: string[] = parts.filter((part): part is string => part !== null);
  return present.length === 0 ? null : present.join(' ');
};

/** Reads the `armies-v2` text: newer versions block, unreadable or lossy text is backed up first. */
const loadStoredV2 = async (
  storage: Storage,
  text: string,
  load: RosterLoad
): Promise<LoadOutcome> => {
  const result = parseStoredEnvelope(text, assignArmyIds);
  if (result.status === 'newer') {
    console.warn(
      `Stored armies use schema version ${result.schemaVersion}; this build reads up to ${ARMIES_SCHEMA_VERSION}.`
    );
    return blockedOutcome(NEWER_VERSION_NOTICE);
  }
  if (result.status === 'unreadable') {
    result.warnings.forEach((warning) => console.warn(warning));
    const backup = backUpStoredText(storage, text, false);
    return { ...emptyOutcome(), notice: backup.notice, saveBlocked: backup.saveBlocked };
  }
  result.warnings.forEach((warning) => console.warn(warning));
  let backupNotice: string | null = null;
  if (result.lossy > 0) {
    const backup = backUpStoredText(storage, text, true);
    if (backup.saveBlocked) {
      // Show what was readable, but read-only: nothing is written (task 8.31).
      const readable: HydrationResult = await hydrateArmies(result.armies, load);
      const shown = moveArmiesToRoleSections(readable.armies);
      return unbackedUpOutcome(
        { ...readable, armies: shown.armies },
        joinNotices([
          backup.notice,
          describeSectionMoves(shown.moves),
          describeCompositionShrinks(readable.shrunk),
        ]) ?? backup.notice
      );
    }
    backupNotice = backup.notice;
  }
  const hydrated: HydrationResult = await hydrateArmies(result.armies, load);
  // Units whose datasheet changed section since they were saved (task 21.92).
  const { armies, moves } = moveArmiesToRoleSections(hydrated.armies);
  const moveNotice: string | null = describeSectionMoves(moves);
  const shrinkNotice: string | null = describeCompositionShrinks(hydrated.shrunk);
  const lostWarlord = moves.some((move) => move.lostWarlord);
  // A dropped Warlord or clamped-down squad is a lost choice: back up first.
  if (backupNotice === null && (lostWarlord || hydrated.shrunk.length > 0)) {
    const backup = backUpBeforeAdjusting(
      storage,
      text,
      lostWarlord ? 'removing a Warlord' : 'lowering model counts'
    );
    if (backup.saveBlocked) {
      return readOnlyOutcome(
        armies,
        joinNotices([moveNotice, shrinkNotice, backup.notice]) ?? backup.notice,
        hydrated.failedRosters
      );
    }
    backupNotice = backup.notice;
  }
  return {
    ...emptyOutcome(),
    armies,
    notice: joinNotices([
      moveNotice,
      shrinkNotice,
      backupNotice,
      describeFailedRosters(hydrated.failedRosters),
    ]),
  };
};

/**
 * Loads armies from a Storage, always from its current contents: `armies-v2` alone is read.
 * With none, the list is empty and may be saved. Else it is parsed (`parseStoredEnvelope`) and
 * hydrated from current faction data. A `schemaVersion` above ours blocks saving; text that is
 * unreadable or partly dropped is copied to a NEW backup key first (existing backups are never
 * overwritten; an identical one is reused), and if that fails `saveBlocked` and `readOnly` are
 * set and the readable armies are returned for display only (task 8.31).
 * A unit in another section than its datasheet's is moved (`moveUnitsToRoleSections`) and named
 * in the notice; dropping a Warlord that way needs the same backup first (task 21.92).
 * `load` is the roster loader (the cached `loadRoster` by default); a test passes its own.
 */
export const loadArmiesFromStorage = async (
  storage: Storage,
  load: RosterLoad = loadRoster
): Promise<LoadOutcome> => {
  try {
    let text: string | null;
    try {
      text = storage.getItem(ARMIES_V2_KEY);
    } catch (error) {
      console.error('Could not read armies from localStorage:', error);
      return blockedOutcome(
        'Your stored armies could not be read. Nothing will be saved until you reload.'
      );
    }
    if (text === null) return emptyOutcome();
    return await loadStoredV2(storage, text, load);
  } catch (error) {
    // Never fall through to an empty, saveable list: it would overwrite stored data.
    console.error('Could not load armies:', error);
    return blockedOutcome(
      'Your saved armies could not be loaded. Nothing will be saved until you reload the page.'
    );
  }
};

/**
 * Writes armies as the `armies-v2` envelope of references unless storage already
 * holds the same text (avoids needless writes and cross-tab event ping-pong). Returns an error
 * message on failure, otherwise null.
 */
export const saveArmiesToStorage = (storage: Storage, armies: Army[]): string | null => {
  try {
    const json = serializeStoredArmies(armies);
    if (storage.getItem(ARMIES_V2_KEY) !== json) storage.setItem(ARMIES_V2_KEY, json);
    return null;
  } catch (error) {
    console.error('Failed to save armies to localStorage:', error);
    return SAVE_FAILED_MESSAGE;
  }
};

/** One backup of the stored armies (`armies-unreadable-backup-<time>`), as the Profile tab lists it. */
export interface BackupInfo {
  /** The storage key. */
  key: string;
  /** When the backup was made, as an ISO time read from the key, or null if the key has none. */
  savedAt: string | null;
  /** The length of the backed-up text, in characters. */
  size: number;
}

const BACKUP_KEY_TIME =
  /^armies-unreadable-backup-(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)(?:-\d+)?$/;

/** The time in a backup key (see `newBackupKey`), or null when the key has none or it is not a real date. */
const backupTime = (key: string): string | null => {
  const iso = BACKUP_KEY_TIME.exec(key)?.[1];
  return iso !== undefined && !Number.isNaN(Date.parse(iso)) ? iso : null;
};

/**
 * Every backup in storage, newest first (a key with no readable time goes last, by key).
 * Never throws: storage that can't be read gives an empty list. Backups are never pruned
 * automatically (owner decision 2026-12-16); the Profile tab lists them for download or delete.
 */
export const listBackups = (storage: Storage): BackupInfo[] => {
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null && isBackupKey(key)) keys.push(key);
    }
    return keys
      .map((key: string): BackupInfo => {
        const savedAt = backupTime(key);
        return { key, savedAt, size: (storage.getItem(key) ?? '').length };
      })
      .sort((a: BackupInfo, b: BackupInfo) => {
        if (a.savedAt !== null && b.savedAt !== null && a.savedAt !== b.savedAt) {
          return a.savedAt < b.savedAt ? 1 : -1;
        }
        if ((a.savedAt === null) !== (b.savedAt === null)) return a.savedAt === null ? 1 : -1;
        return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
      });
  } catch {
    return [];
  }
};

/** The raw text of one backup, for the Download button; null if the key is not a backup or can't be read. */
export const readBackup = (storage: Storage, key: string): string | null => {
  if (!isBackupKey(key)) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
};

/**
 * Removes one backup. Refuses any key that is not a backup (so it can never remove the armies or
 * the theme) and returns a message instead of throwing; null means it was removed.
 */
export const deleteBackup = (storage: Storage, key: string): string | null => {
  if (!isBackupKey(key)) return 'That is not a backup, so it was not deleted.';
  try {
    storage.removeItem(key);
    return null;
  } catch (error) {
    console.error('Failed to remove a backup:', error);
    return 'The backup could not be deleted (storage may be blocked).';
  }
};

/**
 * Should a `storage` event make the app reload its armies? Only for `armies-v2`, or a null key
 * (storage was cleared). False if storage can't be read: a reload would then replace the list on
 * screen with an empty, blocked one.
 */
export const shouldReloadForStorageEvent = (storage: Storage, key: string | null): boolean => {
  if (key !== null && key !== ARMIES_V2_KEY) return false;
  try {
    storage.getItem(ARMIES_V2_KEY);
    return true;
  } catch {
    return false;
  }
};
