const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const tsPath = path.resolve(__dirname, '../../src/util/atomicPasswordChange.ts');
const tsSrc = fs.readFileSync(tsPath, 'utf8');
const transformed = esbuild.transformSync(tsSrc, { loader: 'ts', format: 'cjs', target: 'es2020' });
const mod = { exports: {} };
new Function('exports', 'require', 'module', transformed.code)(mod.exports, require, mod);
const { commitSingleAtomicRecord, commitAtomicStorageWrites, AtomicStorageCommitError } = mod.exports;

function makeMockStorage(
  initial = {},
  { failOnKey = null, failOnCall = -1, failFromCall = -1, corruptReadKey = null } = {}
) {
  const store = new Map(Object.entries(initial));
  let setCalls = 0;
  return {
    store,
    get setCalls() { return setCalls; },
    getItem(k) {
      if (corruptReadKey && k === corruptReadKey && setCalls > 0) return 'CORRUPTED_BY_STORAGE';
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      setCalls += 1;
      if (
        (failOnKey && k === failOnKey) ||
        (failOnCall > 0 && setCalls === failOnCall) ||
        (failFromCall > 0 && setCalls >= failFromCall)
      ) {
        throw new Error('QuotaExceededError: storage quota exceeded');
      }
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
  };
}

test('1. rc-13 (Astra M-06): commits sw and all remote keys atomically when storage succeeds and readback matches', () => {
  const storage = makeMockStorage({
    sw: '{"old":"wallet"}',
    sirius_remote_key_A: '{"old":"rkA"}',
    sirius_remote_key_B: '{"old":"rkB"}',
    sirius_remote_key_OTHER_WALLET: '{"untouched":"other"}',
  });
  commitAtomicStorageWrites(storage, [
    { key: 'sw', value: '{"new":"wallet"}' },
    { key: 'sirius_remote_key_A', value: '{"new":"rkA"}' },
    { key: 'sirius_remote_key_B', value: '{"new":"rkB"}' },
  ]);
  assert.equal(storage.store.get('sw'), '{"new":"wallet"}');
  assert.equal(storage.store.get('sirius_remote_key_A'), '{"new":"rkA"}');
  assert.equal(storage.store.get('sirius_remote_key_B'), '{"new":"rkB"}');
  assert.equal(storage.store.get('sirius_remote_key_OTHER_WALLET'), '{"untouched":"other"}');
});

test('2. rc-13 (Astra M-06): one-shot QuotaExceededError on 2nd remote key verifies full rollback of sw & 1st remote key', () => {
  const storage = makeMockStorage(
    {
      sw: '{"old":"wallet"}',
      sirius_remote_key_A: '{"old":"rkA"}',
      sirius_remote_key_B: '{"old":"rkB"}',
    },
    { failOnKey: 'sirius_remote_key_B' }
  );
  let caught = null;
  try {
    commitAtomicStorageWrites(storage, [
      { key: 'sw', value: '{"new":"wallet"}' },
      { key: 'sirius_remote_key_A', value: '{"new":"rkA"}' },
      { key: 'sirius_remote_key_B', value: '{"new":"rkB"}' },
    ]);
  } catch (e) {
    caught = e;
  }
  assert.ok(caught instanceof AtomicStorageCommitError);
  assert.equal(caught.rollbackSucceeded, true);
  assert.equal(caught.recoveryRequired, false);
  assert.equal(storage.store.get('sw'), '{"old":"wallet"}');
  assert.equal(storage.store.get('sirius_remote_key_A'), '{"old":"rkA"}');
  assert.equal(storage.store.get('sirius_remote_key_B'), '{"old":"rkB"}');
});

test('3. rc-13 (Astra M-06): readback verification mismatch rolls back all keys cleanly', () => {
  const storage = makeMockStorage(
    {
      sw: '{"old":"wallet"}',
      sirius_remote_key_A: '{"old":"rkA"}',
    },
    { corruptReadKey: 'sirius_remote_key_A' }
  );
  assert.throws(
    () =>
      commitAtomicStorageWrites(storage, [
        { key: 'sw', value: '{"new":"wallet"}' },
        { key: 'sirius_remote_key_A', value: '{"new":"rkA"}' },
      ]),
    /readback verification failed/
  );
  assert.equal(storage.store.get('sw'), '{"old":"wallet"}');
  assert.equal(storage.store.get('sirius_remote_key_A'), '{"old":"rkA"}');
});

test('4. rc-14 (Astra RC13-M-03 exact PoC): Persistent write failure where rollback ALSO fails NEVER claims rollback succeeded — surfaces RECOVERY REQUIRED', () => {
  const storage = makeMockStorage(
    { sw: '{"old":"wallet"}', remote: '{"old":"rk"}' },
    { failFromCall: 2 } // 1st write succeeds (sw=new), 2nd write & all rollback writes throw!
  );
  let caught = null;
  try {
    commitAtomicStorageWrites(storage, [
      { key: 'sw', value: '{"new":"wallet"}' },
      { key: 'remote', value: '{"new":"rk"}' },
    ]);
  } catch (e) {
    caught = e;
  }
  assert.ok(caught instanceof AtomicStorageCommitError);
  assert.equal(caught.rollbackSucceeded, false, 'Must honestly report rollbackSucceeded=false when rollback write throws');
  assert.equal(caught.recoveryRequired, true, 'Must flag recoveryRequired=true when storage state is mixed');
  assert.deepEqual(caught.unrestoredKeys, ['sw']);
  assert.match(caught.message, /RECOVERY REQUIRED/);
  assert.match(caught.message, /DO NOT discard your original password/);
  assert.doesNotMatch(caught.message, /was rolled back/i, 'Must NEVER falsely claim storage was rolled back');
});

test('5. rc-14 (Astra RC13-M-03 single-record atomic commit): Unified sw record (accounts + remoteKeys) commits in 1 single write and survives persistent quota failure & concurrent tab conflict', () => {
  const prevSw = JSON.stringify([{ name: 'W1', accounts: [{ encrypted: 'oldAcc' }], remoteKeys: { A: { encrypted: 'oldRk' } } }]);
  const nextSw = JSON.stringify([{ name: 'W1', accounts: [{ encrypted: 'newAcc' }], remoteKeys: { A: { encrypted: 'newRk' } } }]);

  // 5a. Happy path: 1 single setItem('sw') commits both accounts & remoteKeys atomically
  const sOk = makeMockStorage({ sw: prevSw });
  commitSingleAtomicRecord(sOk, 'sw', nextSw, prevSw);
  assert.equal(sOk.setCalls, 1, 'Unified wallet + remoteKeys must commit in strictly 1 setItem call');
  assert.equal(sOk.store.get('sw'), nextSw);

  // 5b. Persistent storage outage (even setItem #1 throws): sw remains 100% intact at prevSw (zero split state possible!)
  const sQuota = makeMockStorage({ sw: prevSw }, { failFromCall: 1 });
  let errQuota = null;
  try {
    commitSingleAtomicRecord(sQuota, 'sw', nextSw, prevSw);
  } catch (e) {
    errQuota = e;
  }
  assert.ok(errQuota instanceof AtomicStorageCommitError);
  assert.equal(errQuota.rollbackSucceeded, true);
  assert.equal(errQuota.recoveryRequired, false);
  assert.equal(sQuota.store.get('sw'), prevSw, 'Single-record write failure leaves accounts & remoteKeys 100% on old password');

  // 5c. Concurrent tab modified sw between staging and commit -> aborts BEFORE writing!
  const sConcurrent = makeMockStorage({ sw: '[{"name":"W1","modifiedByOtherTab":true}]' });
  assert.throws(
    () => commitSingleAtomicRecord(sConcurrent, 'sw', nextSw, prevSw),
    /Concurrent wallet storage change detected/
  );
  assert.equal(sConcurrent.setCalls, 0, 'Must abort before calling setItem on concurrent tab mutation');
});
