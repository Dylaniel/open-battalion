import { ARMIES_V2_KEY } from '../types/storedArmy';
import { ARMIES_FILE_FORMAT } from './armyIO';
import { toAllArmiesFileName } from './armyFileName';

/** Result of reading saved armies directly for emergency recovery outside the normal loader. */
export type EmergencyExportResult =
  | { hasData: false }
  | { hasData: true; filename: string; text: string; isRawFallback: boolean };

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasUnsafeKey = (value: unknown): boolean => {
  if (Array.isArray(value)) {
    return value.some(hasUnsafeKey);
  }
  if (!isPlainObject(value)) return false;
  for (const key of Object.keys(value)) {
    if (UNSAFE_KEYS.has(key) || hasUnsafeKey(value[key])) return true;
  }
  return false;
};

const toEmergencyFileName = (now: Date = new Date()): string => {
  const date = Number.isNaN(now.getTime()) ? new Date() : now;
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `openbattalion-emergency-backup-${year}-${month}-${day}.json`;
};

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1;

/**
 * Reads `armies-v2` directly from storage for the crash fallback screen.
 * Never throws. Valid non-empty envelopes are wrapped as importable
 * `openbattalion-armies` JSON; unreadable or unexpected non-empty payloads
 * are returned verbatim so the user can still recover their data.
 */
export function readEmergencyArmiesExport(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  now?: Date
): EmergencyExportResult {
  if (!storage) return { hasData: false };

  let raw: string | null;
  try {
    raw = storage.getItem(ARMIES_V2_KEY);
  } catch {
    return { hasData: false };
  }

  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { hasData: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      hasData: true,
      filename: toEmergencyFileName(now),
      text: raw,
      isRawFallback: true,
    };
  }

  if (!isPlainObject(parsed) || hasUnsafeKey(parsed)) {
    return {
      hasData: true,
      filename: toEmergencyFileName(now),
      text: raw,
      isRawFallback: true,
    };
  }

  if (isPositiveInteger(parsed.schemaVersion) && Array.isArray(parsed.armies)) {
    if (parsed.armies.length === 0) {
      return { hasData: false };
    }
    return {
      hasData: true,
      filename: toAllArmiesFileName(now),
      text: JSON.stringify(
        {
          format: ARMIES_FILE_FORMAT,
          schemaVersion: parsed.schemaVersion,
          armies: parsed.armies,
        },
        null,
        2
      ),
      isRawFallback: false,
    };
  }

  return {
    hasData: true,
    filename: toEmergencyFileName(now),
    text: raw,
    isRawFallback: true,
  };
}
