/**
 * rc-13 (Astra M-06): Atomic transactional commit with snapshot rollback and readback verification
 * for multi-key localStorage password changes (`sw` + wallet-scoped `sirius_remote_key_*`).
 *
 * Guarantees:
 * - Every target key is snapshotted before ANY write occurs.
 * - If ANY setItem throws (e.g. QuotaExceededError / storage disabled) OR post-write readback
 *   disagrees with the staged value, ALL written keys are rolled back to their exact pre-change
 *   values and an error is thrown so the UI never displays success or splits old/new passwords.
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

export function commitAtomicStorageWrites(
  storage: StorageLike,
  writes: StagedStorageWrite[]
): void {
  if (!Array.isArray(writes) || writes.length === 0) return;

  // 1. Capture exact pre-change snapshot for every key BEFORE mutating anything
  const snapshots: Array<{ key: string; prev: string | null }> = writes.map((w) => ({
    key: w.key,
    prev: storage.getItem(w.key),
  }));

  const rollback = () => {
    for (let i = snapshots.length - 1; i >= 0; i -= 1) {
      const snap = snapshots[i];
      try {
        if (snap.prev === null) {
          storage.removeItem(snap.key);
        } else {
          storage.setItem(snap.key, snap.prev);
        }
      } catch (_) {
        // Best-effort restore of every remaining key even if one rollback write fails
      }
    }
  };

  // 2. Write every staged record (fail-closed + rollback on any storage error)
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
    rollback();
    throw new Error(
      `Atomic storage commit failed and was rolled back: ${err?.message || String(err)}`
    );
  }
}
