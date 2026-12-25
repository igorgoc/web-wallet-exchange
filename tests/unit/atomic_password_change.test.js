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
const { commitAtomicStorageWrites } = mod.exports;

function makeMockStorage(initial = {}, { failOnKey = null, failOnCall = -1, corruptReadKey = null } = {}) {
  const store = new Map(Object.entries(initial));
  let setCalls = 0;
  return {
    store,
    getItem(k) {
      if (corruptReadKey && k === corruptReadKey && setCalls > 0) return 'CORRUPTED_BY_STORAGE';
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      setCalls += 1;
      if ((failOnKey && k === failOnKey) || (failOnCall > 0 && setCalls === failOnCall)) {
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

test('2. rc-13 (Astra M-06): QuotaExceededError on 2nd remote key rolls back sw AND 1st remote key completely', () => {
  const storage = makeMockStorage(
    {
      sw: '{"old":"wallet"}',
      sirius_remote_key_A: '{"old":"rkA"}',
      sirius_remote_key_B: '{"old":"rkB"}',
    },
    { failOnKey: 'sirius_remote_key_B' }
  );
  assert.throws(
    () =>
      commitAtomicStorageWrites(storage, [
        { key: 'sw', value: '{"new":"wallet"}' },
        { key: 'sirius_remote_key_A', value: '{"new":"rkA"}' },
        { key: 'sirius_remote_key_B', value: '{"new":"rkB"}' },
      ]),
    /QuotaExceededError/
  );
  // Every single key MUST be restored to its exact pre-change value!
  assert.equal(storage.store.get('sw'), '{"old":"wallet"}', 'Main wallet sw MUST roll back on remote key failure');
  assert.equal(storage.store.get('sirius_remote_key_A'), '{"old":"rkA"}', 'First remote key MUST roll back');
  assert.equal(storage.store.get('sirius_remote_key_B'), '{"old":"rkB"}', 'Second remote key remains untouched');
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
