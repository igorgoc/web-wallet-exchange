const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const CryptoJS = require('crypto-js');
const { ethers } = require('ethers');

const ROOT = path.resolve(__dirname, '../..');

function loadKeystoreKdf() {
  const srcPath = path.join(ROOT, 'src/util/keystoreKdf.ts');
  const transpiled = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const modExports = {};
  const modObj = { exports: modExports };
  const fn = new Function('require', 'module', 'exports', transpiled);
  fn((id) => {
    if (id === 'crypto-js') return CryptoJS;
    if (id === 'ethers') return { ethers };
    throw new Error(`Unexpected import in keystoreKdf.ts: ${id}`);
  }, modObj, modExports);
  return modObj.exports;
}

test('Review C-1: encryptPrivateKeyV2 uses salted scrypt + Encrypt-then-MAC and round-trips cleanly (including passphrases with spaces)', () => {
  const kdf = loadKeystoreKdf();
  const samplePk = 'A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D4E5F60718293A4B5C6D7E8F90';
  const passphrase = 'correct horse battery staple';

  const enc1 = kdf.encryptPrivateKeyV2(passphrase, samplePk);
  const enc2 = kdf.encryptPrivateKeyV2(passphrase, samplePk);

  assert.strictEqual(enc1.algo, 'pass:scrypt-v2');
  assert.strictEqual(kdf.isKeystoreV2(enc1.encrypted), true);
  assert.strictEqual(kdf.isKeystoreV2('deadbeef1234'), false);

  // Random per-wallet salt & IV ensure identical key+password never produce identical ciphertexts
  assert.notStrictEqual(enc1.encrypted, enc2.encrypted, 'Random salt must produce unique ciphertexts');
  assert.notStrictEqual(enc1.iv, enc2.iv, 'Random IV must be unique per encryption');

  // Correct passphrase decrypts identically
  assert.strictEqual(kdf.decryptPrivateKeyV2(passphrase, enc1.encrypted, enc1.iv), samplePk);
  assert.strictEqual(kdf.decryptPrivateKeyV2(passphrase, enc2.encrypted, enc2.iv), samplePk);

  // Wrong passphrase fails cleanly without throwing
  assert.strictEqual(kdf.decryptPrivateKeyV2('wrong horse battery staple', enc1.encrypted, enc1.iv), '');
});

test('Review C-1: decryptPrivateKeyV2 rejects tampered MAC, ciphertext, salt, or IV before decryption', () => {
  const kdf = loadKeystoreKdf();
  const samplePk = '11'.repeat(32);
  const pwd = 'my strong wallet passphrase!';
  const enc = kdf.encryptPrivateKeyV2(pwd, samplePk);
  const parts = enc.encrypted.slice('v2:'.length).split(':');
  const flipLastHex = (h) => h.slice(0, -1) + (h.endsWith('0') ? '1' : '0');

  // Tampered salt
  assert.strictEqual(kdf.decryptPrivateKeyV2(pwd, `v2:${flipLastHex(parts[0])}:${parts[1]}:${parts[2]}`, enc.iv), '');
  // Tampered MAC
  assert.strictEqual(kdf.decryptPrivateKeyV2(pwd, `v2:${parts[0]}:${flipLastHex(parts[1])}:${parts[2]}`, enc.iv), '');
  // Tampered ciphertext
  assert.strictEqual(kdf.decryptPrivateKeyV2(pwd, `v2:${parts[0]}:${parts[1]}:${flipLastHex(parts[2])}`, enc.iv), '');
  // Tampered IV
  assert.strictEqual(kdf.decryptPrivateKeyV2(pwd, enc.encrypted, flipLastHex(enc.iv)), '');
});

test('Review C-1 & H-3: Legacy pass:bip32 fallback preserved, auto-upgrade wired, and 12+ char passphrase policy enforced for new wallets', () => {
  const walletUtilsSrc = fs.readFileSync(path.join(ROOT, 'src/util/walletUtils.ts'), 'utf8');
  assert.ok(walletUtilsSrc.includes('isKeystoreV2(encryptedKey)'), 'decryptPrivateKey must detect v2 and fall back to legacy');
  assert.ok(walletUtilsSrc.includes('Crypto.passwordToPrivateKey'), 'Legacy pass:bip32 decryption fallback must remain intact');
  assert.ok(walletUtilsSrc.includes('encryptPrivateKeyV2(password, accPriv)'), 'verifyWalletPassword must transparently upgrade legacy accounts to v2');

  const createSrc = fs.readFileSync(path.join(ROOT, 'src/modules/wallet/views/ViewWalletCreate.vue'), 'utf8');
  assert.ok(createSrc.includes('{12,}'), 'New wallet creation must enforce >= 12 character password/passphrase');
  const signInSrc = fs.readFileSync(path.join(ROOT, 'src/modules/home/components/SignInComponent.vue'), 'utf8');
  assert.ok(signInSrc.includes('^.{8,}$'), 'SignIn must allow spaces for new passphrases while remaining compatible with legacy 8-char wallets');
});

test('Review C-2 & M-3: ViewDelegatedHarvesting blocks plaintext HTTP remotePrivateKey POST and removes currentSessionPassword reactive ref', () => {
  const harvSrc = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/delegatedHarvesting/views/ViewDelegatedHarvesting.vue'),
    'utf8'
  );
  assert.strictEqual(harvSrc.includes('/api/harvesting/delegated/add'), false, 'Plaintext HTTP remotePrivateKey POST endpoint must be removed');
  assert.strictEqual(harvSrc.includes('currentSessionPassword'), false, 'currentSessionPassword reactive Vue ref must be removed');
  assert.ok(harvSrc.includes('encryptPrivateKeyV2'), 'Remote harvesting keys stored locally must use salted scrypt-v2');
  assert.ok(harvSrc.includes('localStorage.removeItem(storageKey)'), 'Legacy plaintext 64-hex remote keys must be purged instead of loaded');
  assert.ok(harvSrc.includes('autocomplete="off"'), 'Remote private key input must disable browser autocomplete');
});

test('rc-10 (Hunt #20 F-1/F-2/F-3/F-4): atomic password change, remote key re-encryption, explorer route pinning & Mainnet swap profile', () => {
  const chgSrc = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/settings/components/changeAccountPassword.vue'),
    'utf8'
  );
  assert.ok(chgSrc.includes('stagedAccounts'), 'Password change must stage all accounts before mutating wallet state (F-1)');
  assert.ok(chgSrc.includes('sirius_remote_key_'), 'Password change must re-encrypt stored delegated harvesting keys (F-2)');
  assert.ok(chgSrc.includes('NEW_WALLET_PASSWORD_PATTERN'), 'Password change must reuse canonical password pattern constants (F-6)');

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(mainSrc.includes('cachedIntegrity'), 'main.ts must re-validate cached localStorage chainProfileStore on boot');

  const swapJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chainSwapProfile.json'), 'utf8'));
  assert.strictEqual(swapJson['Sirius Mainnet'].swapData.BSCChainId, 56, 'Sirius Mainnet swap profile must use BSC Mainnet chainId 56 (F-4)');
  assert.strictEqual(swapJson['Sirius Mainnet'].swapData.BSCScanUrl, 'https://bscscan.com/tx/');

  const cfgJsSrc = fs.readFileSync(path.join(ROOT, 'public/configuration.js'), 'utf8');
  const cfgSandbox = {};
  new Function('var dynamic_configuration; ' + cfgJsSrc + '; this.cfg = dynamic_configuration;').call(cfgSandbox);
  assert.strictEqual(cfgSandbox.cfg.chainSwap['Sirius Mainnet'].swapData.BSCChainId, 56, 'public/configuration.js Sirius Mainnet must use BSC Mainnet chainId 56');
  assert.strictEqual(cfgSandbox.cfg.chainSwap['Sirius Mainnet'].swapData.BSCScanUrl, 'https://bscscan.com/tx/');
  assert.strictEqual(cfgSandbox.cfg.chainSwap['Sirius Mainnet'].swapData.BSCNetworkName, 'BSC Mainnet');

  const cpiSrc = fs.readFileSync(path.join(ROOT, 'src/util/chainProfileIntegrity.ts'), 'utf8');
  const transpiledCpi = ts.transpileModule(cpiSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const cpiExports = {};
  const cpiMod = { exports: cpiExports };
  new Function('exports', 'module', transpiledCpi)(cpiExports, cpiMod);
  const mod = cpiMod.exports;
  const profiles = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chainProfile.json'), 'utf8'));
  const okRes = mod.verifyPresetChainProfile('Sirius Mainnet', profiles['Sirius Mainnet']);
  assert.strictEqual(okRes.valid, true, `Canonical Sirius Mainnet profile must pass: ${okRes.error}`);

  // F-3 PoC: tampered hashRoute with "@evil.example/" MUST be rejected!
  const evilProfile = JSON.parse(JSON.stringify(profiles['Sirius Mainnet']));
  evilProfile.chainExplorer.hashRoute = '@evil.example/';
  const badRes = mod.verifyPresetChainProfile('Sirius Mainnet', evilProfile);
  assert.strictEqual(badRes.valid, false, 'Tampered explorer hashRoute with @evil.example/ must be rejected (F-3)');
  assert.match(badRes.error, /unsafe route characters/);

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.dependencies['vite-plugin-node-polyfills'], undefined, 'vite-plugin-node-polyfills must not be in runtime dependencies');
  assert.ok(pkg.devDependencies['vite-plugin-node-polyfills'], 'vite-plugin-node-polyfills must be in devDependencies');
});

test('rc-11 (Hunt #22 I-4 & Hunt #25 V-1..V-4 + Welcome Gas UI): required currency pin, scoped remote-key migration & unverified validator auto-select blocked', () => {
  // 1. Hunt #22 I-4: omitting network.currency MUST be rejected
  const cpiSrc = fs.readFileSync(path.join(ROOT, 'src/util/chainProfileIntegrity.ts'), 'utf8');
  const transpiledCpi = ts.transpileModule(cpiSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const cpiExports = {};
  const cpiMod = { exports: cpiExports };
  new Function('exports', 'module', transpiledCpi)(cpiExports, cpiMod);
  const profiles = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chainProfile.json'), 'utf8'));
  const noCurr = JSON.parse(JSON.stringify(profiles['Sirius Mainnet']));
  delete noCurr.network.currency;
  const noCurrRes = cpiMod.exports.verifyPresetChainProfile('Sirius Mainnet', noCurr);
  assert.strictEqual(noCurrRes.valid, false, 'Profile omitting network.currency must be rejected (I-4)');

  // 2. Hunt #25 V-1: ValidatorDiscoveryService marks metadata unverified & ineligible; ViewDelegatedHarvesting refuses auto-select & encryption
  const vdsSrc = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/delegatedHarvesting/services/ValidatorDiscoveryService.ts'),
    'utf8'
  );
  assert.ok(vdsSrc.includes('unverifiedMetadata: true'), 'On-chain metadata candidates must be tagged unverifiedMetadata: true');
  assert.ok(vdsSrc.includes('eligible: !isUnverified'), 'Unverified on-chain metadata must NOT be marked eligible');

  const harvSrc = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/delegatedHarvesting/views/ViewDelegatedHarvesting.vue'),
    'utf8'
  );
  assert.ok(harvSrc.includes('!v.unverifiedMetadata'), 'refreshValidators must never auto-select unverified metadata');
  assert.ok(harvSrc.includes('activeSelVal.unverifiedMetadata'), 'executeOnChainDelegation must refuse unverified metadata targets');
  assert.ok(harvSrc.includes('): boolean =>'), 'saveEncryptedRemoteKey must return boolean success indicator (V-2)');
  assert.ok(harvSrc.includes('typeof parsed.privateKey === "string"'), 'getStoredRemoteKeyRecord must purge JSON plaintext legacy keys (V-4)');

  // 3. Hunt #25 V-3 + rc-14 (Astra M-06 / RC13-M-03): changeAccountPassword scopes remote keys to current wallet & commits unified sw atomically
  const chgSrc = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/settings/components/changeAccountPassword.vue'),
    'utf8'
  );
  assert.ok(chgSrc.includes('walletAccountIds'), 'Password change must scope remote key migration to current wallet accounts');
  assert.ok(chgSrc.includes('commitSingleAtomicRecord'), 'Password change must commit unified sw (accounts + remoteKeys) in a single atomic record');

  // 4. Bridge modal welcome gas drip note
  const bridgeModalSrc = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/clob/components/BscBridgeModal.vue'),
    'utf8'
  );
  assert.ok(bridgeModalSrc.includes('welcomeGasXpx'), 'BscBridgeModal must display dynamic welcomeGasXpx notice');
});

test('Stage 7.6: Sirius Mainnet first with 4 official API nodes (incl. lyrasithara), 12-char password hints & empty-book UI labels', () => {
  const profiles = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chainProfile.json'), 'utf8'));
  const keys = Object.keys(profiles);
  assert.strictEqual(keys[0], 'Sirius Mainnet', 'Sirius Mainnet must be the first default network profile');
  assert.ok(
    profiles['Sirius Mainnet'].apiNodes.includes('lyrasithara.xpxsirius.io'),
    'Sirius Mainnet chainProfile must include lyrasithara.xpxsirius.io'
  );
  assert.ok(
    profiles['Sirius Mainnet'].apiNodes.includes('arcturus.xpxsirius.io'),
    'Sirius Mainnet chainProfile must include arcturus.xpxsirius.io'
  );

  for (const loc of ['en.yaml', 'es.yaml', 'ru.yaml', 'zh.yaml']) {
    const src = fs.readFileSync(path.join(ROOT, 'src/assets/locales', loc), 'utf8');
    assert.ok(!src.includes("passwordErrMsg: 'Min. length 8'") && !src.includes("passwordErrMsg: '最小长度8'"), `${loc} must not display outdated 8-char password hint`);
    assert.ok(src.includes('12'), `${loc} must advertise 12-char minimum password length`);
  }

  const clobSrc = fs.readFileSync(
    path.join(ROOT, 'src/modules/services/submodule/clob/views/ViewClobExchange.vue'),
    'utf8'
  );
  assert.ok(clobSrc.includes('Spread: —'), 'Empty order book must show "Spread: —"');
  assert.ok(clobSrc.includes('No liquidity'), 'Empty bid/ask ratio bar must show "No liquidity"');
  assert.ok(clobSrc.includes('!hasConfirmedTrades'), 'Header price must label indicative reference price when 0 trades exist');
});
