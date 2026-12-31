import { describe, expect, it } from 'vitest';
import { ARMIES_V2_KEY } from '../types/storedArmy';
import { ARMIES_FILE_FORMAT } from './armyIO';
import { readEmergencyArmiesExport } from './emergencyBackup';

const FIXED_DATE = new Date('2026-12-31T23:45:00.000Z');

const makeReader = (value: string | null): Pick<Storage, 'getItem'> => ({
  getItem: (key: string) => (key === ARMIES_V2_KEY ? value : null),
});

describe('readEmergencyArmiesExport', () => {
  it('wraps a valid non-empty v2 envelope as importable openbattalion-armies JSON', () => {
    const raw = JSON.stringify({
      schemaVersion: 7,
      armies: [{ id: 'a1', armyName: 'Alpha Force' }],
    });

    const result = readEmergencyArmiesExport(makeReader(raw), FIXED_DATE);

    expect(result.hasData).toBe(true);
    if (!result.hasData) return;
    expect(result.isRawFallback).toBe(false);
    expect(result.filename).toBe('openbattalion-armies-2026-12-31.json');
    expect(JSON.parse(result.text)).toEqual({
      format: ARMIES_FILE_FORMAT,
      schemaVersion: 7,
      armies: [{ id: 'a1', armyName: 'Alpha Force' }],
    });
  });

  it('returns hasData: false for a valid envelope with an empty armies array', () => {
    const raw = JSON.stringify({ schemaVersion: 7, armies: [] });
    expect(readEmergencyArmiesExport(makeReader(raw), FIXED_DATE)).toEqual({ hasData: false });
  });

  it('returns hasData: false when storage is missing, null, or empty', () => {
    expect(readEmergencyArmiesExport(null, FIXED_DATE)).toEqual({ hasData: false });
    expect(readEmergencyArmiesExport(undefined, FIXED_DATE)).toEqual({ hasData: false });
    expect(readEmergencyArmiesExport(makeReader(null), FIXED_DATE)).toEqual({ hasData: false });
    expect(readEmergencyArmiesExport(makeReader('   '), FIXED_DATE)).toEqual({ hasData: false });
  });

  it('returns hasData: false when getItem throws', () => {
    const throwing: Pick<Storage, 'getItem'> = {
      getItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(readEmergencyArmiesExport(throwing, FIXED_DATE)).toEqual({ hasData: false });
  });

  it('returns a raw fallback for corrupted non-JSON text', () => {
    const raw = '{broken json';
    expect(readEmergencyArmiesExport(makeReader(raw), FIXED_DATE)).toEqual({
      hasData: true,
      filename: 'openbattalion-emergency-backup-2026-12-31.json',
      text: raw,
      isRawFallback: true,
    });
  });

  it('returns a raw fallback for an unexpected JSON shape or array', () => {
    const arrayRaw = JSON.stringify([{ id: 'a1' }]);
    expect(readEmergencyArmiesExport(makeReader(arrayRaw), FIXED_DATE)).toEqual({
      hasData: true,
      filename: 'openbattalion-emergency-backup-2026-12-31.json',
      text: arrayRaw,
      isRawFallback: true,
    });

    const missingVersion = JSON.stringify({ armies: [{ id: 'a1' }] });
    expect(readEmergencyArmiesExport(makeReader(missingVersion), FIXED_DATE)).toEqual({
      hasData: true,
      filename: 'openbattalion-emergency-backup-2026-12-31.json',
      text: missingVersion,
      isRawFallback: true,
    });
  });

  it('returns a raw fallback when the payload contains prototype-pollution keys', () => {
    const raw = '{"schemaVersion":7,"armies":[{"id":"a1","__proto__":{"polluted":true}}]}';
    expect(readEmergencyArmiesExport(makeReader(raw), FIXED_DATE)).toEqual({
      hasData: true,
      filename: 'openbattalion-emergency-backup-2026-12-31.json',
      text: raw,
      isRawFallback: true,
    });
  });

  it('formats filenames deterministically from UTC calendar date', () => {
    const raw = JSON.stringify({ schemaVersion: 7, armies: [{ id: 'a1' }] });
    const utcDate = new Date('2027-01-02T00:00:00.000Z');
    const result = readEmergencyArmiesExport(makeReader(raw), utcDate);
    expect(result.hasData).toBe(true);
    if (!result.hasData) return;
    expect(result.filename).toBe('openbattalion-armies-2027-01-02.json');
  });
});
