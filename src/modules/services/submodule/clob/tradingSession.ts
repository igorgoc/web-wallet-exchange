/**
 * Memory-only trading session key holder with automatic inactivity lock.
 *
 * Security invariants:
 * - Decrypted private keys live STRICTLY in a single JS heap closure variable
 *   (never in sessionStorage, localStorage, IndexedDB, cookies, or duplicate Vue refs).
 * - Reloading the page always clears the key and requires re-entering the wallet password.
 * - Automatically locks and clears the key after `inactivityMs` (default: 20 minutes).
 * - One-time startup purge removes any legacy plaintext keys left in browser storage
 *   from earlier builds (`_sirius_dex_session_key_*`, `_clob_testnet_key_*`).
 */

export const DEFAULT_TRADING_SESSION_TIMEOUT_MS = 20 * 60 * 1000;

export const LEGACY_TRADING_KEY_PREFIXES = [
  '_sirius_dex_session_key_',
  '_clob_testnet_key_',
] as const;

export interface MemoryTradingSession {
  setKey(privateKeyHex: string, onExpire?: () => void): void;
  getKey(): string | null;
  clear(): void;
}

export function createMemoryTradingSession(
  inactivityMs: number = DEFAULT_TRADING_SESSION_TIMEOUT_MS
): MemoryTradingSession {
  let keyInMemory: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let expireHandler: (() => void) | undefined = undefined;

  function clear() {
    keyInMemory = null;
    expireHandler = undefined;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function scheduleExpiry() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    timer = setTimeout(() => {
      const cb = expireHandler;
      clear();
      if (typeof cb === 'function') {
        cb();
      }
    }, inactivityMs);
  }

  function setKey(privateKeyHex: string, onExpire?: () => void) {
    keyInMemory = privateKeyHex;
    expireHandler = onExpire;
    scheduleExpiry();
  }

  function getKey(): string | null {
    // Review L-1: Refresh inactivity timer on active key reads so timeout is true sliding inactivity
    if (keyInMemory !== null) {
      scheduleExpiry();
    }
    return keyInMemory;
  }

  return { setKey, getKey, clear };
}

/**
 * One-time startup purge of any pre-existing legacy plaintext trading session keys
 * left in sessionStorage (or localStorage) from previous builds.
 */
export function purgeLegacyTradingSessionKeys(
  sessionStore: Pick<Storage, 'length' | 'key' | 'removeItem'> | null =
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  localStore: Pick<Storage, 'length' | 'key' | 'removeItem'> | null =
    typeof localStorage !== 'undefined' ? localStorage : null
): number {
  let removed = 0;
  const sweep = (store: Pick<Storage, 'length' | 'key' | 'removeItem'> | null) => {
    if (!store) return;
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && LEGACY_TRADING_KEY_PREFIXES.some((prefix) => k.startsWith(prefix))) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        store.removeItem(k);
        removed += 1;
      }
    } catch (_) {}
  };
  sweep(sessionStore);
  sweep(localStore);
  return removed;
}
