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
    setTimeout: (fn) => {
      // Keep tests instantaneous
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
