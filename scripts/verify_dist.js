#!/usr/bin/env node
/**
 * Post-Build Production Artifact Verifier (Fail-Closed)
 *
 * Run after `vite build` (chained in `npm run build`, GitHub Actions CI, and Cloudflare Workers builds).
 * Verifies:
 *   1. VITE_BSC_MAINNET_VAULT_ADDRESS is a valid non-zero Mainnet address (never Testnet).
 *   2. dist/guardian-pause.js contains the injected Mainnet Vault and no empty defaultVault.
 *   3. dist/guardian-pause.html defaults to Chain ID 56 (BSC Mainnet), pins the Mainnet Vault,
 *      links to https://bscscan.com, and retains ZERO Testnet vault address defaults.
 *   4. Generated dist/guardian-pause.js boots cleanly offline in VM on Chain 56 (0x38) with
 *      the injected Mainnet Vault and refuses tampered targets (Astra S76-A03).
 *   5. dist/chainProfile.json places Sirius Mainnet first with arcturus + lyrasithara.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const TESTNET_VAULT = '0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3';

const mainnetVault = String(process.env.VITE_BSC_MAINNET_VAULT_ADDRESS || '').trim();
assert.ok(
  /^0x[0-9a-fA-F]{40}$/.test(mainnetVault) && !/^0x0{40}$/i.test(mainnetVault),
  `[verify_dist] VITE_BSC_MAINNET_VAULT_ADDRESS must be a valid non-zero 0x address (got "${mainnetVault || '<empty>'}")`
);
assert.notStrictEqual(
  mainnetVault.toLowerCase(),
  TESTNET_VAULT.toLowerCase(),
  '[verify_dist] VITE_BSC_MAINNET_VAULT_ADDRESS must NEVER be the BSC Testnet vault address'
);

const gpJsPath = path.join(DIST, 'guardian-pause.js');
const gpHtmlPath = path.join(DIST, 'guardian-pause.html');
const profilePath = path.join(DIST, 'chainProfile.json');

assert.ok(fs.existsSync(gpJsPath), '[verify_dist] Missing dist/guardian-pause.js');
assert.ok(fs.existsSync(gpHtmlPath), '[verify_dist] Missing dist/guardian-pause.html');
assert.ok(fs.existsSync(profilePath), '[verify_dist] Missing dist/chainProfile.json');

const gpJs = fs.readFileSync(gpJsPath, 'utf8');
const gpHtml = fs.readFileSync(gpHtmlPath, 'utf8');
const profiles = JSON.parse(fs.readFileSync(profilePath, 'utf8'));

// 1. dist/guardian-pause.js assertions
assert.ok(
  gpJs.includes(`defaultVault: '${mainnetVault}',`),
  `[verify_dist] dist/guardian-pause.js missing injected Mainnet defaultVault '${mainnetVault}'`
);
assert.ok(
  !gpJs.includes("defaultVault: '',"),
  '[verify_dist] dist/guardian-pause.js still contains uninjected empty defaultVault'
);

// 2. dist/guardian-pause.html assertions
assert.ok(
  gpHtml.includes('<option value="56" selected>BSC Mainnet (Chain ID 56)</option>'),
  '[verify_dist] dist/guardian-pause.html does not default to BSC Mainnet (Chain ID 56)'
);
assert.ok(
  !gpHtml.includes('<option value="97" selected>'),
  '[verify_dist] dist/guardian-pause.html still selects BSC Testnet (97) by default'
);
assert.ok(
  gpHtml.includes(`value="${mainnetVault}"`),
  '[verify_dist] dist/guardian-pause.html vaultInput does not default to Mainnet Vault'
);
assert.ok(
  gpHtml.includes(`href="https://bscscan.com/address/${mainnetVault}#writeContract"`),
  '[verify_dist] dist/guardian-pause.html backup link does not point to Mainnet BscScan WriteContract'
);
assert.ok(
  !gpHtml.toLowerCase().includes(TESTNET_VAULT.toLowerCase()),
  '[verify_dist] dist/guardian-pause.html still retains Testnet vault address as a default'
);
assert.ok(
  !gpHtml.includes('testnet.bscscan.com'),
  '[verify_dist] dist/guardian-pause.html still links to testnet.bscscan.com'
);

// 3. dist/chainProfile.json, dist/_headers CSP & dist/configuration.js assertions
const profileKeys = Object.keys(profiles);
assert.strictEqual(profileKeys[0], 'Sirius Mainnet', '[verify_dist] dist/chainProfile.json must place Sirius Mainnet first');
assert.ok(
  profiles['Sirius Mainnet'].apiNodes.includes('arcturus.xpxsirius.io') &&
    profiles['Sirius Mainnet'].apiNodes.includes('lyrasithara.xpxsirius.io'),
  '[verify_dist] dist/chainProfile.json Sirius Mainnet must include arcturus and lyrasithara'
);

const headersPath = path.join(DIST, '_headers');
assert.ok(fs.existsSync(headersPath), '[verify_dist] Missing dist/_headers');
const headersSrc = fs.readFileSync(headersPath, 'utf8');
for (const origin of [
  'https://arcturus.xpxsirius.io',
  'wss://arcturus.xpxsirius.io',
  'https://lyrasithara.xpxsirius.io',
  'wss://lyrasithara.xpxsirius.io',
]) {
  assert.ok(
    headersSrc.includes(origin),
    `[verify_dist] dist/_headers CSP connect-src missing required Mainnet Sirius origin ${origin}`
  );
}

const configPath = path.join(DIST, 'configuration.js');
assert.ok(fs.existsSync(configPath), '[verify_dist] Missing dist/configuration.js');
const configSrc = fs.readFileSync(configPath, 'utf8');
assert.ok(
  configSrc.includes('"arcturus.xpxsirius.io"') && configSrc.includes('"lyrasithara.xpxsirius.io"'),
  '[verify_dist] dist/configuration.js must include arcturus.xpxsirius.io and lyrasithara.xpxsirius.io'
);

// 4. Offline VM behavioral check of generated dist/guardian-pause.js on BSC Mainnet (0x38 / Chain 56)
(async () => {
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

  const sentTxs = [];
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

  const fetchMock = async (_url, opts = {}) => {
    const body = JSON.parse(opts.body);
    if (body.method === 'eth_chainId') {
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x38' }) };
    }
    if (body.method === 'eth_call') {
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x' + '0'.repeat(64) }) };
    }
    return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: null }) };
  };

  const sandbox = {
    console,
    BigInt,
    Promise,
    AbortController: globalThis.AbortController,
    clearTimeout: (id) => {
      if (id && typeof id === 'object') clearImmediate(id);
    },
    setTimeout: (fn, ms = 0) => (ms >= 3000 ? 0 : setImmediate(fn)),
    fetch: fetchMock,
    document: { getElementById: (id) => els[id] || null },
    window: {
      ethereum: {
        request: async ({ method, params }) => {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
            return ['0x747215eA408dCEB484924238967aa06E5B352Ae2'];
          }
          if (method === 'eth_chainId') return '0x38';
          if (method === 'eth_getTransactionReceipt') return null;
          if (method === 'eth_sendTransaction') {
            sentTxs.push(params[0]);
            return '0x' + 'cc'.repeat(32);
          }
          throw new Error('unexpected ethereum method: ' + method);
        },
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(gpJs, sandbox, { filename: 'dist/guardian-pause.js' });

  await els.connectBtn.trigger('click');
  assert.strictEqual(els.vaultStatus.textContent, 'ACTIVE', '[verify_dist] Generated Guardian artifact must read ACTIVE on BSC Mainnet (0x38)');
  assert.strictEqual(els.pauseBtn.disabled, false, '[verify_dist] Generated Guardian Pause button must be enabled on Mainnet');

  // Verify tampered vaultInput is refused even in generated dist artifact
  els.vaultInput.value = TESTNET_VAULT;
  await els.pauseBtn.trigger('click');
  assert.strictEqual(sentTxs.length, 0, '[verify_dist] Tampered vaultInput must be refused');

  // Restore Mainnet vault and confirm pause() targets exact Mainnet Vault with 0x8456cb59
  els.vaultInput.value = mainnetVault;
  await els.pauseBtn.trigger('click');
  assert.strictEqual(sentTxs.length, 1);
  assert.strictEqual(sentTxs[0].to, mainnetVault);
  assert.strictEqual(sentTxs[0].data, '0x8456cb59');

  console.log(
    `[verify_dist] PASS: dist/guardian-pause.{html,js} & dist/chainProfile.json verified for BSC Mainnet (Chain 56, Vault=${mainnetVault})`
  );
})().catch((err) => {
  console.error('[verify_dist] FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
