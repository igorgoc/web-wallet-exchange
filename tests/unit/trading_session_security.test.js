const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '../..');
const TRADING_SESSION_TS = path.join(
  ROOT,
  'src/modules/services/submodule/clob/tradingSession.ts'
);

function loadTradingSessionModule(storageGlobals) {
  const src = fs.readFileSync(TRADING_SESSION_TS, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;

  const moduleObj = { exports: {} };
  const sandbox = {
    module: moduleObj,
    exports: moduleObj.exports,
    setTimeout,
    clearTimeout,
    ...storageGlobals,
  };
  vm.runInNewContext(transpiled, sandbox, { filename: 'tradingSession.ts' });
  return moduleObj.exports;
}

function makeForbiddenStorage(name) {
  const calls = [];
  return {
    calls,
    storage: {
      getItem(k) {
        calls.push({ op: 'getItem', key: k });
        throw new Error(`${name}.getItem must NEVER be called for trading keys`);
      },
      setItem(k, v) {
        calls.push({ op: 'setItem', key: k, value: v });
        throw new Error(`${name}.setItem must NEVER be called for trading keys`);
      },
      removeItem(k) {
        calls.push({ op: 'removeItem', key: k });
      },
      clear() {
        calls.push({ op: 'clear' });
      },
      get length() {
        return 0;
      },
    },
  };
}

test('P0-1: MemoryTradingSession never reads or writes sessionStorage or localStorage', async () => {
  const ss = makeForbiddenStorage('sessionStorage');
  const ls = makeForbiddenStorage('localStorage');
  const mod = loadTradingSessionModule({
    sessionStorage: ss.storage,
    localStorage: ls.storage,
  });

  assert.strictEqual(
    mod.DEFAULT_TRADING_SESSION_TIMEOUT_MS,
    20 * 60 * 1000,
    'Default inactivity lock must remain 20 minutes'
  );

  const session = mod.createMemoryTradingSession(50);
  const fakePrivKey = 'a'.repeat(64);
  let expired = false;

  assert.strictEqual(session.getKey(), null);
  session.setKey(fakePrivKey, () => {
    expired = true;
  });
  assert.strictEqual(session.getKey(), fakePrivKey);

  // Zero browser storage calls during unlock
  assert.strictEqual(ss.calls.length, 0, 'sessionStorage must not be touched');
  assert.strictEqual(ls.calls.length, 0, 'localStorage must not be touched');

  // Simulated page reload creates a fresh session instance -> key is NOT persisted
  const reloadedSession = mod.createMemoryTradingSession(50);
  assert.strictEqual(reloadedSession.getKey(), null, 'Reloaded session must require password re-entry');

  // Inactivity timeout clears in-memory key automatically
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(expired, true, 'Inactivity callback must fire');
  assert.strictEqual(session.getKey(), null, 'In-memory key must be cleared on timeout');
  assert.strictEqual(ss.calls.length, 0, 'sessionStorage must remain untouched after lock');
  assert.strictEqual(ls.calls.length, 0, 'localStorage must remain untouched after lock');
});

test('P0-1: No source file in src/ writes plaintext trading keys to sessionStorage or localStorage', () => {
  const srcDir = path.join(ROOT, 'src');
  const offending = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.vue') || entry.name.endsWith('.js')) {
        const content = fs.readFileSync(full, 'utf8');
        if (
          /sessionStorage\.(setItem|getItem)\s*\([^)]*(_sirius_dex_session_key_|_clob_testnet_key_)/.test(content) ||
          /localStorage\.(setItem|getItem)\s*\([^)]*(_sirius_dex_session_key_|_clob_testnet_key_)/.test(content)
        ) {
          offending.push(path.relative(ROOT, full));
        }
      }
    }
  }
  walk(srcDir);
  assert.deepStrictEqual(
    offending,
    [],
    `Found plaintext trading key storage access in: ${offending.join(', ')}`
  );

  const clobView = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/clob/views/ViewClobExchange.vue'),
    'utf8'
  );
  assert.ok(
    !clobView.includes('_sirius_dex_session_key_') && !clobView.includes('_clob_testnet_key_'),
    'ViewClobExchange.vue must not reference sessionStorage key prefixes'
  );
  assert.ok(
    clobView.includes('createMemoryTradingSession'),
    'ViewClobExchange.vue must use memory-only trading session'
  );
  assert.ok(
    !clobView.includes('sessionTradingPrivateKey'),
    'ViewClobExchange.vue must not keep a duplicate reactive ref copy of the private key'
  );

  const mainTs = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(
    mainTs.includes('purgeLegacyTradingSessionKeys()'),
    'src/main.ts must purge legacy plaintext session keys once on startup'
  );
});

test('P0-1C: purgeLegacyTradingSessionKeys removes legacy keys from sessionStorage/localStorage while preserving unrelated keys', () => {
  const mod = loadTradingSessionModule({});

  function makeMapStorage(initial) {
    const map = new Map(Object.entries(initial));
    return {
      map,
      get length() { return map.size; },
      key(i) { return Array.from(map.keys())[i] ?? null; },
      removeItem(k) { map.delete(k); },
    };
  }

  const ss = makeMapStorage({
    '_sirius_dex_session_key_XABC123': 'a'.repeat(64),
    '_clob_testnet_key_VXYZ789': 'b'.repeat(64),
    'loggedInWallet': 'jwt-token',
    'networkName': 'Sirius Mainnet',
  });
  const ls = makeMapStorage({
    '_clob_testnet_key_VOLD000': 'c'.repeat(64),
    'lastAccessNetworkName': 'Sirius Mainnet',
  });

  const removed = mod.purgeLegacyTradingSessionKeys(ss, ls);
  assert.strictEqual(removed, 3, 'Should purge all 3 legacy plaintext key entries');
  assert.strictEqual(ss.map.has('_sirius_dex_session_key_XABC123'), false);
  assert.strictEqual(ss.map.has('_clob_testnet_key_VXYZ789'), false);
  assert.strictEqual(ls.map.has('_clob_testnet_key_VOLD000'), false);
  assert.strictEqual(ss.map.get('loggedInWallet'), 'jwt-token', 'Unrelated sessionStorage keys must be preserved');
  assert.strictEqual(ls.map.get('lastAccessNetworkName'), 'Sirius Mainnet', 'Unrelated localStorage keys must be preserved');
});

test('P0-2: Cloudflare public/_headers enforces strict CSP & anti-clickjacking; index.html has no inline scripts or meta X-Frame-Options', () => {
  const headersPath = path.join(ROOT, 'public/_headers');
  assert.ok(fs.existsSync(headersPath), 'public/_headers must exist');
  const headers = fs.readFileSync(headersPath, 'utf8');

  assert.ok(headers.includes("frame-ancestors 'none'"), 'CSP must include frame-ancestors none');
  assert.ok(headers.includes('Strict-Transport-Security:'), 'HSTS header must be set');
  assert.ok(headers.includes('X-Content-Type-Options: nosniff'), 'X-Content-Type-Options must be nosniff');
  assert.ok(headers.includes('Referrer-Policy:'), 'Referrer-Policy must be set');

  const scriptSrcMatch = headers.match(/script-src\s+([^;]+)/);
  assert.ok(scriptSrcMatch, 'CSP must define script-src');
  assert.ok(
    !scriptSrcMatch[1].includes("'unsafe-inline'"),
    'script-src must NOT allow unsafe-inline'
  );

  const connectSrcMatch = headers.match(/connect-src\s+([^;]+)/);
  assert.ok(connectSrcMatch, 'CSP must define connect-src');
  assert.ok(
    !/\s(?:https?|wss?):\s/.test(` ${connectSrcMatch[1]} `),
    'connect-src must NOT allow wildcard scheme origins (http:/https:/ws:/wss:)'
  );

  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(
    !/<meta[^>]+X-Frame-Options/i.test(indexHtml),
    'index.html must not set X-Frame-Options in a <meta> tag'
  );
  assert.ok(
    !/<script(?![^>]*\bsrc=)[^>]*>/i.test(indexHtml),
    'index.html must not contain inline <script> blocks'
  );
});

test('P1-7: siriusAddressValidation.ts checksum test vectors (valid V, valid X, wrong-network, wrong-checksum, wrong-length)', async () => {
  const sdk = await import('tsjs-xpx-chain-sdk');
  const { Account } = sdk.default || sdk;

  // Transpile & execute the actual siriusAddressValidation.ts module in Node
  const ts = await import('typescript');
  const srcPath = path.join(ROOT, 'src/modules/services/submodule/clob/siriusAddressValidation.ts');
  const tsSource = fs.readFileSync(srcPath, 'utf8');
  const jsOut = ts.default.transpileModule(tsSource, {
    compilerOptions: { module: ts.default.ModuleKind.CommonJS, target: ts.default.ScriptTarget.ES2020 },
  }).outputText;

  const modExports = {};
  const modObj = { exports: modExports };
  const fn = new Function('require', 'module', 'exports', jsOut);
  fn((id) => {
    if (id === 'tsjs-xpx-chain-sdk') return sdk.default || sdk;
    throw new Error(`Unexpected import: ${id}`);
  }, modObj, modExports);
  const { validateSiriusDepositAddress } = modObj.exports;

  const validV = Account.generateNewAccount(168).address.plain();
  const validX = Account.generateNewAccount(184).address.plain();
  const flipLast = (addr) => addr.slice(0, -1) + (addr.endsWith('A') ? 'B' : 'A');

  // 1. Valid Testnet ('V', 168)
  const rValidV = validateSiriusDepositAddress(validV, 168);
  assert.strictEqual(rValidV.valid, true, 'Valid V address must pass for network 168');
  assert.strictEqual(rValidV.address, validV);

  // 2. Valid Mainnet ('X', 184)
  const rValidX = validateSiriusDepositAddress(validX, 184);
  assert.strictEqual(rValidX.valid, true, 'Valid X address must pass for network 184');
  assert.strictEqual(rValidX.address, validX);

  // 3. Wrong-network (V on Mainnet 184, X on Testnet 168)
  const rWrongNet1 = validateSiriusDepositAddress(validV, 184);
  assert.strictEqual(rWrongNet1.valid, false, 'V address must fail on Mainnet 184');
  const rWrongNet2 = validateSiriusDepositAddress(validX, 168);
  assert.strictEqual(rWrongNet2.valid, false, 'X address must fail on Testnet 168');

  // 4. Wrong-checksum (valid [A-Z2-7] charset, 40 chars, right prefix, corrupted last char)
  const rBadCsumV = validateSiriusDepositAddress(flipLast(validV), 168);
  assert.strictEqual(rBadCsumV.valid, false, 'Corrupted V checksum must fail');
  assert.match(rBadCsumV.error, /checksum/i);
  const rBadCsumX = validateSiriusDepositAddress(flipLast(validX), 184);
  assert.strictEqual(rBadCsumX.valid, false, 'Corrupted X checksum must fail');
  assert.match(rBadCsumX.error, /checksum/i);

  // 5. Wrong-length (39 chars & 41 chars & empty)
  assert.strictEqual(validateSiriusDepositAddress(validV.slice(0, 39), 168).valid, false, '39-char address must fail');
  assert.strictEqual(validateSiriusDepositAddress(validV + 'A', 168).valid, false, '41-char address must fail');
  assert.strictEqual(validateSiriusDepositAddress('', 168).valid, false, 'Empty address must fail');

  const modalSrc = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/clob/components/BscBridgeModal.vue'),
    'utf8'
  );
  assert.ok(
    modalSrc.includes('validateSiriusDepositAddress'),
    'BscBridgeModal.vue must call validateSiriusDepositAddress before submitting deposits'
  );
  assert.ok(
    !modalSrc.includes("import axios from 'axios'"),
    'BscBridgeModal.vue must not import undeclared phantom axios dependency (Review H-2)'
  );
});

test('rc-9 (Review L-1): MemoryTradingSession refreshes inactivity timer on active getKey() reads', async () => {
  const mod = loadTradingSessionModule({});
  const session = mod.createMemoryTradingSession(70);
  let expired = false;
  session.setKey('b'.repeat(64), () => {
    expired = true;
  });

  // Read key at 40ms -> resets 70ms inactivity window
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(session.getKey(), 'b'.repeat(64));

  // At 85ms total (45ms after last read), session must STILL be active!
  await new Promise((r) => setTimeout(r, 45));
  assert.strictEqual(expired, false, 'Active getKey() read must slide inactivity timeout forward');
  assert.strictEqual(session.getKey(), 'b'.repeat(64));

  // After full 100ms of inactivity, session must lock & clear key
  await new Promise((r) => setTimeout(r, 100));
  assert.strictEqual(expired, true, 'Session must expire after true inactivity');
  assert.strictEqual(session.getKey(), null);
});

test('rc-9 (Review H-1): chainProfileIntegrity pins canonical generationHash, networkType, apiNodes & HTTPS explorer', () => {
  const srcPath = path.join(ROOT, 'src/util/chainProfileIntegrity.ts');
  const transpiled = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const modObj = { exports: {} };
  vm.runInNewContext(transpiled, { module: modObj, exports: modObj.exports, URL }, { filename: 'chainProfileIntegrity.ts' });
  const { verifyPresetChainProfile } = modObj.exports;

  // Shipped public/chainProfile.json must pass for every preset
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chainProfile.json'), 'utf8'));
  for (const [name, data] of Object.entries(shipped)) {
    const res = verifyPresetChainProfile(name, data);
    assert.strictEqual(res.valid, true, `Shipped profile "${name}" must pass integrity check: ${res.error}`);
  }

  // Tampered generationHash MUST be rejected
  const badGen = { ...shipped['Sirius Mainnet'], generationHash: '0'.repeat(64) };
  assert.strictEqual(verifyPresetChainProfile('Sirius Mainnet', badGen).valid, false);

  // Tampered apiNodes host MUST be rejected
  const badHost = { ...shipped['Sirius Mainnet'], apiNodes: ['evil.attacker.example'] };
  assert.strictEqual(verifyPresetChainProfile('Sirius Mainnet', badHost).valid, false);

  // Tampered explorer URL (HTTP or unpinned host) MUST be rejected
  const badExplorer = {
    ...shipped['Sirius Mainnet'],
    chainExplorer: { ...shipped['Sirius Mainnet'].chainExplorer, url: 'https://evil-explorer.example' },
  };
  assert.strictEqual(verifyPresetChainProfile('Sirius Mainnet', badExplorer).valid, false);
});
