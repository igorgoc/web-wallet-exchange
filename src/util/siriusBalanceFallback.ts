import { CANONICAL_CHAIN_PROFILE_PINS } from './chainProfileIntegrity';

const NEMESIS_EPOCH_MS = 1459468800 * 1000;
const DEFAULT_MAX_LAG_BLOCKS = 10;
const DEFAULT_MAX_TIP_AGE_MS = 10 * 60 * 1000;

export interface FallbackBalanceResult {
  ok: boolean;
  reason: string;
  endpoint: string | null;
  chainHeight: number | null;
  balances: { xpx: number; usdt: number; bnb: number } | null;
}

function parseSiriusU64(raw: any): number {
  if (typeof raw === 'number') return Number.isSafeInteger(raw) && raw >= 0 ? raw : NaN;
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    const n = Number(raw.trim());
    return Number.isSafeInteger(n) && n >= 0 ? n : NaN;
  }
  if (Array.isArray(raw) && raw.length === 2) {
    const lo = Number(raw[0]);
    const hi = Number(raw[1]);
    if (
      !Number.isSafeInteger(lo) ||
      !Number.isSafeInteger(hi) ||
      lo < 0 ||
      hi < 0 ||
      lo > 0xffffffff ||
      hi > 0xffffffff
    ) {
      return NaN;
    }
    return Number((BigInt(hi >>> 0) << BigInt(32)) | BigInt(lo >>> 0));
  }
  return NaN;
}

function parseMosaicIdHex(raw: any): string {
  if (Array.isArray(raw) && raw.length === 2) {
    const lo = Number(raw[0]);
    const hi = Number(raw[1]);
    if (
      !Number.isSafeInteger(lo) ||
      !Number.isSafeInteger(hi) ||
      lo < 0 ||
      hi < 0 ||
      lo > 0xffffffff ||
      hi > 0xffffffff
    ) {
      return '';
    }
    return ((hi >>> 0).toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0')).toUpperCase();
  }
  if (typeof raw === 'string') {
    const clean = raw.trim().toUpperCase().replace(/^0X/, '');
    return /^[0-9A-F]{16}$/.test(clean) ? clean : '';
  }
  return '';
}

function parseMosaicAmountAtomic(raw: any): bigint | null {
  if (Array.isArray(raw) && raw.length === 2) {
    const lo = Number(raw[0]);
    const hi = Number(raw[1]);
    if (
      !Number.isSafeInteger(lo) ||
      !Number.isSafeInteger(hi) ||
      lo < 0 ||
      hi < 0 ||
      lo > 0xffffffff ||
      hi > 0xffffffff
    ) {
      return null;
    }
    return (BigInt(hi >>> 0) << BigInt(32)) | BigInt(lo >>> 0);
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    return BigInt(raw.trim());
  }
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) {
    return BigInt(raw);
  }
  return null;
}

function extractCanonicalHost(rawEndpoint: string): string {
  const s = String(rawEndpoint || '').trim();
  if (!s) return '';
  try {
    const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    const u = new URL(withScheme);
    return u.hostname.toLowerCase();
  } catch (_) {
    return '';
  }
}

/**
 * S76-L-01: Build ordered, strictly network-scoped list of approved Sirius REST fallback URLs.
 * - On Mainnet (184): ONLY hosts in CANONICAL_CHAIN_PROFILE_PINS['Sirius Mainnet'].allowedApiHosts
 *   (arcturus, lyrasithara, betelgeuse, aldebaran), always HTTPS. Missing, testnet, or unapproved
 *   selected endpoints are safely ignored (preventing cross-network mismatch or stale betelgeuse lock-in).
 * - On Testnet 2 (168): ONLY hosts in CANONICAL_CHAIN_PROFILE_PINS['Sirius Testnet 2'].allowedApiHosts.
 */
export function buildApprovedSiriusFallbackUrls(
  networkId: number,
  selectedEndpoint?: string | null,
  protocol: 'https' | 'http' = 'https'
): string[] {
  const isMainnet = Number(networkId) === 184;
  const profileName = isMainnet ? 'Sirius Mainnet' : 'Sirius Testnet 2';
  const pin = CANONICAL_CHAIN_PROFILE_PINS[profileName];
  const approvedHosts = isMainnet
    ? Array.from(pin.allowedApiHosts)
    : ['api-2.testnet2.xpxsirius.io', 'api-1.testnet2.xpxsirius.io'].filter((h) =>
        pin.allowedApiHosts.includes(h)
      );

  const scheme = isMainnet ? 'https' : protocol === 'http' ? 'http' : 'https';
  const orderedHosts: string[] = [];
  const selectedHost = extractCanonicalHost(String(selectedEndpoint || ''));
  if (selectedHost && approvedHosts.includes(selectedHost)) {
    orderedHosts.push(selectedHost);
  }
  for (const h of approvedHosts) {
    if (!orderedHosts.includes(h)) orderedHosts.push(h);
  }
  return orderedHosts.map((h) => `${scheme}://${h}`);
}

/**
 * S76-L-01: Freshness- and network-aware direct Sirius REST balance fallback.
 * - Ranks approved endpoints by live /chain/height and drops lagging peers (> maxLagBlocks).
 * - Verifies /block/<height> network byte === networkId and wall-clock tip recency (<= maxTipAgeMs).
 * - NEVER returns misleading zero balances on stale tips, wrong network, HTTP 5xx, or malformed JSON;
 *   returns 0 balances ONLY when every queried verified fresh node agrees on HTTP 404.
 */
export async function fetchFreshSiriusFallbackBalances({
  address,
  networkId,
  selectedEndpoint = '',
  mosaicIds,
  fetchFn = fetch,
  maxLagBlocks = DEFAULT_MAX_LAG_BLOCKS,
  maxTipAgeMs = DEFAULT_MAX_TIP_AGE_MS,
  nowMs = Date.now(),
  protocol = 'https',
}: {
  address: string;
  networkId: number;
  selectedEndpoint?: string | null;
  mosaicIds: { xpx: string; usdt: string; bnb: string };
  fetchFn?: typeof fetch;
  maxLagBlocks?: number;
  maxTipAgeMs?: number;
  nowMs?: number;
  protocol?: 'https' | 'http';
}): Promise<FallbackBalanceResult> {
  const rawAddr = String(address || '').replace(/[- ]/g, '').trim().toUpperCase();
  const expectedNet = Number(networkId);
  if (!rawAddr || (expectedNet !== 184 && expectedNet !== 168)) {
    return { ok: false, reason: 'INVALID_ADDRESS_OR_NETWORK', endpoint: null, chainHeight: null, balances: null };
  }
  if ((expectedNet === 184 && !rawAddr.startsWith('X')) || (expectedNet === 168 && !rawAddr.startsWith('V'))) {
    return { ok: false, reason: 'ADDRESS_NETWORK_MISMATCH', endpoint: null, chainHeight: null, balances: null };
  }

  const candidateUrls = buildApprovedSiriusFallbackUrls(expectedNet, selectedEndpoint, protocol);
  if (candidateUrls.length === 0) {
    return { ok: false, reason: 'NO_APPROVED_ENDPOINTS', endpoint: null, chainHeight: null, balances: null };
  }

  // 1. Discover heights across all approved endpoints in parallel
  const heightProbes = await Promise.allSettled(
    candidateUrls.map(async (url, idx) => {
      const res = await fetchFn(`${url}/chain/height`);
      if (!res || !res.ok) throw new Error(`HTTP_${res ? res.status : 'ERR'}`);
      const json = await res.json();
      const height = parseSiriusU64(json && json.height);
      if (!Number.isFinite(height) || height <= 0) throw new Error('INVALID_HEIGHT');
      return { url, height, idx };
    })
  );

  const healthy: Array<{ url: string; height: number; idx: number }> = [];
  for (const r of heightProbes) {
    if (r.status === 'fulfilled') healthy.push(r.value);
  }
  if (healthy.length === 0) {
    return { ok: false, reason: 'NO_HEALTHY_NODES', endpoint: null, chainHeight: null, balances: null };
  }

  // 2. Verify /block/<height> network byte, header height, and wall-clock recency
  const blockChecks = await Promise.all(
    healthy.map(async (node) => {
      try {
        const res = await fetchFn(`${node.url}/block/${node.height}`);
        if (!res || !res.ok) return { node, ok: false };
        const json = await res.json();
        const blk = json && json.block;
        if (!blk || typeof blk !== 'object') return { node, ok: false };
        const hdrHeight = parseSiriusU64(blk.height);
        const hdrNetByte = (Number(blk.version) >>> 24) & 0xff;
        const relMs = parseSiriusU64(blk.timestamp);
        if (hdrHeight !== node.height || !Number.isFinite(Number(blk.version)) || hdrNetByte !== expectedNet) {
          return { node, ok: false };
        }
        if (!Number.isFinite(relMs) || relMs <= 0) return { node, ok: false };
        const ageMs = nowMs - (NEMESIS_EPOCH_MS + relMs);
        if (!Number.isFinite(ageMs) || ageMs > maxTipAgeMs || ageMs < -120_000) {
          return { node, ok: false };
        }
        return { node, ok: true };
      } catch (_) {
        return { node, ok: false };
      }
    })
  );

  const verifiedAll = blockChecks.filter((c) => c.ok).map((c) => c.node);
  if (verifiedAll.length === 0) {
    return { ok: false, reason: 'NO_FRESH_VERIFIED_NODES', endpoint: null, chainHeight: null, balances: null };
  }

  const maxVerifiedHeight = Math.max(...verifiedAll.map((n) => n.height));
  // Keep nodes within maxLagBlocks of highest verified tip, preserving preferred order on equal height
  const freshVerified = verifiedAll
    .filter((n) => maxVerifiedHeight - n.height <= maxLagBlocks)
    .sort((a, b) => (b.height !== a.height ? b.height - a.height : a.idx - b.idx));

  // 3. Query /account/<addr> across verified fresh nodes with 404 cross-check
  const xpxHex = String(mosaicIds.xpx || '').trim().toUpperCase();
  const usdtHex = String(mosaicIds.usdt || '').trim().toUpperCase();
  const bnbHex = String(mosaicIds.bnb || '').trim().toUpperCase();

  let notFoundCount = 0;
  let errorCount = 0;

  for (const node of freshVerified) {
    try {
      const res = await fetchFn(`${node.url}/account/${rawAddr}`);
      if (!res) {
        errorCount += 1;
        continue;
      }
      if (res.status === 404) {
        notFoundCount += 1;
        continue;
      }
      if (!res.ok) {
        errorCount += 1;
        continue;
      }
      const data = await res.json();
      const mosaics = data && data.account && Array.isArray(data.account.mosaics) ? data.account.mosaics : null;
      if (!mosaics) {
        errorCount += 1;
        continue;
      }

      let foundXpx = 0;
      let foundUsdt = 0;
      let foundBnb = 0;
      let malformed = false;
      for (const m of mosaics) {
        const idHex = parseMosaicIdHex(m && m.id);
        const amtAtomic = parseMosaicAmountAtomic(m && m.amount);
        if (!idHex || amtAtomic === null) {
          malformed = true;
          break;
        }
        const amt = Number(amtAtomic) / 1_000_000;
        if (xpxHex && idHex === xpxHex) foundXpx = amt;
        else if (usdtHex && idHex === usdtHex) foundUsdt = amt;
        else if (bnbHex && idHex === bnbHex) foundBnb = amt;
      }
      if (malformed) {
        errorCount += 1;
        continue;
      }
      return {
        ok: true,
        reason: 'OK',
        endpoint: node.url,
        chainHeight: node.height,
        balances: { xpx: foundXpx, usdt: foundUsdt, bnb: foundBnb },
      };
    } catch (_) {
      errorCount += 1;
    }
  }

  if (notFoundCount > 0 && errorCount === 0) {
    return {
      ok: true,
      reason: 'ACCOUNT_NOT_FOUND_NEW_WALLET',
      endpoint: freshVerified[0].url,
      chainHeight: freshVerified[0].height,
      balances: { xpx: 0, usdt: 0, bnb: 0 },
    };
  }

  return {
    ok: false,
    reason: 'ACCOUNT_LOOKUP_FAILED',
    endpoint: null,
    chainHeight: maxVerifiedHeight,
    balances: null,
  };
}
