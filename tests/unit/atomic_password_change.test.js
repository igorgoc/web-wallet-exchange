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

function loadChangeWalletPasswdFromVue() {
  const vuePath = path.resolve(
    __dirname,
    '../../src/modules/services/submodule/settings/components/changeAccountPassword.vue'
  );
  const src = fs.readFileSync(vuePath, 'utf8');
  const startIdx = src.indexOf('const changeWalletPasswd = () => {');
  const endIdx = src.indexOf('</script>', startIdx);
  assert.ok(startIdx > 0 && endIdx > startIdx, 'changeWalletPasswd body must exist in changeAccountPassword.vue');
  const tsBody = src.slice(startIdx, endIdx);
  return esbuild.transformSync(tsBody, { loader: 'ts', format: 'cjs', target: 'es2020' }).code;
}

test('6. rc-14.1 (Astra RC14 stale-wallet exact PoC): Stale tab MUST NOT overwrite newer stored remote key with undecryptable/unverified state', () => {
  const vm = require('node:vm');
  const jsBody = loadChangeWalletPasswdFromVue();
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const account = {
    name: 'A',
    address: 'X' + 'A'.repeat(39),
    publicKey: 'A'.repeat(64),
    algo: 'old',
    encrypted: 'old-account',
    iv: 'old-iv',
  };
  const id = account.address;
  const stale = {
    name: 'solo',
    networkName: 'mainnet',
    accounts: [copy(account)],
    remoteKeys: {},
    contacts: [],
    labels: [],
  };
  stale.convertToSimpleWallet = () => copy(stale);
  const latest = copy(stale);
  latest.remoteKeys[id] = {
    algo: 'pass:scrypt-v2',
    encrypted: 'newly-added-in-other-tab',
    iv: 'fake-iv',
    publicKey: 'B'.repeat(64),
  };

  let raw = JSON.stringify([latest]);
  let signouts = 0;
  let success = 0;
  let writes = 0;
  const toasts = [];
  const storage = {
    getItem: (k) => (k === 'sw' ? raw : null),
    setItem: (k, v) => {
      assert.equal(k, 'sw');
      raw = v;
      writes += 1;
    },
    removeItem: () => {},
    length: 1,
    key: (i) => (i === 0 ? 'sw' : null),
  };

  const ctx = {
    isRotatingPassword: { value: false },
    walletState: { currentLoggedInWallet: stale },
    passwd: { value: 'old-password' },
    walletPasswd: { value: 'new-password' },
    localStorage: storage,
    WalletUtils: {
      createPassword: (x) => x,
      decryptPrivateKey: () => 'C'.repeat(64),
      encryptPrivateKeyV2: () => ({ algo: 'pass:scrypt-v2', encrypted: 'rotated-account', iv: 'new-iv' }),
    },
    ChainUtils: { isPrivateKeyValid: () => true },
    AppState: { networkType: 184 },
    NetworkType: { TEST_NET: 168 },
    isKeystoreV2: (enc) => String(enc).startsWith('v2:'),
    decryptPrivateKeyV2: () => '',
    encryptPrivateKeyV2: () => ({ algo: 'pass:scrypt-v2', encrypted: 'v2:new', iv: 'new-iv' }),
    Crypto: { passwordToPrivateKey: () => {} },
    WalletAlgorithm: { Pass_bip32: 0 },
    Account: { createFromPrivateKey: () => ({ publicKey: 'B'.repeat(64) }) },
    commitSingleAtomicRecord,
    AtomicStorageCommitError,
    err: { value: '' },
    toast: { add: (t) => toasts.push(t) },
    clearInput: () => {},
    showSuccess: () => {
      success += 1;
    },
    logout: () => {
      signouts += 1;
    },
  };

  vm.runInNewContext(jsBody + '\nchangeWalletPasswd();', ctx);
  const state = JSON.parse(raw)[0];
  assert.equal(writes, 0, 'Must abort BEFORE writing sw when stored remoteKey cannot be decrypted');
  assert.equal(success, 0, 'Must NOT show success');
  assert.equal(signouts, 0, 'Must NOT sign out');
  assert.deepEqual(state.remoteKeys[id], latest.remoteKeys[id], 'Newer remote key saved in another tab MUST remain intact');
  assert.equal(state.accounts[0].encrypted, 'old-account', 'Stored account MUST remain untouched');
  assert.equal(ctx.isRotatingPassword.value, false, 'isRotatingPassword lock must reset after abort');
  assert.ok(toasts.some((t) => t.severity === 'error'), 'Must display an error toast');
});

test('7. rc-14.1 (Astra RC14 stale-wallet positive control): Stale tab rotates authoritative stored accounts + newer Tab-B remoteKey + preserves newer contacts in 1 atomic write', () => {
  const vm = require('node:vm');
  const jsBody = loadChangeWalletPasswdFromVue();
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const account = {
    name: 'A',
    address: 'X' + 'A'.repeat(39),
    publicKey: 'A'.repeat(64),
    algo: 'pass:scrypt-v2',
    encrypted: 'v2:old-account',
    iv: 'old-iv',
  };
  const id = account.address;
  const stale = {
    name: 'solo',
    networkName: 'mainnet',
    accounts: [copy(account)],
    remoteKeys: {},
    contacts: [],
    labels: [],
  };
  stale.convertToSimpleWallet = () => copy(stale);

  // Tab B added a genuine remote key (encrypted under old-password) AND a new contact to localStorage.sw
  const latest = copy(stale);
  latest.remoteKeys[id] = {
    algo: 'pass:scrypt-v2',
    encrypted: 'v2:genuine-tab-b-remote-key',
    iv: 'tab-b-iv',
    publicKey: 'B'.repeat(64),
  };
  latest.contacts = [{ name: 'Alice', address: 'X' + 'D'.repeat(39), group: '-none-' }];

  let raw = JSON.stringify([latest]);
  let signouts = 0;
  let success = 0;
  let writes = 0;
  const storage = {
    getItem: (k) => (k === 'sw' ? raw : null),
    setItem: (k, v) => {
      assert.equal(k, 'sw');
      raw = v;
      writes += 1;
    },
    removeItem: () => {},
    length: 1,
    key: (i) => (i === 0 ? 'sw' : null),
  };

  const ctx = {
    isRotatingPassword: { value: false },
    walletState: { currentLoggedInWallet: stale },
    passwd: { value: 'old-password' },
    walletPasswd: { value: 'new-password' },
    localStorage: storage,
    WalletUtils: {
      createPassword: (x) => x,
      decryptPrivateKey: () => 'C'.repeat(64),
      encryptPrivateKeyV2: () => ({ algo: 'pass:scrypt-v2', encrypted: 'v2:rotated-account', iv: 'new-acc-iv' }),
    },
    ChainUtils: { isPrivateKeyValid: () => true },
    AppState: { networkType: 184 },
    NetworkType: { TEST_NET: 168 },
    isKeystoreV2: (enc) => String(enc).startsWith('v2:'),
    decryptPrivateKeyV2: (pwd, enc) =>
      pwd === 'old-password' && enc === 'v2:genuine-tab-b-remote-key' ? 'E'.repeat(64) : '',
    encryptPrivateKeyV2: (pwd, priv) => ({
      algo: 'pass:scrypt-v2',
      encrypted: `v2:rotated:${pwd}:${priv.slice(0, 4)}`,
      iv: 'new-rk-iv',
    }),
    Crypto: { passwordToPrivateKey: () => {} },
    WalletAlgorithm: { Pass_bip32: 0 },
    Account: { createFromPrivateKey: () => ({ publicKey: 'B'.repeat(64) }) },
    commitSingleAtomicRecord,
    AtomicStorageCommitError,
    err: { value: '' },
    toast: { add: () => {} },
    clearInput: () => {},
    showSuccess: () => {
      success += 1;
    },
    logout: () => {
      signouts += 1;
    },
  };

  vm.runInNewContext(jsBody + '\nchangeWalletPasswd();', ctx);
  const state = JSON.parse(raw)[0];
  assert.equal(writes, 1, 'Must commit authoritative accounts + remoteKeys in strictly 1 atomic write');
  assert.equal(success, 1);
  assert.equal(signouts, 1);
  assert.equal(state.accounts[0].encrypted, 'v2:rotated-account');
  assert.equal(
    state.remoteKeys[id]?.encrypted,
    'v2:rotated:new-password:EEEE',
    'Newer Tab-B remote key MUST be rotated to new-password and preserved (NEVER dropped!)'
  );
  assert.equal(state.remoteKeys[id]?.publicKey, 'B'.repeat(64));
  assert.deepEqual(state.contacts, latest.contacts, 'Newer Tab-B contacts MUST be preserved');
});

test('8. rc-15 (Hunt #27 L-27-1 exact PoC): getStoredRemoteKeyRecord NEVER falls back to stale in-memory remoteKeys when stored sw wallet omits remoteKeys', () => {
  const vm = require('node:vm');
  const harvPath = path.resolve(
    __dirname,
    '../../src/modules/services/submodule/delegatedHarvesting/views/ViewDelegatedHarvesting.vue'
  );
  const harvSrc = fs.readFileSync(harvPath, 'utf8');
  const startIdx = harvSrc.indexOf('const getStoredRemoteKeyRecord = (');
  const endIdx = harvSrc.indexOf('const saveEncryptedRemoteKey = (', startIdx);
  assert.ok(startIdx > 0 && endIdx > startIdx, 'getStoredRemoteKeyRecord must exist in ViewDelegatedHarvesting.vue');
  const jsBody = esbuild.transformSync(harvSrc.slice(startIdx, endIdx), {
    loader: 'ts',
    format: 'cjs',
    target: 'es2020',
  }).code;

  const KEY = 'VC46DFR25R5EWJWR32E4TFOYC57VXFNPKAASJTLV';
  const STALE = { algo: 'pass:scrypt-v2', encrypted: 'v2:aa:bb:cc', iv: 'dd' };
  const store = {
    // Authoritative sw wallet record exists, but has NO `remoteKeys` property (legacy / cleared shape)
    sw: JSON.stringify([{ name: 'w1', networkName: 'Sirius Mainnet', accounts: [{}] }]),
  };
  const ctx = {
    walletState: {
      currentLoggedInWallet: {
        name: 'w1',
        networkName: 'Sirius Mainnet',
        remoteKeys: { [KEY]: STALE },
      },
    },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
  };
  const got = vm.runInNewContext(jsBody + `\ngetStoredRemoteKeyRecord(${JSON.stringify(KEY)});`, ctx);
  assert.equal(got, null, 'Authoritative sw wallet omitting remoteKeys MUST return null (never stale in-memory key)');
});

test('9. rc-15 (Hunt #27 L-27-3): Password change scopes legacy remote-key migration strictly to storedWallet.accounts and dedupes dashed vs undashed keys', () => {
  const vm = require('node:vm');
  const jsBody = loadChangeWalletPasswdFromVue();
  const keptAddr = 'XAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA';
  const keptAddrUndashed = keptAddr.replace(/-/g, '');
  const removedAddr = 'XBBB' + 'B'.repeat(36);

  const staleMemWallet = {
    name: 'solo',
    networkName: 'mainnet',
    accounts: [
      { name: 'Kept', address: keptAddr, publicKey: 'A'.repeat(64), algo: 'pass:scrypt-v2', encrypted: 'v2:old', iv: 'iv' },
      // Removed in another tab, still present in stale memory!
      { name: 'Removed', address: removedAddr, publicKey: 'D'.repeat(64), algo: 'pass:scrypt-v2', encrypted: 'v2:old2', iv: 'iv2' },
    ],
    remoteKeys: {},
  };
  const latestStoredWallet = {
    name: 'solo',
    networkName: 'mainnet',
    accounts: [
      { name: 'Kept', address: keptAddr, publicKey: 'A'.repeat(64), algo: 'pass:scrypt-v2', encrypted: 'v2:old', iv: 'iv' },
    ],
    remoteKeys: {
      // Already unified under dashed address!
      [keptAddr]: { algo: 'pass:scrypt-v2', encrypted: 'v2:rk-kept', iv: 'iv-k', publicKey: 'B'.repeat(64) },
    },
  };

  const store = new Map([
    ['sw', JSON.stringify([latestStoredWallet])],
    // Duplicate legacy entry for keptAddr under undashed suffix -> MUST be deduped, NOT stored twice!
    ['sirius_remote_key_' + keptAddrUndashed, JSON.stringify({ algo: 'pass:scrypt-v2', encrypted: 'v2:rk-kept', iv: 'iv-k', publicKey: 'B'.repeat(64) })],
    // Legacy entry for account removed in another tab -> MUST NOT be adopted or deleted!
    ['sirius_remote_key_' + removedAddr, JSON.stringify({ algo: 'pass:scrypt-v2', encrypted: 'v2:rk-removed', iv: 'iv-r', publicKey: 'F'.repeat(64) })],
  ]);

  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    get length() { return store.size; },
    key: (i) => Array.from(store.keys())[i] ?? null,
  };

  const ctx = {
    isRotatingPassword: { value: false },
    walletState: { currentLoggedInWallet: staleMemWallet },
    passwd: { value: 'old-password' },
    walletPasswd: { value: 'new-password' },
    localStorage: storage,
    WalletUtils: {
      createPassword: (x) => x,
      decryptPrivateKey: () => 'C'.repeat(64),
      encryptPrivateKeyV2: () => ({ algo: 'pass:scrypt-v2', encrypted: 'v2:rotated-acc', iv: 'new-iv' }),
    },
    ChainUtils: { isPrivateKeyValid: () => true },
    AppState: { networkType: 184 },
    NetworkType: { TEST_NET: 168 },
    isKeystoreV2: (enc) => String(enc).startsWith('v2:'),
    decryptPrivateKeyV2: () => 'E'.repeat(64),
    encryptPrivateKeyV2: () => ({ algo: 'pass:scrypt-v2', encrypted: 'v2:rotated-rk', iv: 'new-rk-iv' }),
    Crypto: { passwordToPrivateKey: () => {} },
    WalletAlgorithm: { Pass_bip32: 0 },
    Account: { createFromPrivateKey: () => ({ publicKey: 'B'.repeat(64) }) },
    commitSingleAtomicRecord,
    AtomicStorageCommitError,
    err: { value: '' },
    toast: { add: () => {} },
    clearInput: () => {},
    showSuccess: () => {},
    logout: () => {},
  };

  vm.runInNewContext(jsBody + '\nchangeWalletPasswd();', ctx);
  const rotated = JSON.parse(store.get('sw'))[0];
  assert.deepEqual(
    Object.keys(rotated.remoteKeys),
    [keptAddr],
    'Must dedupe dashed vs undashed legacy key AND never adopt removed stale-tab account key'
  );
  assert.equal(
    store.has('sirius_remote_key_' + removedAddr),
    true,
    'Legacy key for account removed from storedWallet MUST NOT be deleted'
  );
  assert.equal(
    store.has('sirius_remote_key_' + keptAddrUndashed),
    false,
    'Duplicate legacy key belonging to storedWallet SHOULD be cleaned up after commit'
  );
});
