import { describe, expect, it, vi } from 'vitest';
import type { Army } from '../types/army';
import {
  clearAllDisabledReason,
  guardArmiesSetter,
  listPermissions,
  profileLockNotice,
  READ_ONLY_LIST_NOTICE,
  READ_ONLY_REASON,
  SAVE_BLOCKED_CLEAR_NOTICE,
  SAVE_BLOCKED_CLEAR_REASON,
  shouldCloseScreens,
} from './readOnlyList';

describe('listPermissions', () => {
  it('allows everything when the list is neither read-only nor save-blocked', () => {
    expect(listPermissions(false)).toEqual({
      canCreate: true,
      canChange: true,
      canView: true,
      canDeleteStored: true,
      canClearAll: true,
    });
  });

  it('keeps backup Delete enabled when read-only while turning off create, change, view and clear-all', () => {
    // Deleting an existing backup only calls `storage.removeItem` and never overwrites `armies-v2`,
    // so users can free space in-app and reload out of a storage-full read-only deadlock.
    expect(listPermissions(true)).toEqual({
      canCreate: false,
      canChange: false,
      canView: false,
      canDeleteStored: true,
      canClearAll: false,
    });
    expect(listPermissions(true, true).canClearAll).toBe(false);
    expect(listPermissions(true, true).canDeleteStored).toBe(true);
  });

  it('turns off Clear All when saving is blocked without read-only, while keeping backup Delete enabled', () => {
    expect(listPermissions(false, true)).toEqual({
      canCreate: true,
      canChange: true,
      canView: true,
      canDeleteStored: true,
      canClearAll: false,
    });
  });
});

describe('profileLockNotice and clearAllDisabledReason', () => {
  it('returns null / undefined when neither read-only nor save-blocked', () => {
    expect(profileLockNotice(false, false)).toBeNull();
    expect(clearAllDisabledReason(false, false)).toBeUndefined();
  });

  it('shows the save-blocked notice and reason when saveBlocked is true without read-only', () => {
    expect(profileLockNotice(false, true)).toBe(SAVE_BLOCKED_CLEAR_NOTICE);
    expect(SAVE_BLOCKED_CLEAR_NOTICE).toContain('Clear All Armies');
    expect(clearAllDisabledReason(false, true)).toBe(SAVE_BLOCKED_CLEAR_REASON);
  });

  it('keeps read-only notice and reason taking precedence when readOnly is true', () => {
    expect(profileLockNotice(true, false)).toBe(READ_ONLY_LIST_NOTICE);
    expect(profileLockNotice(true, true)).toBe(READ_ONLY_LIST_NOTICE);
    expect(clearAllDisabledReason(true, false)).toBe(READ_ONLY_REASON);
    expect(clearAllDisabledReason(true, true)).toBe(READ_ONLY_REASON);
  });
});

describe('shouldCloseScreens', () => {
  it('closes the screens only when read-only turns on', () => {
    expect(shouldCloseScreens(false, true)).toBe(true);
  });

  it('leaves them alone when read-only stays on, stays off, or turns off', () => {
    expect(shouldCloseScreens(true, true)).toBe(false);
    expect(shouldCloseScreens(false, false)).toBe(false);
    expect(shouldCloseScreens(true, false)).toBe(false);
  });
});

describe('guardArmiesSetter', () => {
  it('passes updates through while not read-only', () => {
    const set = vi.fn();
    const guarded = guardArmiesSetter(set, () => false);
    guarded([]);
    guarded((prev) => prev);
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('drops every update, value or function, while read-only', () => {
    const set = vi.fn();
    const guarded = guardArmiesSetter(set, () => true);
    guarded([]);
    guarded((prev: Army[]) => prev);
    expect(set).not.toHaveBeenCalled();
  });

  it('reads the flag at call time, so a reload that clears it re-enables changes', () => {
    const set = vi.fn();
    let readOnly = true;
    const guarded = guardArmiesSetter(set, () => readOnly);
    guarded([]);
    readOnly = false;
    guarded([]);
    expect(set).toHaveBeenCalledTimes(1);
  });
});

describe('READ_ONLY_LIST_NOTICE', () => {
  it('says why saving is off, that armies are read-only, and how to free space via Profile backups', () => {
    expect(READ_ONLY_LIST_NOTICE).toContain('backup');
    expect(READ_ONLY_LIST_NOTICE).toContain('read-only');
    expect(READ_ONLY_LIST_NOTICE).toContain('Profile');
    expect(READ_ONLY_LIST_NOTICE).toContain('reload');
  });
});
