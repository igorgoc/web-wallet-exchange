const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPT_PATH = path.resolve(__dirname, '../../public/guardian-pause.js');
const SCRIPT_SRC = fs.readFileSync(SCRIPT_PATH, 'utf8');
const PINNED_TESTNET_VAULT = '0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3';
const GUARDIAN_ADDR = '0xC2be0F77ff7688437e276Ab52F91d830185E5B83';
const VALID_BLOCK_HASH = '0x' + '55'.repeat(32);

function makeCanonicalReceipt(txHash, to = PINNED_TESTNET_VAULT, status = '0x1', overrides = {}) {
  return {
    transactionHash: txHash,
    to,
    blockHash: VALID_BLOCK_HASH,
    blockNumber: '0x100',
    status,
    ...overrides,
  };
}

function makeRpcResponder({ chainIdHex = '0x61', pausedFn = () => false, receiptFn = () => null } = {}) {
  return async (url, opts = {}) => {
    const body = JSON.parse(opts.body);
    if (body.method === 'eth_chainId') {
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: chainIdHex }) };
    }
    if (body.method === 'eth_getTransactionReceipt') {
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: receiptFn(url, body.params[0]) }) };
    }
    if (body.method === 'eth_call') {
      const p = pausedFn(url);
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(63) + (p ? '1' : '0') }) };
    }
    throw new Error('unexpected rpc method: ' + body.method);
  };
}

function createHarness({ fetchImpl, ethereumImpl, scriptOverride = null, initialNetwork = '97', initialVault = PINNED_TESTNET_VAULT }) {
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
    networkSelect: makeEl('networkSelect', { value: initialNetwork }),
    vaultInput: makeEl('vaultInput', { value: initialVault }),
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
  vm.runInNewContext(scriptOverride || SCRIPT_SRC, sandbox, { filename: 'guardian-pause.js' });
  return { els };
}

test('1. Primary RPC blocked -> fails over to secondary RPC, reads ACTIVE, enables Pause for pinned vault', async () => {
  const fetchedUrls = [];
  const sentTxs = [];
  const baseRpc = makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => false });
  const { els } = createHarness({
    fetchImpl: async (url, opts) => {
      fetchedUrls.push(String(url));
      if (String(url).includes('publicnode.com')) {
        throw new Error('Primary RPC blocked (simulated 503)');
      }
      return baseRpc(url, opts);
    },
    ethereumImpl: {
      request: async ({ method, params }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_getTransactionReceipt') return null;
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
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_call' || method === 'eth_getTransactionReceipt') throw new Error('Wallet RPC unreachable');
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
    fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => false }),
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
  els.vaultInput.value = '0x000000000000000000000000000000000000dEaD';
  await els.pauseBtn.trigger('click');
  assert.equal(sentTxs.length, 0, 'Must NEVER send pause() to an unpinned address');
  assert.match(els.logBox.textContent, /Refused/i);
});

test('5. rc-13 (Astra H-01): Corroborated PAUSED displays PAUSED badge while keeping pinned-vault Pause button ENABLED', async () => {
  const { els } = createHarness({
    fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => true }),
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
        if (method === 'eth_chainId') return '0x1';
        if (method === 'eth_call') return '0x' + '0'.repeat(63) + '1';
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
    fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => false }),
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

test('8. rc-14 (Astra H-01 / RC13-M-02): Confirmed pause requires corroborated canonical receipt + corroborated PAUSED and resets pauseInFlight', async () => {
  let paused = false;
  const txHash = '0x' + 'ab'.repeat(32);
  const { els } = createHarness({
    fetchImpl: makeRpcResponder({
      chainIdHex: '0x61',
      pausedFn: () => paused,
      receiptFn: (_u, h) => (paused ? makeCanonicalReceipt(h, PINNED_TESTNET_VAULT, '0x1') : null),
    }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_getTransactionReceipt') {
          return paused ? makeCanonicalReceipt(txHash, PINNED_TESTNET_VAULT, '0x1') : null;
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

  await els.pauseBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'PAUSED');
  assert.match(els.logBox.textContent, /CONFIRMED — VAULT IS PAUSED!/);
  assert.match(els.logBox.textContent, /Corroborated receipt/);
  assert.equal(els.pauseBtn.disabled, false);

  paused = false;
  await els.refreshBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false);
});

test('9. rc-8 (Hunt #16 L-2): One fast stale/malicious RPC claiming PAUSED cannot disable pauseBtn while honest RPCs say ACTIVE', async () => {
  const { els } = createHarness({
    fetchImpl: async (url, opts) => {
      const body = JSON.parse(opts.body);
      if (body.method === 'eth_chainId') {
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x61' }) };
      }
      if (String(url).includes('publicnode')) {
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(63) + '1' }) };
      }
      await new Promise((r) => setTimeout(r, 15));
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }) };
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
  assert.equal(els.pauseBtn.disabled, false);
});

test('10. rc-13 (Astra H-01): Post-broadcast timeout during RPC outage keeps Pause button ENABLED (fail-open) and points to BscScan', async () => {
  let rpcsHealthy = false;
  const healthyRpc = makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => false });
  const { els } = createHarness({
    fetchImpl: async (url, opts) => {
      if (!rpcsHealthy) throw new Error('RPC timeout');
      return healthyRpc(url, opts);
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
  assert.equal(els.pauseBtn.disabled, false);

  await els.pauseBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false, 'Must remain ENABLED (fail-open) after timeout so Guardian can retry');
  assert.match(els.logBox.textContent, /Check BscScan/i);

  rpcsHealthy = true;
  await els.refreshBtn.trigger('click');
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false);
});

test('11. rc-9 (Hunt #19 I-1): accountsChanged empty disables pauseBtn, reconnect re-checks ACTIVE and re-enables pauseBtn', async () => {
  const listeners = {};
  const { els } = createHarness({
    fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => false }),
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
  assert.equal(els.pauseBtn.disabled, false);

  listeners.accountsChanged([]);
  assert.equal(els.pauseBtn.disabled, true);

  listeners.accountsChanged([GUARDIAN_ADDR]);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(els.vaultStatus.textContent, 'ACTIVE');
  assert.equal(els.pauseBtn.disabled, false);
});

test('12. rc-13 (Astra H-01 exact PoC): Single stale PAUSED RPC while other RPCs & wallet eth_call fail MUST stay UNKNOWN (Fail-Open) and keep Pause ENABLED', async () => {
  const mainnetVault = '0x1111111111111111111111111111111111111111';
  const builtSrc = SCRIPT_SRC.replace("defaultVault: '',", `defaultVault: '${mainnetVault}',`);
  const sentTxs = [];
  const { els } = createHarness({
    scriptOverride: builtSrc,
    initialNetwork: '56',
    initialVault: mainnetVault,
    fetchImpl: async (url, opts) => {
      if (String(url).includes('dataseed.binance')) {
        const body = JSON.parse(opts.body);
        if (body.method === 'eth_chainId') return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x38' }) };
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x1' }) };
      }
      throw new Error('RPC unreachable');
    },
    ethereumImpl: {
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
  });

  await els.connectBtn.trigger('click');
  assert.notEqual(els.vaultStatus.textContent, 'PAUSED');
  assert.match(els.vaultStatus.textContent, /Uncorroborated PAUSED|Fail-Open/i);
  assert.equal(els.pauseBtn.disabled, false);

  await els.pauseBtn.trigger('click');
  assert.equal(sentTxs.length, 1);
  assert.equal(sentTxs[0].to, mainnetVault);
  assert.equal(sentTxs[0].data, '0x8456cb59');
});

test('13. rc-14 (Astra H-01 / RC13-M-02): Refuses CONFIRMED without receipt and clearly separates REVERTED (status 0x0) from ALREADY PAUSED', async () => {
  const txHashNoRec = '0x' + '12'.repeat(32);
  const h1 = createHarness({
    fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => true, receiptFn: () => null }),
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
  assert.doesNotMatch(h1.els.logBox.textContent, /CONFIRMED — VAULT IS PAUSED!/);
  assert.equal(h1.els.pauseBtn.disabled, false);

  const txHashRev = '0x' + '34'.repeat(32);
  const revRec = makeCanonicalReceipt(txHashRev, PINNED_TESTNET_VAULT, '0x0');
  const h2 = createHarness({
    fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => false, receiptFn: () => revRec }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_getTransactionReceipt') return revRec;
        if (method === 'eth_sendTransaction') return txHashRev;
        throw new Error('unexpected: ' + method);
      },
    },
  });
  await h2.els.connectBtn.trigger('click');
  await h2.els.pauseBtn.trigger('click');
  assert.match(h2.els.logBox.textContent, /REVERTED on-chain/i);
  assert.match(h2.els.logBox.textContent, /STILL ACTIVE/i);
  assert.equal(h2.els.pauseBtn.disabled, false);
});

test('14. rc-14 (Astra RC13-M-02 exact PoC): Receipt missing transactionHash & to ({status: 0x1}) MUST NOT display CONFIRMED', async () => {
  const mainnetVault = '0x1111111111111111111111111111111111111111';
  const builtSrc = SCRIPT_SRC.replace("defaultVault: '',", `defaultVault: '${mainnetVault}',`);
  const txHash = '0x' + 'aa'.repeat(32);
  const { els } = createHarness({
    scriptOverride: builtSrc,
    initialNetwork: '56',
    initialVault: mainnetVault,
    fetchImpl: makeRpcResponder({
      chainIdHex: '0x38',
      pausedFn: () => true,
      receiptFn: () => ({ status: '0x1' }), // Missing transactionHash, to, blockHash, blockNumber!
    }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_sendTransaction') return txHash;
        if (method === 'eth_getTransactionReceipt') return { status: '0x1' };
        throw new Error('unexpected: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  await els.pauseBtn.trigger('click');
  assert.doesNotMatch(els.logBox.textContent, /CONFIRMED/, 'Incomplete receipt missing txHash/to MUST NEVER emit CONFIRMED');
  assert.equal(els.pauseBtn.disabled, false);
});

test('15. rc-14 (Astra RC13-M-02): Rejects mismatched hash, mismatched target, zero blockHash, zero blockNumber, and wrong-chain public RPCs', async () => {
  const txHash = '0x' + 'bb'.repeat(32);
  const badReceipts = [
    makeCanonicalReceipt('0x' + 'ff'.repeat(32), PINNED_TESTNET_VAULT, '0x1'), // mismatched hash
    makeCanonicalReceipt(txHash, PINNED_TESTNET_VAULT, '0x1', { blockHash: '0x' + '00'.repeat(32) }), // zero blockHash
    makeCanonicalReceipt(txHash, PINNED_TESTNET_VAULT, '0x1', { blockNumber: '0x0' }), // zero blockNumber
    makeCanonicalReceipt(txHash, '', '0x1'), // missing to
  ];
  for (const badRec of badReceipts) {
    const h = createHarness({
      fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => true, receiptFn: () => badRec }),
      ethereumImpl: {
        request: async ({ method }) => {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
          if (method === 'eth_chainId') return '0x61';
          if (method === 'eth_sendTransaction') return txHash;
          if (method === 'eth_getTransactionReceipt') return badRec;
          throw new Error('unexpected: ' + method);
        },
      },
    });
    await h.els.connectBtn.trigger('click');
    await h.els.pauseBtn.trigger('click');
    assert.doesNotMatch(h.els.logBox.textContent, /CONFIRMED — VAULT IS PAUSED!/, 'Malformed/mismatched receipt must never confirm');
    assert.equal(h.els.pauseBtn.disabled, false);
  }

  // Target mismatch MUST warn loudly and never confirm
  const wrongTarget = makeCanonicalReceipt(txHash, '0x000000000000000000000000000000000000dEaD', '0x1');
  const hTarget = createHarness({
    fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => true, receiptFn: () => wrongTarget }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') return txHash;
        if (method === 'eth_getTransactionReceipt') return wrongTarget;
        throw new Error('unexpected: ' + method);
      },
    },
  });
  await hTarget.els.connectBtn.trigger('click');
  await hTarget.els.pauseBtn.trigger('click');
  assert.match(hTarget.els.logBox.textContent, /does NOT match pinned Vault/i);
  assert.doesNotMatch(hTarget.els.logBox.textContent, /CONFIRMED/);

  // Public RPCs serving WRONG chainId (0x1 instead of 0x61) MUST be rejected for both paused() and receipts!
  const validRec = makeCanonicalReceipt(txHash, PINNED_TESTNET_VAULT, '0x1');
  const hWrongChain = createHarness({
    fetchImpl: makeRpcResponder({ chainIdHex: '0x1', pausedFn: () => true, receiptFn: () => validRec }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_call') throw new Error('wallet eth_call offline');
        if (method === 'eth_sendTransaction') return txHash;
        if (method === 'eth_getTransactionReceipt') return validRec; // Only 1 source (wallet); wrong-chain public RPCs rejected!
        throw new Error('unexpected: ' + method);
      },
    },
  });
  await hWrongChain.els.connectBtn.trigger('click');
  assert.match(hWrongChain.els.vaultStatus.textContent, /Fail-Open/i, 'Wrong-chain public RPCs must be rejected');
  await hWrongChain.els.pauseBtn.trigger('click');
  assert.doesNotMatch(hWrongChain.els.logBox.textContent, /CONFIRMED/, 'Single-source wallet receipt without chain-verified public corroboration must NOT confirm');
  assert.match(hWrongChain.els.logBox.textContent, /uncorroborated/i);
});

test('16. rc-14 (Astra RC13-M-02): Corroborated valid receipt with ACTIVE paused() state does NOT confirm, and mid-flight UI network switch stays bound to captured network/vault', async () => {
  const txHash = '0x' + 'cc'.repeat(32);
  const validRec = makeCanonicalReceipt(txHash, PINNED_TESTNET_VAULT, '0x1');

  // 16a. Corroborated receipt=0x1, but paused() stays false (ACTIVE) -> MUST NOT declare CONFIRMED!
  const hActive = createHarness({
    fetchImpl: makeRpcResponder({ chainIdHex: '0x61', pausedFn: () => false, receiptFn: () => validRec }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') return txHash;
        if (method === 'eth_getTransactionReceipt') return validRec;
        throw new Error('unexpected: ' + method);
      },
    },
  });
  await hActive.els.connectBtn.trigger('click');
  await hActive.els.pauseBtn.trigger('click');
  assert.doesNotMatch(hActive.els.logBox.textContent, /CONFIRMED — VAULT IS PAUSED!/);
  assert.match(hActive.els.logBox.textContent, /paused\(\) read .* timed out/i);
  assert.equal(hActive.els.pauseBtn.disabled, false);

  // 16b. UI networkSelect changes from Testnet ('97') -> Mainnet ('56') mid-flight during confirmation!
  let paused97 = false;
  let switchedDuringPoll = false;
  const mainnetVault = '0x2222222222222222222222222222222222222222';
  const builtSrc = SCRIPT_SRC.replace("defaultVault: '',", `defaultVault: '${mainnetVault}',`);
  const hSwitch = createHarness({
    scriptOverride: builtSrc,
    initialNetwork: '97',
    initialVault: PINNED_TESTNET_VAULT,
    fetchImpl: async (url, opts) => {
      const body = JSON.parse(opts.body);
      const isTestnetRpc = String(url).includes('testnet') || String(url).includes('prebsc');
      if (body.method === 'eth_chainId') {
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: isTestnetRpc ? '0x61' : '0x38' }) };
      }
      if (body.method === 'eth_getTransactionReceipt') {
        if (isTestnetRpc && paused97) {
          return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: validRec }) };
        }
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: null }) };
      }
      if (body.method === 'eth_call') {
        // Testnet vault is PAUSED, Mainnet vault is ACTIVE!
        const val = isTestnetRpc ? paused97 : false;
        return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(63) + (val ? '1' : '0') }) };
      }
      throw new Error('unexpected rpc: ' + body.method);
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') {
          paused97 = true;
          // Simulate user switching UI dropdown to BSC Mainnet immediately after broadcast!
          setImmediate(() => {
            if (!switchedDuringPoll) {
              switchedDuringPoll = true;
              hSwitch.els.networkSelect.value = '56';
              hSwitch.els.networkSelect.trigger('change');
            }
          });
          return txHash;
        }
        if (method === 'eth_getTransactionReceipt') return paused97 ? validRec : null;
        throw new Error('unexpected wallet: ' + method);
      },
    },
  });
  await hSwitch.els.connectBtn.trigger('click');
  await hSwitch.els.pauseBtn.trigger('click');
  assert.match(hSwitch.els.logBox.textContent, /CONFIRMED — VAULT IS PAUSED!/);
  assert.match(hSwitch.els.logBox.textContent, /UI network selector changed mid-confirmation/i);
  assert.match(hSwitch.els.logBox.textContent, new RegExp(PINNED_TESTNET_VAULT, 'i'));
  // Mainnet status badge MUST NOT be overwritten to PAUSED by the Testnet confirmation!
  assert.notEqual(hSwitch.els.vaultStatus.textContent, 'PAUSED');
});

test('17. rc-14.1 (Astra RC14 guardian-hang exact PoC): Hung wallet eth_getTransactionReceipt NEVER stalls pause loop or leaves pauseBtn disabled', async () => {
  let walletReceiptStarted = false;
  let publicReceipts = 0;
  const txHash = '0x' + 'ab'.repeat(32);
  const baseRpc = makeRpcResponder({
    chainIdHex: '0x61',
    pausedFn: () => false,
    receiptFn: () => {
      publicReceipts += 1;
      return null;
    },
  });
  const { els } = createHarness({
    fetchImpl: baseRpc,
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') return txHash;
        if (method === 'eth_getTransactionReceipt') {
          walletReceiptStarted = true;
          return new Promise(() => {}); // Hung mobile wallet RPC that never settles!
        }
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });

  await els.connectBtn.trigger('click');
  assert.equal(els.pauseBtn.disabled, false);

  await els.pauseBtn.trigger('click');
  assert.equal(walletReceiptStarted, true, 'Wallet receipt query should have been attempted');
  assert.ok(publicReceipts >= 3, 'Public RPCs must still be queried cleanly');
  assert.equal(els.pauseBtn.disabled, false, 'pauseBtn MUST re-enable after poll loop finishes despite hung wallet RPC');
  assert.match(els.logBox.textContent, /BscScan/i);
  assert.doesNotMatch(els.logBox.textContent, /CONFIRMED/);
});

test('18. rc-14.1 (Astra RC14 guardian-hang): Hung wallet receipt still confirms via 2 agreeing public RPCs, and hung wallet eth_call fails open cleanly', async () => {
  // 18a: Wallet eth_getTransactionReceipt hangs forever, but 2+ chain-verified public RPCs corroborate canonical receipt + PAUSED
  const txHash = '0x' + 'cd'.repeat(32);
  const validRec = makeCanonicalReceipt(txHash, PINNED_TESTNET_VAULT, '0x1');
  let pausedNow = false;
  const hConfirm = createHarness({
    fetchImpl: makeRpcResponder({
      chainIdHex: '0x61',
      pausedFn: () => pausedNow,
      receiptFn: () => (pausedNow ? validRec : null),
    }),
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_sendTransaction') {
          pausedNow = true;
          return txHash;
        }
        if (method === 'eth_getTransactionReceipt') return new Promise(() => {}); // Hung forever!
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });
  await hConfirm.els.connectBtn.trigger('click');
  await hConfirm.els.pauseBtn.trigger('click');
  assert.match(hConfirm.els.logBox.textContent, /CONFIRMED — VAULT IS PAUSED!/);
  assert.equal(hConfirm.els.pauseBtn.disabled, false);

  // 18b: All public RPCs fail AND wallet eth_call hangs forever -> times out cleanly, fails open with pauseBtn enabled!
  const hFailOpen = createHarness({
    fetchImpl: async () => {
      throw new Error('All public RPCs unreachable');
    },
    ethereumImpl: {
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [GUARDIAN_ADDR];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'eth_call') return new Promise(() => {}); // Hung forever!
        throw new Error('unexpected wallet call: ' + method);
      },
    },
  });
  await hFailOpen.els.connectBtn.trigger('click');
  assert.equal(hFailOpen.els.pauseBtn.disabled, false, 'Hung wallet eth_call must time out and keep Pause enabled (fail-open)');
  assert.match(hFailOpen.els.vaultStatus.textContent, /Status Unknown/i);
});
