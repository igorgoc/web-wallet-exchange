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
});
