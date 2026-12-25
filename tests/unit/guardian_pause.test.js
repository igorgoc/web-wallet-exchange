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

test('5. rc-13 (Astra H-01): Corroborated PAUSED displays PAUSED badge while keeping pinned-vault Pause button ENABLED', async () => {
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
  assert.equal(els.pauseBtn.disabled, false, 'Pinned-vault emergency Pause button must NEVER be locked out by read-only state');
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

test('8. rc-13 (Astra H-01): Confirmed pause requires exact verified receipt (status=0x1, to=vault) + corroborated PAUSED and resets pauseInFlight', async () => {
  let paused = false;
  const txHash = '0x' + 'ab'.repeat(32);
  const { els } = createHarness({
    fetchImpl: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      if (body.method === 'eth_getTransactionReceipt') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            jsonrpc: '2.0',
            id: 1,
            result: paused ? { transactionHash: txHash, to: PINNED_TESTNET_VAULT, status: '0x1' } : null,
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(63) + (paused ? '1' : '0') }),
      };
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_getTransactionReceipt') {
          return paused ? { transactionHash: txHash, to: PINNED_TESTNET_VAULT, status: '0x1' } : null;
        }
        if (method === 'eth_sendTransaction') {
          paused = true;
          return txHash;
        }
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false);

  // Trigger pause and confirm exact receipt + corroborated PAUSED
  await els.pauseBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'PAUSED');
  assert.match(els.logBox.textContent, /CONFIRMED — VAULT IS PAUSED!/);
  assert.match(els.logBox.textContent, /Receipt verified/);
  assert.equal(els.pauseBtn.disabled, false, 'pauseInFlight resets and pinned-vault Pause remains available');

  // Simulate Timelock unpausing later -> refresh confirms ACTIVE cleanly
  paused = false;
  await els.refreshBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false);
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

test('10. rc-13 (Astra H-01): Post-broadcast timeout during RPC outage keeps Pause button ENABLED (fail-open) and points to BscScan', async () => {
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
        if (method === 'eth_call' || method === 'eth_getTransactionReceipt') throw new Error('Wallet RPC unreachable');
        if (method === 'eth_sendTransaction') return '0x' + 'de'.repeat(32);
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false, 'Fail-open allows initial pause broadcast');

  await els.pauseBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false, 'Must remain ENABLED (fail-open) after timeout so Guardian can retry');
  assert.match(els.logBox.textContent, /Check BscScan/i);

  // Explicit Refresh after RPC recovers confirms ACTIVE
  rpcsHealthy = true;
  await els.refreshBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false);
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

test('12. rc-13 (Astra H-01 exact PoC): Single stale PAUSED RPC while other RPCs & wallet eth_call fail MUST stay UNKNOWN (Fail-Open) and keep Pause ENABLED', async () => {
  const mainnetVault = '0x1111111111111111111111111111111111111111';
  const builtSrc = SCRIPT_SRC.replace("defaultVault: '',", `defaultVault: '${mainnetVault}',`);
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
        for (const fn of listeners[ev] || []) await fn();
      },
    };
  };
  const els = {
    networkSelect: makeEl('networkSelect', { value: '56' }),
    vaultInput: makeEl('vaultInput', { value: mainnetVault }),
    walletLabel: makeEl('walletLabel', { textContent: 'Not connected' }),
    vaultStatus: makeEl('vaultStatus', { textContent: 'Unknown' }),
    connectBtn: makeEl('connectBtn'),
    pauseBtn: makeEl('pauseBtn', { disabled: true }),
    refreshBtn: makeEl('refreshBtn'),
    logBox: makeEl('logBox'),
    bscscanBackupLink: makeEl('bscscanBackupLink'),
  };
  const sentTxs = [];
  const sandbox = {
    console,
    BigInt,
    Promise,
    AbortController: globalThis.AbortController,
    clearTimeout: (id) => { if (id && typeof id === 'object') clearImmediate(id); },
    setTimeout: (fn, ms = 0) => (ms >= 3000 ? 0 : setImmediate(fn)),
    fetch: async (url) => {
      if (String(url).includes('dataseed.binance')) {
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x1' }) };
      }
      throw new Error('RPC unreachable');
    },
    document: { getElementById: (id) => els[id] || null },
    window: {
      ethereum: {
        request: async ({ method, params }) => {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
          if (method === 'eth_chainId') return '0x38';
          if (method === 'eth_sendTransaction') {
            sentTxs.push(params[0]);
            return '0x' + 'fa'.repeat(32);
          }
          throw new Error('wallet RPC unavailable');
        },
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(builtSrc, sandbox, { filename: 'guardian-pause-mainnet-poc.js' });

  await els.connectBtn.trigger('click');
  assert.notEqual(els.vaultStatus.textContent, 'PAUSED', 'Uncorroborated singleton PAUSED must NOT display PAUSED');
  assert.match(els.vaultStatus.textContent, /Uncorroborated PAUSED|Fail-Open/i);
  assert.equal(els.pauseBtn.disabled, false, 'Emergency Pause button MUST stay enabled under singleton stale PAUSED');

  await els.pauseBtn.trigger('click');
  assert.equal(sentTxs.length, 1, 'Guardian must still be able to broadcast pause()');
  assert.equal(sentTxs[0].to, mainnetVault);
  assert.equal(sentTxs[0].data, '0x8456cb59');
});

test('13. rc-13 (Astra H-01 receipt guard): Refuses CONFIRMED without verified receipt and surfaces on-chain REVERT (status 0x0)', async () => {
  // 13a. Public RPCs say PAUSED=1, but eth_getTransactionReceipt returns null -> MUST NOT declare CONFIRMED!
  const txHashNoRec = '0x' + '12'.repeat(32);
  const h1 = createHarness({
    fetchImpl: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      if (body.method === 'eth_getTransactionReceipt') {
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: null }) };
      }
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(63) + '1' }) };
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_getTransactionReceipt') return null;
        if (method === 'eth_sendTransaction') return txHashNoRec;
        throw new Error('unexpected: ' + method);
      },
    },
  });
  await h1.els.connectBtn.trigger('click');
  await h1.els.pauseBtn.trigger('click');
  assert.doesNotMatch(h1.els.logBox.textContent, /CONFIRMED — VAULT IS PAUSED!/, 'Must NEVER declare CONFIRMED without verified tx receipt');
  assert.equal(h1.els.pauseBtn.disabled, false);

  // 13b. Receipt returns status=0x0 (reverted) -> clearly logs REVERTED and keeps Pause enabled
  const txHashRev = '0x' + '34'.repeat(32);
  const h2 = createHarness({
    fetchImpl: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      if (body.method === 'eth_getTransactionReceipt') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            jsonrpc: '2.0',
            id: 1,
            result: { transactionHash: txHashRev, to: PINNED_TESTNET_VAULT, status: '0x0' },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }) };
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_getTransactionReceipt') {
          return { transactionHash: txHashRev, to: PINNED_TESTNET_VAULT, status: '0x0' };
        }
        if (method === 'eth_sendTransaction') return txHashRev;
        throw new Error('unexpected: ' + method);
      },
    },
  });
  await h2.els.connectBtn.trigger('click');
  await h2.els.pauseBtn.trigger('click');
  assert.match(h2.els.logBox.textContent, /REVERTED on-chain/i);
  assert.equal(h2.els.pauseBtn.disabled, false);
});
