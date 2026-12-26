/**
 * rc-13 / rc-14 (Astra M-06 / RC13-M-03): Atomic storage commit utilities for browser keystore
 * password rotation (`sw` single-record atomic commit + verified-rollback multi-key helper).
 *
 * Security guarantees:
 * 1. Primary path (`commitSingleAtomicRecord`): commits the entire wallet record (`accounts` +
 *    wallet-scoped `remoteKeys`) in ONE single `localStorage.setItem` call with optimistic
 *    concurrency verification (`expectedPrevValue`) and mandatory post-write readback.
 *    Because only one key is written, a mid-operation tab crash or persistent quota failure
 *    cannot leave accounts on the new password and remote keys on the old password.
 * 2. Multi-key helper (`commitAtomicStorageWrites`): snapshots every key before writing,
 *    verifies readback of every written key, and on rollback VERIFIES EVERY RESTORED KEY via
 *    readback. If any rollback write fails or readback disagrees with the pre-change snapshot,
 *    it throws an `AtomicStorageCommitError` with `rollbackSucceeded=false`, `recoveryRequired=true`,
 *    and explicit non-destructive recovery instructions (NEVER falsely claiming rollback succeeded).
 */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StagedStorageWrite {
  key: string;
  value: string;
}

export class AtomicStorageCommitError extends Error {
  public readonly rollbackSucceeded: boolean;
  public readonly recoveryRequired: boolean;
  public readonly unrestoredKeys: string[];

  constructor(
    message: string,
    opts: { rollbackSucceeded: boolean; recoveryRequired: boolean; unrestoredKeys?: string[] }
  ) {
    super(message);
    this.name = 'AtomicStorageCommitError';
    this.rollbackSucceeded = opts.rollbackSucceeded;
    this.recoveryRequired = opts.recoveryRequired;
    this.unrestoredKeys = opts.unrestoredKeys || [];
  }
}

/**
 * Single-record atomic commit with optimistic concurrency check and mandatory readback verification.
 * Ideal for committing the unified wallet record (`sw` containing both `accounts` and `remoteKeys`)
 * in a single crash-safe storage write.
 */
export function commitSingleAtomicRecord(
  storage: StorageLike,
  key: string,
  nextValue: string,
  expectedPrevValue?: string | null
): void {
  const currentBefore = storage.getItem(key);
  if (expectedPrevValue !== undefined && currentBefore !== expectedPrevValue) {
    throw new AtomicStorageCommitError(
      'Concurrent wallet storage change detected before commit; password was NOT changed. Reload and try again.',
      { rollbackSucceeded: true, recoveryRequired: false }
    );
  }

  try {
    storage.setItem(key, nextValue);
    const readback = storage.getItem(key);
    if (readback !== nextValue) {
      throw new Error(`Storage readback verification failed for key "${key}"`);
    }
  } catch (err: any) {
    // Check whether storage stayed intact at the exact pre-change value; if not, try verified restore
    let verifiedIntact = false;
    try {
      if (storage.getItem(key) === currentBefore) {
        verifiedIntact = true;
      } else {
        if (currentBefore === null) {
          storage.removeItem(key);
        } else {
          storage.setItem(key, currentBefore);
        }
        verifiedIntact = storage.getItem(key) === currentBefore;
      }
    } catch (_) {
      verifiedIntact = false;
    }

    if (verifiedIntact) {
      throw new AtomicStorageCommitError(
        `Atomic storage write aborted and verified unchanged at pre-change state: ${err?.message || String(err)}`,
        { rollbackSucceeded: true, recoveryRequired: false }
      );
    }

    throw new AtomicStorageCommitError(
      `RECOVERY REQUIRED: storage write failed and key "${key}" could not be verified restored. ` +
        `DO NOT discard your original password or offline backups! Cause: ${err?.message || String(err)}`,
      { rollbackSucceeded: false, recoveryRequired: true, unrestoredKeys: [key] }
    );
  }
}

export function commitAtomicStorageWrites(
  storage: StorageLike,
  writes: StagedStorageWrite[]
): void {
  if (!Array.isArray(writes) || writes.length === 0) return;

  // Single-key fast path uses exact single-record semantics
  if (writes.length === 1) {
    commitSingleAtomicRecord(storage, writes[0].key, writes[0].value);
    return;
  }

  // 1. Capture exact pre-change snapshot for every key BEFORE mutating anything
  const snapshots: Array<{ key: string; prev: string | null }> = writes.map((w) => ({
    key: w.key,
    prev: storage.getItem(w.key),
  }));

  const rollbackAndVerify = (): string[] => {
    for (let i = snapshots.length - 1; i >= 0; i -= 1) {
      const snap = snapshots[i];
      try {
        if (snap.prev === null) {
          storage.removeItem(snap.key);
        } else {
          storage.setItem(snap.key, snap.prev);
        }
      } catch (_) {
        // Continue attempting restoration for all remaining keys; readback below verifies every key!
      }
    }
    const unrestored: string[] = [];
    for (const snap of snapshots) {
      try {
        if (storage.getItem(snap.key) !== snap.prev) {
          unrestored.push(snap.key);
        }
      } catch (_) {
        unrestored.push(snap.key);
      }
    }
    return unrestored;
  };

  // 2. Write every staged record (fail-closed + verified rollback on any storage error)
  try {
    for (const w of writes) {
      storage.setItem(w.key, w.value);
    }
    // 3. Mandatory readback verification of every written record before declaring success
    for (const w of writes) {
      const actual = storage.getItem(w.key);
      if (actual !== w.value) {
        throw new Error(`Storage readback verification failed for key "${w.key}"`);
      }
    }
  } catch (err: any) {
    const unrestoredKeys = rollbackAndVerify();
    if (unrestoredKeys.length === 0) {
      throw new AtomicStorageCommitError(
        `Atomic storage commit failed; all keys verified restored to pre-change state: ${err?.message || String(err)}`,
        { rollbackSucceeded: true, recoveryRequired: false }
      );
    }
    throw new AtomicStorageCommitError(
      `RECOVERY REQUIRED: storage write failed and rollback could not restore key(s) [${unrestoredKeys.join(', ')}]. ` +
        `Storage state may be mixed — DO NOT discard your original password or offline backups! Cause: ${err?.message || String(err)}`,
      { rollbackSucceeded: false, recoveryRequired: true, unrestoredKeys }
    );
  }
}
