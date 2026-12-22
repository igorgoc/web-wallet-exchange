const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPT_PATH = path.resolve(__dirname, '../../public/guardian-pause.js');
const SCRIPT_SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const PINNED_TESTNET_VAULT = '0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3';
const GUARDIAN_ADDR = '0xC2be0F77ff7688437e276Ab52F91d830185E5B83';

function createHarness({ fetchImpl, ethereumImpl }) {
  const makeEl = (id, initial = {}) => {
    const listeners = {};
    return {
      id,
      value: initial.value ?? '',
      textContent: initial.textContent ?? '',
      className: initial.className ?? '',
      disabled: initial.disabled ?? false,
      href: initial.href ?? '',
      addEventListener(ev, fn) {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(fn);
      },
      async trigger(ev) {
        for (const fn of listeners[ev] || []) {
          await fn();
        }
      },
    };
  };

  const els = {
    networkSelect: makeEl('networkSelect', { value: '97' }),
    vaultInput: makeEl('vaultInput', { value: PINNED_TESTNET_VAULT }),
    walletLabel: makeEl('walletLabel', { textContent: 'Not connected' }),
    vaultStatus: makeEl('vaultStatus', { textContent: 'Unknown' }),
    connectBtn: makeEl('connectBtn'),
    pauseBtn: makeEl('pauseBtn', { disabled: true }),
    refreshBtn: makeEl('refreshBtn'),
    logBox: makeEl('logBox'),
    bscscanBackupLink: makeEl('bscscanBackupLink'),
  };

  const sandbox = {
    console,
    BigInt,
    Promise,
    AbortController: globalThis.AbortController,
    clearTimeout: (id) => {
      if (id && typeof id === 'object') clearImmediate(id);
    },
    setTimeout: (fn, ms = 0) => {
      // Keep confirmation polls instantaneous without firing 3.5s RPC abort timers immediately
      if (ms >= 3000) return 0;
      return setImmediate(fn);
    },
    fetch: fetchImpl,
    document: {
      getElementById: (id) => els[id] || null,
    },
    window: {
      ethereum: ethereumImpl,
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SCRIPT_SRC, sandbox, { filename: 'guardian-pause.js' });
  return { els };
}

test('1. Primary RPC blocked -> fails over to secondary RPC, reads ACTIVE, enables Pause for pinned vault', async () => {
  const fetchedUrls = [];
  const sentTxs = [];
  const { els } = createHarness({
    fetchImpl: async (url) => {
      fetchedUrls.push(String(url));
      if (String(url).includes('publicnode.com')) {
        throw new Error('Primary RPC blocked (simulated 503)');
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }),
      };
    },
    ethereumImpl: {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') {
          sentTxs.push(params[0]);
          return '0x' + 'ab'.repeat(32);
        }
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.ok(fetchedUrls.some((u) => u.includes('publicnode.com')), 'Should try primary RPC first');
  assert.ok(fetchedUrls.some((u) => u.includes('binance.org')), 'Should fail over to secondary RPC');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false);

  await els.pauseBtn.trigger('click');
  assert.equal(sentTxs.length, 1);
  assert.equal(sentTxs[0].to, PINNED_TESTNET_VAULT);
  assert.equal(sentTxs[0].data, '0x8456cb59');
});

test('2. All public RPCs blocked -> falls back to wallet eth_call provider cleanly', async () => {
  let walletEthCallUsed = false;
  const { els } = createHarness({
    fetchImpl: async () => {
      throw new Error('All public RPCs blocked');
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_call') {
          walletEthCallUsed = true;
          return '0x' + '0'.repeat(64);
        }
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(walletEthCallUsed, true, 'Should fall back to wallet eth_call when public RPCs fail');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false);
});

test('3. All public RPCs AND wallet eth_call fail -> FAILS OPEN with visible warning & still sends pause() to pinned vault', async () => {
  const sentTxs = [];
  const { els } = createHarness({
    fetchImpl: async () => {
      throw new Error('Network blocked');
    },
    ethereumImpl: {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_call') throw new Error('Wallet RPC unreachable');
        if (method === 'eth_sendTransaction') {
          sentTxs.push(params[0]);
          return '0x' + 'cd'.repeat(32);
        }
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false, 'Pause button MUST stay ENABLED (fail-open) when status read fails');
  assert.match(els.vaultStatus.textContent, /Fail-Open/i);
  assert.match(els.logBox.textContent, /fail-open/i);

  await els.pauseBtn.trigger('click');
  assert.equal(sentTxs.length, 1);
  assert.equal(sentTxs[0].to, PINNED_TESTNET_VAULT);
  assert.equal(sentTxs[0].data, '0x8456cb59');
});

test('4. Pinned vault enforcement: tampered vaultInput address is strictly refused', async () => {
  const sentTxs = [];
  const { els } = createHarness({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }),
    }),
    ethereumImpl: {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') {
          sentTxs.push(params[0]);
          return '0x' + 'ee'.repeat(32);
        }
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  // Simulate attacker mutating DOM input value to a rogue contract
  els.vaultInput.value = '0x000000000000000000000000000000000000dEaD';
  await els.pauseBtn.trigger('click');
  assert.equal(sentTxs.length, 0, 'Must NEVER send pause() to an unpinned address');
  assert.match(els.logBox.textContent, /Refused/i);
});

test('5. Vault already paused -> keeps Pause button disabled', async () => {
  const { els } = createHarness({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(63) + '1' }),
    }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'PAUSED');
  assert.equal(els.pauseBtn.disabled, true);
});

test('6. rc-7: Wrong-chain wallet eth_call fallback MUST NOT falsely disable pauseBtn (stays fail-open)', async () => {
  const { els } = createHarness({
    fetchImpl: async () => {
      throw new Error('All public RPCs blocked');
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_chainId') return '0x1'; // Wrong chain (Ethereum Mainnet, not BSC 0x61!)
        if (method === 'eth_call') return '0x' + '0'.repeat(63) + '1'; // Would falsely claim PAUSED if trusted!
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.refreshBtn.trigger('click');
  assert.match(els.vaultStatus.textContent, /Fail-Open/i, 'Wrong-chain eth_call must be rejected and stay Fail-Open');
});

test('7. rc-7: Missing BSC chain (4902) automatically calls wallet_addEthereumChain and verifies post-switch eth_chainId', async () => {
  let activeChain = '0x1';
  let addedChain = null;
  const { els } = createHarness({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }),
    }),
    ethereumImpl: {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return activeChain;
        if (method === 'wallet_switchEthereumChain') {
          const e = new Error('Unrecognized chain');
          e.code = 4902;
          throw e;
        }
        if (method === 'wallet_addEthereumChain') {
          addedChain = params[0];
          activeChain = params[0].chainId;
          return null;
        }
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.ok(addedChain && addedChain.chainId === '0x61', 'Must call wallet_addEthereumChain on 4902');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false);
});

test('8. rc-7: Confirmed pause resets pauseInFlight so refreshing after later unpause re-enables pauseBtn', async () => {
  let paused = false;
  const { els } = createHarness({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(63) + (paused ? '1' : '0') }),
    }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') {
          paused = true;
          return '0x' + 'ab'.repeat(32);
        }
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false);

  // Trigger pause and confirm PAUSED
  await els.pauseBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'PAUSED');
  assert.equal(els.pauseBtn.disabled, true);

  // Simulate Timelock unpausing later -> refresh MUST re-enable pauseBtn!
  paused = false;
  await els.refreshBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false, 'pauseInFlight must reset after confirmed pause so future incidents can be paused');
});

test('9. rc-8 (Hunt #16 L-2): One fast stale/malicious RPC claiming PAUSED cannot disable pauseBtn while honest RPCs say ACTIVE', async () => {
  const { els } = createHarness({
    fetchImpl: async (url) => {
      // First RPC responds immediately with stale PAUSED=1; other RPCs respond slightly later with ACTIVE=0
      if (String(url).includes('publicnode')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(63) + '1' }),
        };
      }
      await new Promise((r) => setTimeout(r, 15));
      return {
        ok: true,
        status: 200,
        json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }),
      };
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE', 'Any honest ACTIVE RPC must win over a single stale PAUSED RPC');
  assert.equal(els.pauseBtn.disabled, false, 'pauseBtn must remain ENABLED when honest RPCs report ACTIVE');
});

test('10. rc-8 (Hunt #17 L-3): Post-broadcast confirmation timeout keeps pauseBtn disabled until explicit Refresh confirms ACTIVE', async () => {
  let rpcsHealthy = false;
  const { els } = createHarness({
    fetchImpl: async () => {
      if (!rpcsHealthy) throw new Error('RPC timeout');
      return {
        ok: true,
        status: 200,
        json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }),
      };
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_call') throw new Error('Wallet eth_call unreachable');
        if (method === 'eth_sendTransaction') return '0x' + 'de'.repeat(32);
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false, 'Fail-open allows initial pause broadcast');

  await els.pauseBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, true, 'Must stay disabled after timeout while tx may still be pending');
  assert.match(els.logBox.textContent, /Check BscScan/i);

  // Explicit Refresh after RPC recovers and confirms ACTIVE re-enables pauseBtn
  rpcsHealthy = true;
  await els.refreshBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false, 'Explicit Refresh confirming ACTIVE must re-enable pauseBtn');
});

test('11. rc-9 (Hunt #19 I-1): accountsChanged empty disables pauseBtn, reconnect re-checks ACTIVE and re-enables pauseBtn', async () => {
  const listeners = {};
  const { els } = createHarness({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }),
    }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_call') return '0x' + '0'.repeat(64);
        throw new Error('unexpected wallet call: ' + method);
      },
      on: (ev, cb) => {
        listeners[ev] = cb;
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false, 'pauseBtn enabled after connect');
  assert.equal(typeof listeners.accountsChanged, 'function');

  // Disconnect account -> disables pauseBtn
  listeners.accountsChanged([]);
  assert.equal(els.pauseBtn.disabled, true, 'Empty accountsChanged must disable pauseBtn');

  // Reconnect account -> triggers readPausedState() and re-enables pauseBtn on ACTIVE
  listeners.accountsChanged([GUARDIAN_ADDR]);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false, 'Reconnected account must re-enable pauseBtn when Vault is ACTIVE');
});
