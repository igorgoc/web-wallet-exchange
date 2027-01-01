const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '../..');
const NEMESIS_EPOCH_MS = 1459468800 * 1000;

function loadTsModule(relPath, customRequire) {
  const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', transpiled);
  fn(mod.exports, customRequire, mod);
  return mod.exports;
}

const cpiMod = loadTsModule('src/util/chainProfileIntegrity.ts', require);
const fallbackMod = loadTsModule('src/util/siriusBalanceFallback.ts', (id) => {
  if (id === './chainProfileIntegrity') return cpiMod;
  return require(id);
});

function makeBlockResp(height, networkType, ageSec, nowMs) {
  const relMs = BigInt(Math.max(1000, nowMs - ageSec * 1000 - NEMESIS_EPOCH_MS));
  return {
    block: {
      height: [height, 0],
      version: ((networkType << 24) | 7) >>> 0,
      timestamp: [Number(relMs & 0xffffffffn), Number((relMs >> 32n) & 0xffffffffn)],
    },
  };
}

function makeOkJson(obj) {
  return { ok: true, status: 200, json: async () => obj };
}

const MAINNET_ADDR = 'XBW7GQUWJ2ILUZPZJ3FUPTVLNCWPKSYLFDIF5HYF';
const MOSAICS = {
  xpx: '402B2F579FAEBC59',
  usdt: '1F860AF8E86E6BB0',
  bnb: '29359BDADDA3F2FD',
};

test('S76-L-01 (1): missing or testnet selectedEndpoint on Mainnet uses approved Mainnet nodes starting with arcturus/lyrasithara (never betelgeuse override)', () => {
  const missing = fallbackMod.buildApprovedSiriusFallbackUrls(184, '');
  assert.deepStrictEqual(missing, [
    'https://arcturus.xpxsirius.io',
    'https://lyrasithara.xpxsirius.io',
    'https://betelgeuse.xpxsirius.io',
    'https://aldebaran.xpxsirius.io',
  ]);

  const testnetSelected = fallbackMod.buildApprovedSiriusFallbackUrls(184, 'https://api-2.testnet2.xpxsirius.io');
  assert.deepStrictEqual(testnetSelected, missing, 'Testnet selected endpoint must be ignored on Mainnet');

  const evilSelected = fallbackMod.buildApprovedSiriusFallbackUrls(184, 'https://evil-rpc.example');
  assert.deepStrictEqual(evilSelected, missing, 'Unapproved endpoint must be ignored on Mainnet');

  const validSelected = fallbackMod.buildApprovedSiriusFallbackUrls(184, 'http://lyrasithara.xpxsirius.io:3000');
  assert.strictEqual(validSelected[0], 'https://lyrasithara.xpxsirius.io', 'Valid approved selected Mainnet host must be prioritized over HTTPS');
});

test('S76-L-01 (2): stale/lagging selected endpoint (betelgeuse) is skipped in favor of fresh live tip node (arcturus/lyrasithara)', async () => {
  const nowMs = Date.now();
  const res = await fallbackMod.fetchFreshSiriusFallbackBalances({
    address: MAINNET_ADDR,
    networkId: 184,
    selectedEndpoint: 'https://betelgeuse.xpxsirius.io',
    mosaicIds: MOSAICS,
    nowMs,
    fetchFn: async (url) => {
      if (url.startsWith('https://betelgeuse.xpxsirius.io')) {
        if (url.endsWith('/chain/height')) return makeOkJson({ height: [14_471_865, 0] });
        if (url.endsWith('/block/14471865')) return makeBlockResp(14_471_865, 184, 30, nowMs) && makeOkJson(makeBlockResp(14_471_865, 184, 30, nowMs));
        // If queried by mistake, return stale 0 balance to prove it was skipped
        return makeOkJson({ account: { mosaics: [] } });
      }
      if (url.startsWith('https://aldebaran.xpxsirius.io')) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      if (url.startsWith('https://arcturus.xpxsirius.io') || url.startsWith('https://lyrasithara.xpxsirius.io')) {
        if (url.endsWith('/chain/height')) return makeOkJson({ height: [14_517_800, 0] });
        if (url.endsWith('/block/14517800')) return makeOkJson(makeBlockResp(14_517_800, 184, 15, nowMs));
        if (url.endsWith(`/account/${MAINNET_ADDR}`)) {
          return makeOkJson({
            account: {
              mosaics: [
                { id: '402B2F579FAEBC59', amount: '500000000' },
                { id: '1F860AF8E86E6BB0', amount: '12000000' },
                { id: '29359BDADDA3F2FD', amount: '15000' },
              ],
            },
          });
        }
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });

  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.endpoint, 'https://arcturus.xpxsirius.io');
  assert.strictEqual(res.chainHeight, 14_517_800);
  assert.deepStrictEqual(res.balances, { xpx: 500, usdt: 12, bnb: 0.015 });
});

test('S76-L-01 (3): stale wall-clock tips, wrong-network block header, 5xx errors & malformed JSON fail closed (NEVER misleading 0 balance)', async () => {
  const nowMs = Date.now();

  // (a) Stale wall-clock tip (20 min old > 10 min limit) -> ok: false, balances: null
  const staleRes = await fallbackMod.fetchFreshSiriusFallbackBalances({
    address: MAINNET_ADDR,
    networkId: 184,
    selectedEndpoint: 'https://arcturus.xpxsirius.io',
    mosaicIds: MOSAICS,
    nowMs,
    fetchFn: async (url) => {
      if (url.endsWith('/chain/height')) return makeOkJson({ height: [14_517_800, 0] });
      if (url.endsWith('/block/14517800')) return makeOkJson(makeBlockResp(14_517_800, 184, 1200, nowMs));
      return makeOkJson({ account: { mosaics: [] } });
    },
  });
  assert.strictEqual(staleRes.ok, false);
  assert.strictEqual(staleRes.balances, null);
  assert.strictEqual(staleRes.reason, 'NO_FRESH_VERIFIED_NODES');

  // (b) Wrong network byte (168 Testnet returned on Mainnet 184 query) -> ok: false
  const wrongNetRes = await fallbackMod.fetchFreshSiriusFallbackBalances({
    address: MAINNET_ADDR,
    networkId: 184,
    selectedEndpoint: 'https://arcturus.xpxsirius.io',
    mosaicIds: MOSAICS,
    nowMs,
    fetchFn: async (url) => {
      if (url.endsWith('/chain/height')) return makeOkJson({ height: [14_517_800, 0] });
      if (url.endsWith('/block/14517800')) return makeOkJson(makeBlockResp(14_517_800, 168, 10, nowMs));
      return makeOkJson({ account: { mosaics: [] } });
    },
  });
  assert.strictEqual(wrongNetRes.ok, false);
  assert.strictEqual(wrongNetRes.balances, null);

  // (c) Malformed HTTP 200 account payload ({}) + 503 on other peers -> ok: false, NEVER 0 balance
  const malformedRes = await fallbackMod.fetchFreshSiriusFallbackBalances({
    address: MAINNET_ADDR,
    networkId: 184,
    selectedEndpoint: 'https://arcturus.xpxsirius.io',
    mosaicIds: MOSAICS,
    nowMs,
    fetchFn: async (url) => {
      if (url.endsWith('/chain/height')) return makeOkJson({ height: [14_517_800, 0] });
      if (url.endsWith('/block/14517800')) return makeOkJson(makeBlockResp(14_517_800, 184, 10, nowMs));
      if (url.includes('arcturus')) return makeOkJson({});
      return { ok: false, status: 503, json: async () => ({}) };
    },
  });
  assert.strictEqual(malformedRes.ok, false);
  assert.strictEqual(malformedRes.balances, null);

  // (d) Cross-network address mismatch (Testnet V... address on Mainnet 184) -> rejected immediately
  const addrMismatch = await fallbackMod.fetchFreshSiriusFallbackBalances({
    address: 'VBW7GQUWJ2ILUZPZJ3FUPTVLNCWPKSYLFDIF5HYF',
    networkId: 184,
    mosaicIds: MOSAICS,
    nowMs,
    fetchFn: async () => {
      throw new Error('Must not fetch on address/network mismatch');
    },
  });
  assert.strictEqual(addrMismatch.ok, false);
  assert.strictEqual(addrMismatch.reason, 'ADDRESS_NETWORK_MISMATCH');
});

test('S76-L-01 (4): unanimous HTTP 404 across verified fresh nodes cleanly resolves new 0-XPX wallet, while mixed 404 + 503 fails closed', async () => {
  const nowMs = Date.now();

  const unanimous404 = await fallbackMod.fetchFreshSiriusFallbackBalances({
    address: MAINNET_ADDR,
    networkId: 184,
    selectedEndpoint: '',
    mosaicIds: MOSAICS,
    nowMs,
    fetchFn: async (url) => {
      if (url.endsWith('/chain/height')) return makeOkJson({ height: [14_517_800, 0] });
      if (url.endsWith('/block/14517800')) return makeOkJson(makeBlockResp(14_517_800, 184, 10, nowMs));
      return { ok: false, status: 404, json: async () => ({ code: 'ResourceNotFound' }) };
    },
  });
  assert.strictEqual(unanimous404.ok, true);
  assert.deepStrictEqual(unanimous404.balances, { xpx: 0, usdt: 0, bnb: 0 });

  const mixed404And503 = await fallbackMod.fetchFreshSiriusFallbackBalances({
    address: MAINNET_ADDR,
    networkId: 184,
    selectedEndpoint: '',
    mosaicIds: MOSAICS,
    nowMs,
    fetchFn: async (url) => {
      if (url.endsWith('/chain/height')) return makeOkJson({ height: [14_517_800, 0] });
      if (url.endsWith('/block/14517800')) return makeOkJson(makeBlockResp(14_517_800, 184, 10, nowMs));
      if (url.includes('arcturus')) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: false, status: 503, json: async () => ({}) };
    },
  });
  assert.strictEqual(mixed404And503.ok, false);
  assert.strictEqual(mixed404And503.balances, null);
});
