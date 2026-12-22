/**
 * Hardened Salted Keystore KDF & Authenticated Encryption (Review C-1 & H-3)
 *
 * Replaces upstream `tsjs-xpx-chain-sdk`'s 20-round unsalted SHA3-256 KDF with:
 *  - Memory-hard `scrypt` (N=32768, r=8, p=1, dkLen=64) with a per-wallet random 16-byte salt
 *  - 32-byte AES-256-CBC encryption key + 32-byte HMAC-SHA256 authentication key (Encrypt-then-MAC)
 *  - Self-describing `"v2:<saltHex>:<macHex>:<cipherHex>"` envelope stored inside `account.encrypted`
 *    so all existing synchronous `(password, encrypted, iv)` call sites transparently support
 *    both legacy `pass:bip32` wallets and hardened `pass:scrypt-v2` wallets with zero lockouts.
 */

import CryptoJS from 'crypto-js';
import { ethers } from 'ethers';

export const KEYSTORE_ALGO_V2 = 'pass:scrypt-v2';
export const KEYSTORE_V2_PREFIX = 'v2:';

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_DKLEN = 64; // 32B AES-256 key + 32B HMAC-SHA256 key

/** Minimum 12 chars (at least one non-space; spaces/passphrases allowed) for new wallets & password changes (H-3). */
export const NEW_WALLET_PASSWORD_PATTERN = '^(?=.*\\S).{12,}$';
/** Minimum 8 chars (spaces allowed so both legacy 8-char passwords & new 12+ char passphrases unlock cleanly). */
export const LOGIN_PASSWORD_PATTERN = '^.{8,}$';

export interface EncryptedKeystoreV2 {
  algo: string;
  encrypted: string;
  iv: string;
}

export function isKeystoreV2(encrypted: unknown): boolean {
  return typeof encrypted === 'string' && encrypted.startsWith(KEYSTORE_V2_PREFIX);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = String(hex || '').replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2 !== 0) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeHexEqual(a: string, b: string): boolean {
  const s1 = String(a || '').toLowerCase();
  const s2 = String(b || '').toLowerCase();
  if (s1.length !== s2.length || s1.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

function deriveV2Keys(password: string, saltBytes: Uint8Array): { encKeyHex: string; macKeyHex: string } {
  const derivedHex = ethers
    .scryptSync(ethers.toUtf8Bytes(password), saltBytes, SCRYPT_N, SCRYPT_R, SCRYPT_P, SCRYPT_DKLEN)
    .replace(/^0x/i, '');
  return {
    encKeyHex: derivedHex.slice(0, 64),
    macKeyHex: derivedHex.slice(64, 128),
  };
}

function computeV2Mac(macKeyHex: string, saltHex: string, ivHex: string, cipherHex: string): string {
  const macInput = `v2|${saltHex.toLowerCase()}|${ivHex.toLowerCase()}|${cipherHex.toLowerCase()}`;
  return CryptoJS.HmacSHA256(macInput, CryptoJS.enc.Hex.parse(macKeyHex)).toString(CryptoJS.enc.Hex);
}

/**
 * Encrypts a 64-hex private key using salted scrypt + AES-256-CBC + HMAC-SHA256 (Encrypt-then-MAC).
 */
export function encryptPrivateKeyV2(password: string, privateKeyHex: string): EncryptedKeystoreV2 {
  const cleanPk = String(privateKeyHex || '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(cleanPk)) {
    throw new Error('Invalid 64-hex private key for v2 keystore encryption');
  }
  if (!password || typeof password !== 'string') {
    throw new Error('Password is required for v2 keystore encryption');
  }

  const saltBytes = ethers.randomBytes(16);
  const ivBytes = ethers.randomBytes(16);
  const saltHex = bytesToHex(saltBytes);
  const ivHex = bytesToHex(ivBytes);

  const { encKeyHex, macKeyHex } = deriveV2Keys(password, saltBytes);
  const encKeyWords = CryptoJS.enc.Hex.parse(encKeyHex);
  const ivWords = CryptoJS.enc.Hex.parse(ivHex);

  const encryptedObj = CryptoJS.AES.encrypt(CryptoJS.enc.Utf8.parse(cleanPk), encKeyWords, {
    iv: ivWords,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });
  const cipherHex = encryptedObj.ciphertext.toString(CryptoJS.enc.Hex);
  const macHex = computeV2Mac(macKeyHex, saltHex, ivHex, cipherHex);

  return {
    algo: KEYSTORE_ALGO_V2,
    encrypted: `${KEYSTORE_V2_PREFIX}${saltHex}:${macHex}:${cipherHex}`,
    iv: ivHex,
  };
}

/**
 * Decrypts a v2 keystore envelope after verifying its Encrypt-then-MAC HMAC-SHA256 tag.
 * Returns "" on wrong password, tampered ciphertext, or malformed envelope.
 */
export function decryptPrivateKeyV2(password: string, encrypted: string, ivHex: string): string {
  try {
    if (!password || !isKeystoreV2(encrypted) || !/^[0-9a-fA-F]{32}$/.test(String(ivHex || ''))) {
      return '';
    }
    const parts = encrypted.slice(KEYSTORE_V2_PREFIX.length).split(':');
    if (parts.length !== 3) return '';
    const [saltHex, macHex, cipherHex] = parts;
    if (
      !/^[0-9a-fA-F]{32}$/.test(saltHex) ||
      !/^[0-9a-fA-F]{64}$/.test(macHex) ||
      !/^[0-9a-fA-F]+$/.test(cipherHex) ||
      cipherHex.length % 32 !== 0
    ) {
      return '';
    }

    const saltBytes = hexToBytes(saltHex);
    const { encKeyHex, macKeyHex } = deriveV2Keys(password, saltBytes);
    const expectedMac = computeV2Mac(macKeyHex, saltHex, ivHex, cipherHex);
    if (!constantTimeHexEqual(expectedMac, macHex)) {
      return '';
    }

    const cipherParams = CryptoJS.lib.CipherParams.create({
      ciphertext: CryptoJS.enc.Hex.parse(cipherHex),
    });
    const decrypted = CryptoJS.AES.decrypt(cipherParams, CryptoJS.enc.Hex.parse(encKeyHex), {
      iv: CryptoJS.enc.Hex.parse(ivHex),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    });
    const plain = decrypted.toString(CryptoJS.enc.Utf8);
    if (!/^[0-9a-fA-F]{64}$/.test(plain)) {
      return '';
    }
    return plain;
  } catch (_) {
    return '';
  }
}
