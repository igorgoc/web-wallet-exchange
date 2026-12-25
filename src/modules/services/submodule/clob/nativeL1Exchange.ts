/**
 * Client-side Sirius Native L1 Exchange (catapult.plugins.exchange) Transaction Builder & Signer
 *
 * 100% Non-Custodial:
 * - Converts unsigned `txPlan` descriptors from `/api/l1-exchange/quote` and `/api/l1-exchange/cancel-plan`
 *   into native Catapult SDK transactions (`ExchangeOfferTransaction`, `AddExchangeOfferTransaction`,
 *   `RemoveExchangeOfferTransaction`, or bundled `AggregateCompleteTransaction`).
 * - Signs locally in-browser with the user's Main Wallet Account (`preV2Sign` / `sign`).
 * - Broadcasts signed hex payload via `/api/l1-exchange/announce`.
 */

import {
  Account,
  AddExchangeOffer,
  AddExchangeOfferTransaction,
  Address,
  AggregateTransaction,
  CosignatureTransaction,
  Deadline,
  ExchangeOffer,
  ExchangeOfferTransaction,
  ExchangeOfferType,
  Mosaic,
  MosaicId,
  NetworkType,
  PlainMessage,
  PublicAccount,
  RawAddress,
  RemoveExchangeOffer,
  RemoveExchangeOfferTransaction,
  SignedTransaction,
  TransactionMapping,
  TransferTransaction,
  UInt64,
} from 'tsjs-xpx-chain-sdk';

// F-01: Canonical Sirius network invariants & hard client-side signing caps (zero blind signing!)
const CANONICAL_GEN_HASH_BY_NET: Record<number, string> = {
  168: '56D112C98F7A7E34D1AEDC4BD01BC06CA2276DD546A93E36690B785E82439CA9', // Testnet 2
  184: '10540AD3A1BF46B1A05D8B1CF0252BC9FB2E0B53CFD748262B0CE341CEAFEB6B', // Mainnet
};
const CANONICAL_XPX_MOSAIC_BY_NET: Record<number, string> = {
  168: '13BFC518E40549D7',
  184: '402B2F579FAEBC59',
};
const CANONICAL_PAIR_MOSAICS_BY_NET: Record<number, { usdt: string; bnb: string }> = {
  168: {
    usdt: '4430AEFEF7E15D0C',
    bnb: '3CC1D3CE7447B6F9',
  },
  184: {
    usdt: String((import.meta as any).env?.VITE_SIRIUS_MAINNET_USDT_MOSAIC_ID || '')
      .replace(/^0x/i, '')
      .trim()
      .toUpperCase(),
    bnb: String((import.meta as any).env?.VITE_SIRIUS_MAINNET_BNB_MOSAIC_ID || '')
      .replace(/^0x/i, '')
      .trim()
      .toUpperCase(),
  },
};
const FORBIDDEN_MAINNET_UI_FEE_RECIPIENTS = new Set<string>([
  'XB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F537V4JZ', // Derived from Testnet default fee collector pubkey — never allow on Mainnet
]);
function parsePinnedMainnetFeeCollector(raw: unknown): string[] {
  const addr = String(raw || '').replace(/[- ]/g, '').trim().toUpperCase();
  if (!addr || !/^X[A-Z2-7]{39}$/.test(addr) || FORBIDDEN_MAINNET_UI_FEE_RECIPIENTS.has(addr)) {
    return [];
  }
  try {
    const decoded = RawAddress.stringToAddress(addr);
    if (decoded[0] !== 184 || !RawAddress.isValidAddress(decoded)) return [];
  } catch (_) {
    return [];
  }
  return [addr];
}
const OFFICIAL_UI_FEE_RECIPIENTS_BY_NET: Record<number, string[]> = {
  168: ['VB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F5WLG4XE'],
  184: parsePinnedMainnetFeeCollector((import.meta as any).env?.VITE_MAINNET_FEE_COLLECTOR_ADDRESS),
};
// Hunt #11 C-1: Client-pinned canonical Sirius bridge burn recipient addresses (NEVER trust /api/bridge/info!)
const CANONICAL_SIRIUS_BRIDGE_ADDRESS_BY_NET: Record<number, string> = {
  168: 'VC46DFR25R5EWJWR32E4TFOYC57VXFNPKAASJTLV',
  184: String((import.meta as any).env?.VITE_SIRIUS_MAINNET_BRIDGE_ADDRESS || '')
    .replace(/[- ]/g, '')
    .trim()
    .toUpperCase(),
};
const FORBIDDEN_MAINNET_MOSAICS = new Set<string>([
  '7525381A171D1E44',
  '1E5C5FADEC7B34DD',
  '4430AEFEF7E15D0C',
  '3CC1D3CE7447B6F9',
  '13BFC518E40549D7',
  '402B2F579FAEBC59',
]);
const CLIENT_MAX_TX_FEE_ATOMIC = BigInt(2_000_000);         // Hard 2 XPX outer maxFee ceiling
const CLIENT_MAX_GASLESS_FEE_ATOMIC = BigInt(600_000);      // Hard 0.60 XPX outer sponsor fee ceiling
const CLIENT_MAX_GASLESS_REPAY_ATOMIC = BigInt(1_000_000);  // Hard 1 XPX max payback ceiling
const CLIENT_MAX_UI_FEE_ATOMIC = BigInt(10_000_000);        // Hard 10 XPX UI fee safety cap
const TX_TYPE_TRANSFER = 16724;
const TX_TYPE_AGGREGATE_COMPLETE = 16705;
const TX_TYPE_EXCHANGE_OFFER = 16989;

function u64ToBigInt(u64Obj: any): bigint {
  if (u64Obj === null || u64Obj === undefined) {
    throw new Error('Malformed UInt64 field: null or undefined');
  }
  if (typeof u64Obj.toHex === 'function') return BigInt('0x' + u64Obj.toHex());
  if (typeof u64Obj.compact === 'function') {
    const v = u64Obj.compact();
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
      throw new Error(`Invalid UInt64 compact value: ${v}`);
    }
    return BigInt(v);
  }
  if (Array.isArray(u64Obj) && u64Obj.length === 2) {
    return (BigInt(u64Obj[1] >>> 0) << BigInt(32)) + BigInt(u64Obj[0] >>> 0);
  }
  if (typeof u64Obj === 'number') {
    if (!Number.isSafeInteger(u64Obj) || u64Obj < 0) {
      throw new Error(`Invalid numeric UInt64 value: ${u64Obj}`);
    }
    return BigInt(u64Obj);
  }
  if (typeof u64Obj === 'string' && /^\d+$/.test(u64Obj.trim())) {
    return BigInt(u64Obj.trim());
  }
  throw new Error('Unsupported UInt64 shape in decoded transaction');
}

export interface L1TxDescriptor {
  kind: 'EXCHANGE_OFFER' | 'ADD_EXCHANGE_OFFER' | 'REMOVE_EXCHANGE_OFFER' | 'TRANSFER_UI_FEE';
  entityType: number;
  version?: number;
  offers?: Array<{
    mosaicId: string;
    mosaicAmount?: string;
    cost?: string;
    type?: number;
    offerType?: number;
    ownerPublicKey?: string;
    duration?: string;
  }>;
  recipientAddress?: string;
  mosaicId?: string;
  amountAtomic?: string;
  message?: string;
}

export interface L1TxPlan {
  networkType: number;
  generationHash: string;
  bundleType: string;
  maxFeeAtomic: string;
  transactions: L1TxDescriptor[];
}

const MAX_UINT64 = BigInt('18446744073709551615'); // 2^64 - 1

function uint64FromDecimalStr(val: string | number): UInt64 {
  const s = String(val ?? '').trim();
  if (!/^\d+$/.test(s)) {
    throw new Error(`Invalid unsigned integer value for UInt64: ${s}`);
  }
  const bi = BigInt(s);
  if (bi > MAX_UINT64) {
    throw new Error(`UInt64 overflow: ${s} exceeds 2^64 - 1`);
  }
  const mask = BigInt(0xffffffff);
  const shift = BigInt(32);
  const low = Number(bi & mask);
  const high = Number((bi >> shift) & mask);
  return new UInt64([low, high]);
}

function parseOfferTypeStrict(raw: number | string | undefined): ExchangeOfferType {
  if (raw === undefined || raw === null) {
    throw new Error('Missing Catapult ExchangeOfferType');
  }
  if (typeof raw === 'number') {
    if (raw === 1) return ExchangeOfferType.BUY_OFFER;
    if (raw === 0) return ExchangeOfferType.SELL_OFFER;
    throw new Error(`Invalid Catapult ExchangeOfferType: ${raw} (expected 0=SELL_OFFER or 1=BUY_OFFER)`);
  }
  if (typeof raw === 'string') {
    if (raw === '1') return ExchangeOfferType.BUY_OFFER;
    if (raw === '0') return ExchangeOfferType.SELL_OFFER;
  }
  throw new Error(`Invalid Catapult ExchangeOfferType: ${raw} (expected 0=SELL_OFFER or 1=BUY_OFFER)`);
}

function uint64PositiveFromDecimalStr(val: string | number, label: string): UInt64 {
  const s = String(val ?? '').trim();
  if (!/^\d+$/.test(s) || BigInt(s) <= BigInt(0)) {
    throw new Error(`Security refusal: ${label} must be a positive integer (got ${s || 'empty'})`);
  }
  return uint64FromDecimalStr(s);
}

export const MAX_OFFER_DURATION_BLOCKS = BigInt(57600); // ~10 days at 15s/block (matches backend native_l1_exchange.js)

/**
 * rc-13 (Astra L-01): Enforce canonical positive integer offer duration bounded to [1, 57600] blocks.
 * Rejects zero, negative, fractional, hex, leading-zero non-canonical, and excessive durations before SDK construction.
 */
export function parseBoundedOfferDuration(val: unknown, label = 'offer duration'): bigint {
  const s = String(val ?? '').trim();
  if (!/^[1-9]\d*$/.test(s)) {
    throw new Error(`Security refusal: ${label} must be a canonical positive integer (got ${s || 'empty'})`);
  }
  const bi = BigInt(s);
  if (bi <= BigInt(0) || bi > MAX_OFFER_DURATION_BLOCKS) {
    throw new Error(
      `Security refusal: ${label} (${bi.toString()}) exceeds maximum allowed duration (${MAX_OFFER_DURATION_BLOCKS.toString()} blocks)`
    );
  }
  return bi;
}

/**
 * rc-13 (Astra M-07): Convert a finite positive JS number (including scientific notation like 1.4e-7)
 * into an exact BigInt rational { num, den } with zero floating-point multiplication drift.
 */
function parsePositiveDecimalToRational(value: number): { num: bigint; den: bigint } {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Security refusal: expected positive finite price (got ${value})`);
  }
  const raw = String(value).trim().toLowerCase();
  const [mantissa, expPart] = raw.split('e');
  const exp = expPart ? parseInt(expPart, 10) : 0;
  const dotIdx = mantissa.indexOf('.');
  let digits = dotIdx === -1 ? mantissa : mantissa.slice(0, dotIdx) + mantissa.slice(dotIdx + 1);
  const fracLen = dotIdx === -1 ? 0 : mantissa.length - dotIdx - 1;
  digits = digits.replace(/^0+/, '') || '0';
  const netExp = exp - fracLen;
  let num = BigInt(digits);
  let den = BigInt(1);
  if (netExp >= 0) {
    num *= BigInt('1' + '0'.repeat(netExp));
  } else {
    den *= BigInt('1' + '0'.repeat(-netExp));
  }
  if (num <= BigInt(0) || den <= BigInt(0)) {
    throw new Error(`Security refusal: non-positive price rational for ${value}`);
  }
  return { num, den };
}

function buildSingleTransaction(desc: L1TxDescriptor, netType: NetworkType, maxFee: UInt64) {
  if (desc.kind === 'EXCHANGE_OFFER') {
    if (!Array.isArray(desc.offers) || desc.offers.length === 0) {
      throw new Error('Security refusal: EXCHANGE_OFFER plan contains no offers');
    }
    const offers = desc.offers.map(
      (o) =>
        new ExchangeOffer(
          new MosaicId(o.mosaicId),
          uint64PositiveFromDecimalStr(o.mosaicAmount ?? '', 'offer mosaicAmount'),
          uint64PositiveFromDecimalStr(o.cost ?? '', 'offer cost'),
          parseOfferTypeStrict(o.type),
          PublicAccount.createFromPublicKey(String(o.ownerPublicKey || ''), netType)
        )
    );
    return ExchangeOfferTransaction.create(Deadline.create(), offers, netType, maxFee);
  }

  if (desc.kind === 'ADD_EXCHANGE_OFFER') {
    if (!Array.isArray(desc.offers) || desc.offers.length === 0) {
      throw new Error('Security refusal: ADD_EXCHANGE_OFFER plan contains no offers');
    }
    const offers = desc.offers.map(
      (o) =>
        new AddExchangeOffer(
          new MosaicId(o.mosaicId),
          uint64PositiveFromDecimalStr(o.mosaicAmount ?? '', 'add offer mosaicAmount'),
          uint64PositiveFromDecimalStr(o.cost ?? '', 'add offer cost'),
          parseOfferTypeStrict(o.type),
          uint64FromDecimalStr(parseBoundedOfferDuration(o.duration, 'offer duration').toString())
        )
    );
    return AddExchangeOfferTransaction.create(Deadline.create(), offers, netType, maxFee);
  }

  if (desc.kind === 'REMOVE_EXCHANGE_OFFER') {
    if (!Array.isArray(desc.offers) || desc.offers.length === 0) {
      throw new Error('Security refusal: REMOVE_EXCHANGE_OFFER plan contains no offers');
    }
    const offers = desc.offers.map(
      (o) =>
        new RemoveExchangeOffer(
          new MosaicId(o.mosaicId),
          parseOfferTypeStrict(o.offerType ?? o.type)
        )
    );
    return RemoveExchangeOfferTransaction.create(Deadline.create(), offers, netType, maxFee);
  }

  if (desc.kind === 'TRANSFER_UI_FEE') {
    return TransferTransaction.create(
      Deadline.create(),
      Address.createFromRawAddress(String(desc.recipientAddress || '')),
      [new Mosaic(new MosaicId(String(desc.mosaicId || '')), uint64PositiveFromDecimalStr(desc.amountAtomic || '0', 'UI fee amount'))],
      PlainMessage.create(String(desc.message || 'SiriusDEX Fee').slice(0, 128)),
      netType,
      maxFee
    );
  }

  throw new Error(`Unsupported L1 transaction descriptor kind: ${(desc as any).kind}`);
}

export interface L1TradeEconomicBounds {
  intent?: 'TRADE';
  pair?: string;
  side: 'BUY' | 'SELL';
  orderType?: 'LIMIT' | 'MARKET' | 'POST_ONLY';
  limitPrice: number;
  requestedBaseAtomic: string | number | bigint;
  is2Hop?: boolean;
  allowReplace?: boolean;
  expectedMosaicId?: string | null;
  expectedHop1MosaicId?: string | null;
  expectedHop2MosaicId?: string | null;
  expectedUiFeeAtomic?: string | number | bigint | null;
  summary?: {
    sweepBaseAtomic?: string | number;
    sweepQuoteAtomic?: string | number;
    remainderBaseAtomic?: string | number;
    averageFillPrice?: number;
  } | null;
}

export interface L1CancelIntentBounds {
  intent: 'CANCEL';
  pair?: string;
  side?: 'BUY' | 'SELL';
  expectedMosaicId?: string | null;
  expectedOfferType?: number | null;
}

export type L1SignIntentBounds = L1TradeEconomicBounds | L1CancelIntentBounds;

function resolveCanonicalPairMosaics(pairRaw: string | undefined, signerNetType: number): {
  is2Hop: boolean;
  quoteMosaicId: string;
  usdtMosaicId: string;
  bnbMosaicId: string;
} {
  const netMosaics = CANONICAL_PAIR_MOSAICS_BY_NET[signerNetType];
  if (!netMosaics) {
    throw new Error(`Security refusal: no canonical mosaic pin table for Sirius networkType (${signerNetType})`);
  }
  const p = String(pairRaw || '').trim().toLowerCase().replace('/', '_');
  if (p === 'xpx_usdt') {
    if (!/^[0-9A-F]{16}$/.test(netMosaics.usdt) || (signerNetType === 184 && FORBIDDEN_MAINNET_MOSAICS.has(netMosaics.usdt))) {
      throw new Error(`Security refusal: canonical USDT mosaicId is not configured for networkType (${signerNetType})`);
    }
    return { is2Hop: false, quoteMosaicId: netMosaics.usdt, usdtMosaicId: netMosaics.usdt, bnbMosaicId: netMosaics.bnb };
  }
  if (p === 'xpx_bnb') {
    if (!/^[0-9A-F]{16}$/.test(netMosaics.bnb) || (signerNetType === 184 && FORBIDDEN_MAINNET_MOSAICS.has(netMosaics.bnb))) {
      throw new Error(`Security refusal: canonical BNB mosaicId is not configured for networkType (${signerNetType})`);
    }
    return { is2Hop: false, quoteMosaicId: netMosaics.bnb, usdtMosaicId: netMosaics.usdt, bnbMosaicId: netMosaics.bnb };
  }
  if (p === 'bnb_usdt') {
    if (
      !/^[0-9A-F]{16}$/.test(netMosaics.usdt) ||
      !/^[0-9A-F]{16}$/.test(netMosaics.bnb) ||
      netMosaics.usdt === netMosaics.bnb ||
      (signerNetType === 184 && (FORBIDDEN_MAINNET_MOSAICS.has(netMosaics.usdt) || FORBIDDEN_MAINNET_MOSAICS.has(netMosaics.bnb)))
    ) {
      throw new Error(`Security refusal: canonical BNB/USDT mosaicIds are not configured for networkType (${signerNetType})`);
    }
    return { is2Hop: true, quoteMosaicId: netMosaics.usdt, usdtMosaicId: netMosaics.usdt, bnbMosaicId: netMosaics.bnb };
  }
  throw new Error(`Security refusal: unsupported or missing trading pair for mosaic pinning (${pairRaw || 'empty'})`);
}

/**
 * Hunt #6 H-1 + Hunt #7 H-2 + Hunt #10 M-7 + Hunt #11 C-2 (rc-5 strict):
 * Mandatory client-side intent, canonical mosaic pinning, ExchangeOfferType direction pinning,
 * client-derived requestedBaseAtomic upper bound, AND mandatory price/slippage bound on ALL trades.
 */
function assertTxPlanEconomicBounds(txPlan: L1TxPlan, bounds: L1SignIntentBounds, signerNetType: number) {
  if (!bounds || typeof bounds !== 'object') {
    throw new Error('Security refusal: buildAndSignL1TxPlan requires explicit intent/economicBounds before signing');
  }

  // Strict CANCEL intent: ONLY REMOVE_EXCHANGE_OFFER descriptors allowed — zero trades, adds, or transfers!
  if (bounds.intent === 'CANCEL') {
    let expMosaic = bounds.expectedMosaicId ? String(bounds.expectedMosaicId).replace(/^0x/i, '').trim().toUpperCase() : '';
    if (bounds.pair) {
      const resolved = resolveCanonicalPairMosaics(bounds.pair, signerNetType);
      if (expMosaic && expMosaic !== resolved.quoteMosaicId) {
        throw new Error(`Security refusal: CANCEL expectedMosaicId (${expMosaic}) disagrees with canonical pair mosaic (${resolved.quoteMosaicId})`);
      }
      expMosaic = resolved.quoteMosaicId;
    }
    if (!/^[0-9A-F]{16}$/.test(expMosaic)) {
      throw new Error('Security refusal: CANCEL intent requires canonical pair or pinned 16-hex expectedMosaicId');
    }
    let resolvedExpOfferType: number | null =
      bounds.expectedOfferType === 0 || bounds.expectedOfferType === 1 ? Number(bounds.expectedOfferType) : null;
    if (resolvedExpOfferType === null && bounds.side) {
      const cancelSide = String(bounds.side).trim().toUpperCase();
      if (cancelSide === 'BUY') resolvedExpOfferType = ExchangeOfferType.SELL_OFFER;
      else if (cancelSide === 'SELL') resolvedExpOfferType = ExchangeOfferType.BUY_OFFER;
    }
    if (resolvedExpOfferType !== 0 && resolvedExpOfferType !== 1) {
      throw new Error('Security refusal: CANCEL intent requires explicit side (BUY/SELL) or expectedOfferType (0/1)');
    }
    for (const desc of txPlan.transactions) {
      if (desc.kind !== 'REMOVE_EXCHANGE_OFFER') {
        throw new Error(
          `Security refusal: CANCEL intent cannot sign unexpected transaction kind (${String((desc as any)?.kind || 'unknown')})`
        );
      }
      if (!Array.isArray(desc.offers) || desc.offers.length === 0) {
        throw new Error('Security refusal: CANCEL REMOVE_EXCHANGE_OFFER descriptor contains no offers');
      }
      for (const o of desc.offers) {
        if (String(o?.mosaicId || '').replace(/^0x/i, '').trim().toUpperCase() !== expMosaic) {
          throw new Error(`Security refusal: CANCEL mosaicId (${o?.mosaicId}) does not match expected (${expMosaic})`);
        }
        const t = parseOfferTypeStrict(o?.offerType ?? o?.type);
        if (t !== resolvedExpOfferType) {
          throw new Error(`Security refusal: CANCEL offerType (${t}) does not match expected (${resolvedExpOfferType})`);
        }
      }
    }
    return;
  }

  const side = String(bounds.side || '').toUpperCase();
  if (side !== 'BUY' && side !== 'SELL') {
    throw new Error(`Security refusal: TRADE intent requires BUY or SELL side (got "${bounds.side}")`);
  }
  const normOrderType = String(bounds.orderType || 'LIMIT').trim().toUpperCase();
  const isMarket = normOrderType === 'MARKET';
  const isPostOnly = normOrderType === 'POST_ONLY';
  const limitPrice = Number(bounds.limitPrice);
  if (!Number.isFinite(limitPrice) || limitPrice <= 0) {
    throw new Error('Security refusal: TRADE intent requires a positive limitPrice / slippage bound');
  }
  const { num: limitNum, den: limitDen } = parsePositiveDecimalToRational(limitPrice);
  const reqBaseRaw =
    typeof bounds.requestedBaseAtomic === 'bigint'
      ? bounds.requestedBaseAtomic.toString()
      : String(bounds.requestedBaseAtomic ?? '').trim();
  if (!/^\d+$/.test(reqBaseRaw) || BigInt(reqBaseRaw) <= BigInt(0)) {
    throw new Error('Security refusal: TRADE intent requires positive integer user requestedBaseAtomic');
  }
  const reqBaseBi = BigInt(reqBaseRaw);
  const is2Hop = Boolean(bounds.is2Hop);
  if (isPostOnly && is2Hop) {
    throw new Error('Security refusal: POST_ONLY intent is not allowed on 2-hop swaps');
  }
  const allowReplace = Boolean(bounds.allowReplace) && !isMarket && !is2Hop;
  const summary = bounds.summary || null;

  // Hunt #11 C-2: Pin Catapult ExchangeOfferType directions for 1-hop maker/taker descriptors!
  // On XPX/Quote pairs:
  //   - Taker BUY XPX sweeps Maker ASKs (Catapult BUY_OFFER = 1); Maker resting BUY posts Catapult SELL_OFFER = 0
  //   - Taker SELL XPX sweeps Maker BIDs (Catapult SELL_OFFER = 0); Maker resting SELL posts Catapult BUY_OFFER = 1
  const expected1HopSweepOfferType = side === 'BUY' ? ExchangeOfferType.BUY_OFFER : ExchangeOfferType.SELL_OFFER;
  const expected1HopMakerOfferType = side === 'BUY' ? ExchangeOfferType.SELL_OFFER : ExchangeOfferType.BUY_OFFER;

  // Hunt #10 M-7: Pin canonical expected mosaicId(s) from user pair or explicit expected mosaic parameters!
  let pinnedDirectMosaic = bounds.expectedMosaicId
    ? String(bounds.expectedMosaicId).replace(/^0x/i, '').trim().toUpperCase()
    : '';
  let pinnedHop1Mosaic = bounds.expectedHop1MosaicId
    ? String(bounds.expectedHop1MosaicId).replace(/^0x/i, '').trim().toUpperCase()
    : '';
  let pinnedHop2Mosaic = bounds.expectedHop2MosaicId
    ? String(bounds.expectedHop2MosaicId).replace(/^0x/i, '').trim().toUpperCase()
    : '';

  if (bounds.pair) {
    const resolved = resolveCanonicalPairMosaics(bounds.pair, signerNetType);
    if (resolved.is2Hop !== is2Hop) {
      throw new Error(
        `Security refusal: pair (${bounds.pair}) hop mode (${resolved.is2Hop ? '2-hop' : '1-hop'}) disagrees with is2Hop (${is2Hop})`
      );
    }
    if (!is2Hop) {
      if (pinnedDirectMosaic && pinnedDirectMosaic !== resolved.quoteMosaicId) {
        throw new Error(`Security refusal: expectedMosaicId (${pinnedDirectMosaic}) disagrees with canonical pair mosaic (${resolved.quoteMosaicId})`);
      }
      pinnedDirectMosaic = resolved.quoteMosaicId;
    } else {
      // BUY BNB: Hop 1 spends USDT -> XPX, Hop 2 spends XPX -> BNB
      // SELL BNB: Hop 1 spends BNB -> XPX, Hop 2 spends XPX -> USDT
      const canonH1 = side === 'BUY' ? resolved.usdtMosaicId : resolved.bnbMosaicId;
      const canonH2 = side === 'BUY' ? resolved.bnbMosaicId : resolved.usdtMosaicId;
      if ((pinnedHop1Mosaic && pinnedHop1Mosaic !== canonH1) || (pinnedHop2Mosaic && pinnedHop2Mosaic !== canonH2)) {
        throw new Error('Security refusal: expectedHop mosaicId disagrees with canonical 2-hop pair mosaics');
      }
      pinnedHop1Mosaic = canonH1;
      pinnedHop2Mosaic = canonH2;
    }
  }
  if (!is2Hop && !/^[0-9A-F]{16}$/.test(pinnedDirectMosaic)) {
    throw new Error('Security refusal: 1-hop TRADE requires canonical pair or pinned 16-hex expectedMosaicId');
  }
  if (is2Hop && (!/^[0-9A-F]{16}$/.test(pinnedHop1Mosaic) || !/^[0-9A-F]{16}$/.test(pinnedHop2Mosaic))) {
    throw new Error('Security refusal: 2-hop TRADE requires canonical pair or pinned hop1/hop2 mosaicIds');
  }

  let totalSweepXpx = BigInt(0);
  let totalSweepQuote = BigInt(0);
  let totalAddXpx = BigInt(0);
  let totalUiFeeXpx = BigInt(0);
  const exchangeDescs: L1TxDescriptor[] = [];

  for (const desc of txPlan.transactions) {
    if (desc.kind === 'TRANSFER_UI_FEE') {
      const feeRaw = String(desc.amountAtomic || '0').trim();
      if (/^\d+$/.test(feeRaw)) {
        totalUiFeeXpx += BigInt(feeRaw);
      }
      continue;
    }

    if (desc.kind === 'REMOVE_EXCHANGE_OFFER') {
      if (is2Hop || !allowReplace) {
        throw new Error('Security refusal: unexpected REMOVE_EXCHANGE_OFFER inside non-replace TRADE plan');
      }
      if (!Array.isArray(desc.offers) || desc.offers.length === 0) {
        throw new Error('Security refusal: replace REMOVE_EXCHANGE_OFFER contains no offers');
      }
      for (const o of desc.offers) {
        const legMosaic = String(o?.mosaicId || '').replace(/^0x/i, '').trim().toUpperCase();
        if (legMosaic !== pinnedDirectMosaic) {
          throw new Error(
            `Security refusal: replace REMOVE_EXCHANGE_OFFER mosaicId (${legMosaic}) does not match pinned pair mosaic (${pinnedDirectMosaic})`
          );
        }
        const remType = parseOfferTypeStrict(o?.offerType ?? o?.type);
        if (remType !== expected1HopMakerOfferType) {
          throw new Error(
            `Security refusal: replace REMOVE_EXCHANGE_OFFER offerType (${remType}) does not match ${side} resting offerType (${expected1HopMakerOfferType})`
          );
        }
      }
      continue;
    }

    if (desc.kind === 'EXCHANGE_OFFER' && Array.isArray(desc.offers)) {
      if (isPostOnly) {
        throw new Error('Security refusal: POST_ONLY trade plan cannot contain taker EXCHANGE_OFFER legs');
      }
      if (desc.offers.length === 0) {
        throw new Error('Security refusal: EXCHANGE_OFFER descriptor contains no offers');
      }
      exchangeDescs.push(desc);
      for (const o of desc.offers) {
        const legMosaic = String(o.mosaicId || '').replace(/^0x/i, '').trim().toUpperCase();
        const mAmt = BigInt(String(o.mosaicAmount || '0'));
        const cost = BigInt(String(o.cost || '0'));
        if (mAmt <= BigInt(0) || cost <= BigInt(0)) {
          throw new Error('Security refusal: EXCHANGE_OFFER leg has non-positive amount or cost');
        }
        const legOfferType = parseOfferTypeStrict(o.type);
        if (!is2Hop) {
          if (legMosaic !== pinnedDirectMosaic) {
            throw new Error(
              `Security refusal: EXCHANGE_OFFER mosaicId (${legMosaic}) does not match pinned pair mosaic (${pinnedDirectMosaic})`
            );
          }
          if (legOfferType !== expected1HopSweepOfferType) {
            throw new Error(
              `Security refusal: EXCHANGE_OFFER offerType (${legOfferType}) is side-flipped for ${side} order (expected ${expected1HopSweepOfferType})`
            );
          }
          totalSweepQuote += mAmt;
          totalSweepXpx += cost;
          // rc-13 (Astra M-07): Exact fixed-point BigInt rational price check against explicit user limitPrice!
          // Direct pair: both XPX and quote mosaic (wUSDT / wBNB) have 6 decimals, so quote/XPX = mAmt/cost.
          // Allow at most 1 atomic unit of integer quantization (NO hidden 0.5% worse-price allowance!).
          if (side === 'BUY' && mAmt * limitDen > cost * limitNum + limitDen) {
            const legPrice = Number(mAmt) / Number(cost);
            throw new Error(
              `Security refusal: BUY leg price (${legPrice}) exceeds user limitPrice (${limitPrice})`
            );
          }
          if (side === 'SELL' && (mAmt + BigInt(1)) * limitDen < cost * limitNum) {
            const legPrice = Number(mAmt) / Number(cost);
            throw new Error(
              `Security refusal: SELL leg price (${legPrice}) is below user limitPrice (${limitPrice})`
            );
          }
        }
      }
    } else if (desc.kind === 'ADD_EXCHANGE_OFFER' && Array.isArray(desc.offers)) {
      if (is2Hop) {
        throw new Error('Security refusal: 2-hop swap plan cannot contain ADD_EXCHANGE_OFFER');
      }
      if (isMarket) {
        throw new Error('Security refusal: MARKET trade plan cannot post resting ADD_EXCHANGE_OFFER');
      }
      if (desc.offers.length === 0) {
        throw new Error('Security refusal: ADD_EXCHANGE_OFFER descriptor contains no offers');
      }
      for (const o of desc.offers) {
        const legMosaic = String(o.mosaicId || '').replace(/^0x/i, '').trim().toUpperCase();
        if (legMosaic !== pinnedDirectMosaic) {
          throw new Error(
            `Security refusal: ADD_EXCHANGE_OFFER mosaicId (${legMosaic}) does not match pinned pair mosaic (${pinnedDirectMosaic})`
          );
        }
        const addOfferType = parseOfferTypeStrict(o.type);
        if (addOfferType !== expected1HopMakerOfferType) {
          throw new Error(
            `Security refusal: ADD_EXCHANGE_OFFER offerType (${addOfferType}) is side-flipped for ${side} order (expected ${expected1HopMakerOfferType})`
          );
        }
        // rc-13 (Astra L-01): Enforce bounded canonical resting-order duration [1, 57600] blocks!
        const parsedDur = parseBoundedOfferDuration(o.duration, 'ADD_EXCHANGE_OFFER duration');
        if ((bounds as any).expectedDurationBlocks !== undefined && (bounds as any).expectedDurationBlocks !== null) {
          const expDur = parseBoundedOfferDuration((bounds as any).expectedDurationBlocks, 'expectedDurationBlocks');
          if (parsedDur !== expDur) {
            throw new Error(
              `Security refusal: ADD_EXCHANGE_OFFER duration (${parsedDur.toString()}) disagrees with user expectedDurationBlocks (${expDur.toString()})`
            );
          }
        }
        const mAmt = BigInt(String(o.mosaicAmount || '0'));
        const cost = BigInt(String(o.cost || '0'));
        if (mAmt <= BigInt(0) || cost <= BigInt(0)) {
          throw new Error('Security refusal: ADD_EXCHANGE_OFFER leg has non-positive amount or cost');
        }
        totalAddXpx += cost;
        // rc-13 (Astra M-07): Exact fixed-point BigInt rational limit check on resting offer (ZERO hidden 1% worse-price slack!).
        // BUY resting offers floor quote so mAmt/cost <= limitPrice (except unavoidable 1-micro floor when cost*limit < 1).
        // SELL resting offers ceil quote so mAmt/cost >= limitPrice strictly.
        if (side === 'BUY' && mAmt > BigInt(1) && mAmt * limitDen > cost * limitNum) {
          const legPrice = Number(mAmt) / Number(cost);
          throw new Error(
            `Security refusal: resting BUY offer price (${legPrice}) exceeds user limitPrice (${limitPrice})`
          );
        }
        if (side === 'SELL' && mAmt * limitDen < cost * limitNum) {
          const legPrice = Number(mAmt) / Number(cost);
          throw new Error(
            `Security refusal: resting SELL offer price (${legPrice}) is below user limitPrice (${limitPrice})`
          );
        }
      }
    } else {
      throw new Error(
        `Security refusal: TRADE intent cannot sign unexpected transaction kind (${String((desc as any)?.kind || 'unknown')})`
      );
    }
  }

  // 2-Hop BNB/USDT economic + mosaic pinning + offerType direction validation:
  if (is2Hop) {
    if (exchangeDescs.length !== 2) {
      throw new Error(`Security refusal: 2-hop swap plan must contain exactly 2 EXCHANGE_OFFER hops (got ${exchangeDescs.length})`);
    }
    const hop1 = exchangeDescs[0];
    const hop2 = exchangeDescs[1];
    let hop1MosaicSum = BigInt(0);
    let hop1XpxReceived = BigInt(0);
    let hop2MosaicSum = BigInt(0);
    let hop2XpxSpent = BigInt(0);
    const hop1Mosaics = new Set<string>();
    const hop2Mosaics = new Set<string>();

    for (const o of hop1.offers || []) {
      const mId = String(o.mosaicId || '').replace(/^0x/i, '').trim().toUpperCase();
      if (mId !== pinnedHop1Mosaic) {
        throw new Error(
          `Security refusal: 2-hop Hop 1 mosaicId (${mId}) does not match pinned mosaic (${pinnedHop1Mosaic})`
        );
      }
      // Hop 1 ALWAYS converts input asset (USDT on BUY, BNB on SELL) -> intermediate XPX by sweeping raw_asks (BUY_OFFER = 1)
      const h1Type = parseOfferTypeStrict(o.type);
      if (h1Type !== ExchangeOfferType.BUY_OFFER) {
        throw new Error(`Security refusal: 2-hop Hop 1 offerType (${h1Type}) must be BUY_OFFER (1)`);
      }
      hop1Mosaics.add(mId);
      hop1MosaicSum += BigInt(String(o.mosaicAmount || '0'));
      hop1XpxReceived += BigInt(String(o.cost || '0'));
    }
    for (const o of hop2.offers || []) {
      const mId = String(o.mosaicId || '').replace(/^0x/i, '').trim().toUpperCase();
      if (mId !== pinnedHop2Mosaic) {
        throw new Error(
          `Security refusal: 2-hop Hop 2 mosaicId (${mId}) does not match pinned mosaic (${pinnedHop2Mosaic})`
        );
      }
      // Hop 2 ALWAYS spends intermediate XPX -> output asset (BNB on BUY, USDT on SELL) by sweeping raw_bids (SELL_OFFER = 0)
      const h2Type = parseOfferTypeStrict(o.type);
      if (h2Type !== ExchangeOfferType.SELL_OFFER) {
        throw new Error(`Security refusal: 2-hop Hop 2 offerType (${h2Type}) must be SELL_OFFER (0)`);
      }
      hop2Mosaics.add(mId);
      hop2MosaicSum += BigInt(String(o.mosaicAmount || '0'));
      hop2XpxSpent += BigInt(String(o.cost || '0'));
    }

    if (hop1Mosaics.size !== 1 || hop2Mosaics.size !== 1) {
      throw new Error('Security refusal: each 2-hop leg must reference exactly one mosaicId');
    }
    const [m1] = Array.from(hop1Mosaics);
    const [m2] = Array.from(hop2Mosaics);
    if (!m1 || !m2 || m1 === m2) {
      throw new Error('Security refusal: 2-hop swap hops must use two distinct mosaics');
    }
    if (hop1XpxReceived < hop2XpxSpent + totalUiFeeXpx) {
      throw new Error(
        `Security refusal: 2-hop bridge XPX deficit (hop1XpxReceived=${hop1XpxReceived.toString()} < hop2XpxSpent+fee=${(hop2XpxSpent + totalUiFeeXpx).toString()})`
      );
    }
    if (totalUiFeeXpx > BigInt(0)) {
      const roundingAllowance2Hop = hop1XpxReceived >= BigInt(5_000_000) ? BigInt(1_000_000) : BigInt(0);
      const max2HopProportionalUiFee = (hop1XpxReceived * BigInt(100)) / BigInt(10_000) + roundingAllowance2Hop;
      if (totalUiFeeXpx > max2HopProportionalUiFee || totalUiFeeXpx > CLIENT_MAX_UI_FEE_ATOMIC) {
        throw new Error(
          `Security refusal: 2-hop TRANSFER_UI_FEE (${totalUiFeeXpx.toString()}) exceeds 1% proportional cap (${max2HopProportionalUiFee.toString()}) for swap size`
        );
      }
    }
    if (bounds.expectedUiFeeAtomic !== undefined && bounds.expectedUiFeeAtomic !== null) {
      const expFeeStr =
        typeof bounds.expectedUiFeeAtomic === 'bigint'
          ? bounds.expectedUiFeeAtomic.toString()
          : String(bounds.expectedUiFeeAtomic).trim();
      if (!/^\d+$/.test(expFeeStr)) {
        throw new Error(`Security refusal: malformed expectedUiFeeAtomic (${expFeeStr})`);
      }
      const expFeeBi = BigInt(expFeeStr);
      if (totalUiFeeXpx > expFeeBi) {
        throw new Error(
          `Security refusal: 2-hop TRANSFER_UI_FEE (${totalUiFeeXpx.toString()}) exceeds quoted uiFee (${expFeeBi.toString()})`
        );
      }
    }

    // BUY BNB: Hop 1 spends USDT -> XPX, Hop 2 spends XPX -> receives BNB
    // SELL BNB: Hop 1 spends BNB -> XPX, Hop 2 spends XPX -> receives USDT
    const decodedBaseBnb = side === 'BUY' ? hop2MosaicSum : hop1MosaicSum;
    const decodedQuoteUsdt = side === 'BUY' ? hop1MosaicSum : hop2MosaicSum;
    if (decodedBaseBnb <= BigInt(0) || decodedQuoteUsdt <= BigInt(0)) {
      throw new Error('Security refusal: 2-hop swap decoded non-positive base or quote total');
    }
    if (decodedBaseBnb > reqBaseBi) {
      throw new Error(
        `Security refusal: 2-hop signed BNB base (${decodedBaseBnb.toString()}) exceeds user requestedBaseAtomic (${reqBaseBi.toString()})`
      );
    }

    // rc-13 (Astra M-07): Exact fixed-point BigInt rational check on 2-hop effective price (at most 1 atomic quantization unit — NO hidden 1% slack!)
    if (side === 'BUY' && decodedQuoteUsdt * limitDen > decodedBaseBnb * limitNum + limitDen) {
      const effectivePrice = Number(decodedQuoteUsdt) / Number(decodedBaseBnb);
      throw new Error(
        `Security refusal: 2-hop BUY effective price (${effectivePrice}) exceeds user limitPrice (${limitPrice})`
      );
    }
    if (side === 'SELL' && (decodedQuoteUsdt + BigInt(1)) * limitDen < decodedBaseBnb * limitNum) {
      const effectivePrice = Number(decodedQuoteUsdt) / Number(decodedBaseBnb);
      throw new Error(
        `Security refusal: 2-hop SELL effective price (${effectivePrice}) is below user limitPrice (${limitPrice})`
      );
    }

    if (summary) {
      if (summary.sweepBaseAtomic !== undefined && summary.sweepBaseAtomic !== null && /^\d+$/.test(String(summary.sweepBaseAtomic))) {
        const expBase = BigInt(String(summary.sweepBaseAtomic));
        const diff = decodedBaseBnb > expBase ? decodedBaseBnb - expBase : expBase - decodedBaseBnb;
        const slack = expBase / BigInt(100) + BigInt(10);
        if (diff > slack) {
          throw new Error(
            `Security refusal: 2-hop signed base sum (${decodedBaseBnb.toString()}) disagrees with summary.sweepBaseAtomic (${expBase.toString()})`
          );
        }
      }
      if (summary.sweepQuoteAtomic !== undefined && summary.sweepQuoteAtomic !== null && /^\d+$/.test(String(summary.sweepQuoteAtomic))) {
        const expQuote = BigInt(String(summary.sweepQuoteAtomic));
        const diff = decodedQuoteUsdt > expQuote ? decodedQuoteUsdt - expQuote : expQuote - decodedQuoteUsdt;
        const slack = expQuote / BigInt(100) + BigInt(10);
        if (diff > slack) {
          throw new Error(
            `Security refusal: 2-hop signed quote sum (${decodedQuoteUsdt.toString()}) disagrees with summary.sweepQuoteAtomic (${expQuote.toString()})`
          );
        }
      }
    }
    return;
  }

  // Hunt #11 C-2 + Hunt #15 L-1 + rc-13 (Astra M-07): Enforce STRICT user-entered requestedBaseAtomic cap (ZERO +0.5 XPX slack!)
  const totalSignedBase = totalSweepXpx + totalAddXpx;
  if (totalSignedBase <= BigInt(0)) {
    throw new Error('Security refusal: 1-hop TRADE plan signed zero base XPX');
  }
  if (totalSignedBase > reqBaseBi) {
    throw new Error(
      `Security refusal: 1-hop signed base XPX (${totalSignedBase.toString()}) exceeds user requestedBaseAtomic (${reqBaseBi.toString()})`
    );
  }
  if (totalUiFeeXpx > BigInt(0)) {
    // Hard proportional ceiling: UI fee on a 1-hop XPX trade can NEVER exceed 1% of requestedBaseAtomic
    // (+1 XPX whole-XPX ceiling allowance only on trades >= 5 XPX, always capped at CLIENT_MAX_UI_FEE_ATOMIC)
    const roundingAllowance = reqBaseBi >= BigInt(5_000_000) ? BigInt(1_000_000) : BigInt(0);
    const maxProportionalUiFee = (reqBaseBi * BigInt(100)) / BigInt(10_000) + roundingAllowance;
    if (totalUiFeeXpx > maxProportionalUiFee || totalUiFeeXpx > CLIENT_MAX_UI_FEE_ATOMIC) {
      throw new Error(
        `Security refusal: 1-hop TRANSFER_UI_FEE (${totalUiFeeXpx.toString()}) exceeds 1% proportional cap (${maxProportionalUiFee.toString()}) for trade size ${reqBaseBi.toString()}`
      );
    }
    if (bounds.expectedUiFeeAtomic !== undefined && bounds.expectedUiFeeAtomic !== null) {
      const expFeeStr =
        typeof bounds.expectedUiFeeAtomic === 'bigint'
          ? bounds.expectedUiFeeAtomic.toString()
          : String(bounds.expectedUiFeeAtomic).trim();
      if (!/^\d+$/.test(expFeeStr)) {
        throw new Error(`Security refusal: malformed expectedUiFeeAtomic (${expFeeStr})`);
      }
      const expFeeBi = BigInt(expFeeStr);
      if (totalUiFeeXpx > expFeeBi) {
        throw new Error(
          `Security refusal: 1-hop TRANSFER_UI_FEE (${totalUiFeeXpx.toString()}) exceeds quoted uiFee (${expFeeBi.toString()})`
        );
      }
    }
  }

  // Cross-check decoded 1-hop leg sums against quote.summary so a tampered/buggy summary cannot hide real leg cost!
  if (summary) {
    if (summary.sweepBaseAtomic !== undefined && summary.sweepBaseAtomic !== null && /^\d+$/.test(String(summary.sweepBaseAtomic))) {
      const expBase = BigInt(String(summary.sweepBaseAtomic));
      const diff = totalSweepXpx > expBase ? totalSweepXpx - expBase : expBase - totalSweepXpx;
      const slack = expBase / BigInt(100) + BigInt(2_000_000);
      if (diff > slack) {
        throw new Error(
          `Security refusal: signed EXCHANGE_OFFER base sum (${totalSweepXpx.toString()}) disagrees with summary.sweepBaseAtomic (${expBase.toString()})`
        );
      }
    }
    if (summary.sweepQuoteAtomic !== undefined && summary.sweepQuoteAtomic !== null && /^\d+$/.test(String(summary.sweepQuoteAtomic))) {
      const expQuote = BigInt(String(summary.sweepQuoteAtomic));
      const diff = totalSweepQuote > expQuote ? totalSweepQuote - expQuote : expQuote - totalSweepQuote;
      const slack = expQuote / BigInt(100) + BigInt(10);
      if (diff > slack) {
        throw new Error(
          `Security refusal: signed EXCHANGE_OFFER quote sum (${totalSweepQuote.toString()}) disagrees with summary.sweepQuoteAtomic (${expQuote.toString()})`
        );
      }
    }
    if (summary.remainderBaseAtomic !== undefined && summary.remainderBaseAtomic !== null && /^\d+$/.test(String(summary.remainderBaseAtomic))) {
      const expRem = BigInt(String(summary.remainderBaseAtomic));
      const diff = totalAddXpx > expRem ? totalAddXpx - expRem : expRem - totalAddXpx;
      const slack = expRem / BigInt(100) + BigInt(2_000_000);
      if (diff > slack) {
        throw new Error(
          `Security refusal: signed ADD_EXCHANGE_OFFER base sum (${totalAddXpx.toString()}) disagrees with summary.remainderBaseAtomic (${expRem.toString()})`
        );
      }
    }
  }
}

/**
 * Build and locally sign an unsigned L1 Exchange `txPlan` with the user's Main Wallet Account.
 * F-01 + Hunt #6 H-1 + Hunt #7 H-2 + Hunt #10 M-7 (rc-4): Enforces mandatory intent, canonical
 * mosaic pinning, local network, generationHash, maxFee, UI fee, AND 1-hop / 2-hop trade economics!
 */
export function buildAndSignL1TxPlan(
  signer: Account,
  txPlan: L1TxPlan,
  economicBounds: L1SignIntentBounds
): SignedTransaction {
  if (!txPlan || !Array.isArray(txPlan.transactions) || txPlan.transactions.length === 0) {
    throw new Error('Empty L1 transaction plan');
  }
  const signerNetType = signer.address.networkType as number;
  assertTxPlanEconomicBounds(txPlan, economicBounds, signerNetType);
  const netType = txPlan.networkType as NetworkType;
  if (Number(netType) !== signerNetType) {
    throw new Error(`Security refusal: txPlan networkType (${netType}) does not match active wallet network (${signerNetType})`);
  }

  const genHash = String(txPlan.generationHash || '').trim().toUpperCase();
  const expectedGenHash = CANONICAL_GEN_HASH_BY_NET[signerNetType];
  if (!expectedGenHash) {
    throw new Error(`Security refusal: unsupported Sirius networkType (${signerNetType})`);
  }
  if (!genHash || genHash.length !== 64 || genHash !== expectedGenHash) {
    throw new Error('Security refusal: txPlan generationHash does not match canonical Sirius network generation hash');
  }

  const maxFeeRaw = String(txPlan.maxFeeAtomic ?? '150000').trim();
  if (!/^\d+$/.test(maxFeeRaw)) {
    throw new Error(`Security refusal: malformed txPlan maxFeeAtomic (${maxFeeRaw})`);
  }
  const maxFeeAtomicBi = BigInt(maxFeeRaw);
  if (maxFeeAtomicBi <= BigInt(0) || maxFeeAtomicBi > CLIENT_MAX_TX_FEE_ATOMIC) {
    throw new Error(`Security refusal: txPlan maxFeeAtomic (${maxFeeAtomicBi.toString()}) exceeds local 2 XPX safety cap`);
  }

  const expectedXpxMosaic = CANONICAL_XPX_MOSAIC_BY_NET[signerNetType] || '';
  const myPubUpper = String(signer.publicKey || '').trim().toUpperCase();
  let uiFeeCount = 0;
  for (const desc of txPlan.transactions) {
    if (!desc || typeof desc !== 'object') {
      throw new Error('Security refusal: malformed transaction descriptor in txPlan');
    }
    if (desc.kind === 'EXCHANGE_OFFER' && Array.isArray(desc.offers)) {
      for (const o of desc.offers) {
        if (myPubUpper && String(o?.ownerPublicKey || '').trim().toUpperCase() === myPubUpper) {
          throw new Error('Security refusal: EXCHANGE_OFFER attempted to self-match against own resting offer');
        }
      }
    }
    if (desc.kind === 'TRANSFER_UI_FEE') {
      uiFeeCount += 1;
      if (uiFeeCount > 1) {
        throw new Error('Security refusal: multiple TRANSFER_UI_FEE instructions in one txPlan');
      }
      const feeRecipient = String(desc.recipientAddress || '').replace(/[- ]/g, '').trim().toUpperCase();
      const expectedPrefix = signerNetType === 184 ? 'X' : 'V';
      const allowedRecipients = OFFICIAL_UI_FEE_RECIPIENTS_BY_NET[signerNetType] || [];
      if (feeRecipient.length < 39 || !feeRecipient.startsWith(expectedPrefix)) {
        throw new Error(`Security refusal: invalid TRANSFER_UI_FEE recipientAddress (${desc.recipientAddress || 'empty'})`);
      }
      if (allowedRecipients.length === 0) {
        throw new Error(
          `Security refusal: TRANSFER_UI_FEE rejected on network ${signerNetType} because no official fee collector address is pinned`
        );
      }
      if (!allowedRecipients.includes(feeRecipient)) {
        throw new Error(`Security refusal: unpinned TRANSFER_UI_FEE recipientAddress (${feeRecipient})`);
      }
      const mHex = String(desc.mosaicId || '').trim().toUpperCase();
      if (expectedXpxMosaic && mHex !== expectedXpxMosaic) {
        throw new Error(`Security refusal: TRANSFER_UI_FEE attempted to transfer non-XPX mosaic (${mHex})`);
      }
      const amtStr = String(desc.amountAtomic || '').trim();
      if (!/^\d+$/.test(amtStr)) {
        throw new Error('Security refusal: TRANSFER_UI_FEE amountAtomic is malformed');
      }
      const feeAmtBi = BigInt(amtStr);
      if (feeAmtBi <= BigInt(0) || feeAmtBi > CLIENT_MAX_UI_FEE_ATOMIC) {
        throw new Error(`Security refusal: TRANSFER_UI_FEE amount (${feeAmtBi.toString()}) out of safe bounds`);
      }
    } else if (
      desc.kind !== 'EXCHANGE_OFFER' &&
      desc.kind !== 'ADD_EXCHANGE_OFFER' &&
      desc.kind !== 'REMOVE_EXCHANGE_OFFER'
    ) {
      throw new Error(`Security refusal: unexpected L1 transaction kind ${(desc as any).kind}`);
    }
  }

  const maxFee = uint64FromDecimalStr(maxFeeAtomicBi.toString());

  let tx: any;
  if (txPlan.transactions.length === 1) {
    tx = buildSingleTransaction(txPlan.transactions[0], netType, maxFee);
  } else {
    const innerTxs = txPlan.transactions.map((desc) => {
      const inner = buildSingleTransaction(desc, netType, UInt64.fromUint(0));
      return inner.toAggregateV1(signer.publicAccount);
    });
    tx = AggregateTransaction.createCompleteV1(Deadline.create(), innerTxs, netType, [], maxFee);
  }

  const signerAny = signer as any;
  if (typeof signerAny.preV2Sign === 'function') {
    return signerAny.preV2Sign(tx, genHash);
  }
  return signer.sign(tx, genHash);
}

export interface L1ChainTiming {
  ok?: boolean;
  chainHeight: number;
  nextBlockHeight: number;
  avgBlockTimeMs: number;
  avgBlockTimeSec: number;
  lastBlockAgeMs: number;
  lastBlockAgeSec: number;
  nextBlockInMs: number;
  nextBlockInSec: number;
  overtime: boolean;
  estimatedConfirmAtMs: number;
  measuredBlocksCount?: number;
  source?: string;
}

export interface L1TxStatusResponse {
  ok: boolean;
  hash: string;
  group: 'unconfirmed' | 'confirmed' | 'failed' | 'not_found' | 'unknown';
  stage: 'broadcasting' | 'unconfirmed' | 'confirmed' | 'failed';
  status: string;
  height: number | null;
  chainHeight?: number;
  targetBlockHeight?: number | null;
  avgBlockTimeSec?: number;
  estimatedSecondsRemaining?: number;
  estimatedConfirmAtMs?: number | null;
  overtime?: boolean;
  chainTiming?: L1ChainTiming | null;
  error?: string;
}

/**
 * Broadcast a locally signed L1 Exchange transaction via backend failover endpoint.
 */
export async function announceSignedL1Tx(
  apiBase: string,
  signedTx: SignedTransaction,
  pair: string
): Promise<{
  ok: boolean;
  hash?: string;
  message?: string;
  error?: string;
  broadcastLatencyMs?: number;
  overlayLatencyMs?: number;
  nodesAttempted?: number;
  chainTiming?: L1ChainTiming | null;
}> {
  const res = await fetch(`${apiBase}/api/l1-exchange/announce`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      payload: signedTx.payload,
      hash: signedTx.hash,
      pair,
    }),
  });
  let parsed: any = null;
  try {
    parsed = await res.json();
  } catch (_) {}
  if (!res.ok) {
    return {
      ok: false,
      error: (parsed && (parsed.error || parsed.message)) || `HTTP ${res.status} announcing signed transaction`,
    };
  }
  return parsed || { ok: false, error: 'Empty response from L1 announce endpoint' };
}

/**
 * Query live Sirius L1 transaction confirmation status + real-time next-block countdown ETA.
 */
export async function fetchL1TransactionStatus(
  apiBase: string,
  hash: string,
  pair?: string
): Promise<L1TxStatusResponse> {
  const qs = new URLSearchParams({ hash });
  if (pair) qs.set('pair', pair);
  const res = await fetch(`${apiBase}/api/l1-exchange/tx-status?${qs.toString()}`);
  let parsed: any = null;
  try {
    parsed = await res.json();
  } catch (_) {}
  if (!res.ok) {
    return {
      ok: false,
      hash,
      group: 'unknown',
      stage: 'broadcasting',
      status: `HTTP_${res.status}`,
      height: null,
      error: (parsed && parsed.error) || `HTTP ${res.status} querying transaction status`,
    };
  }
  return parsed;
}

export interface GaslessCosignBounds {
  pair: string;
  maxPrice: number;
  requestedBaseAtomic: string | number | bigint;
}

/**
 * Pillar 3: Verify & Cosign a Gasless "0-XPX" First-Trade AggregateCompleteTransaction locally in-browser.
 * F-01 + Hunt #11 H-9 (rc-5): Decodes the raw Catapult binary locally and enforces pinned canonical pair
 * mosaic ID, maxPrice slippage/limit bound, AND user requestedBaseAtomic ceiling BEFORE signing.
 */
export function cosignGaslessL1Aggregate(
  signer: Account,
  aggregatePayloadHex: string,
  generationHash: string,
  expectedSponsorAddress: string | null | undefined,
  gaslessBounds: GaslessCosignBounds
): { parentHash: string; signer: string; signature: string } {
  const cleanPayload = String(aggregatePayloadHex || '').trim().toUpperCase();
  const cleanGenHash = String(generationHash || '').trim().toUpperCase();
  const signerNetType = signer.address.networkType as number;
  const expectedGenHash = CANONICAL_GEN_HASH_BY_NET[signerNetType];
  if (!expectedGenHash) {
    throw new Error(`Security refusal: unsupported Sirius networkType (${signerNetType}) for gasless cosigning`);
  }
  if (!cleanGenHash || cleanGenHash.length !== 64 || cleanGenHash !== expectedGenHash) {
    throw new Error('Security refusal: gasless generationHash does not match active Sirius network');
  }
  if (!gaslessBounds || typeof gaslessBounds !== 'object') {
    throw new Error('Security refusal: cosignGaslessL1Aggregate requires explicit { pair, maxPrice, requestedBaseAtomic } bounds');
  }
  const resolvedPair = resolveCanonicalPairMosaics(gaslessBounds.pair, signerNetType);
  if (resolvedPair.is2Hop) {
    throw new Error('Security refusal: gasless first-trade sponsor only supports direct 1-hop XPX pairs');
  }
  const cleanExpectedQuoteMosaic = resolvedPair.quoteMosaicId;
  const maxPrice = Number(gaslessBounds.maxPrice);
  if (!Number.isFinite(maxPrice) || maxPrice <= 0) {
    throw new Error('Security refusal: gasless cosign requires positive maxPrice bound');
  }
  const reqBaseRaw =
    typeof gaslessBounds.requestedBaseAtomic === 'bigint'
      ? gaslessBounds.requestedBaseAtomic.toString()
      : String(gaslessBounds.requestedBaseAtomic ?? '').trim();
  if (!/^\d+$/.test(reqBaseRaw) || BigInt(reqBaseRaw) <= BigInt(0)) {
    throw new Error('Security refusal: gasless cosign requires positive integer requestedBaseAtomic');
  }
  const reqBaseBi = BigInt(reqBaseRaw);

  // Decode actual Catapult binary locally before cosigning
  let decoded: any;
  try {
    decoded = TransactionMapping.createFromPayload(cleanPayload);
  } catch (e: any) {
    throw new Error(`Security refusal: unable to decode gasless Catapult payload locally (${e?.message || 'invalid binary'})`);
  }
  if (!decoded || decoded.type !== TX_TYPE_AGGREGATE_COMPLETE) {
    throw new Error('Security refusal: gasless payload is not an AggregateCompleteTransaction');
  }

  const outerMaxFee = u64ToBigInt(decoded.maxFee);
  if (outerMaxFee <= BigInt(0) || outerMaxFee > CLIENT_MAX_GASLESS_FEE_ATOMIC) {
    throw new Error(`Security refusal: gasless outer maxFee (${outerMaxFee.toString()}) exceeds 0.60 XPX cap`);
  }

  const inners: any[] = Array.isArray(decoded.innerTransactions) ? decoded.innerTransactions : [];
  if (inners.length !== 3) {
    throw new Error(`Security refusal: expected exactly 3 inner transactions in gasless bundle, got ${inners.length}`);
  }

  const myPub = signer.publicKey.toUpperCase();
  const [anchorTx, swapTx, repayTx] = inners;

  // Inner[0]: Sponsor 0-mosaic anchor (must NOT be signed by user, must transfer 0 mosaics to user)
  const anchorSigner = String(anchorTx?.signer?.publicKey || '').toUpperCase();
  if (anchorTx.type !== TX_TYPE_TRANSFER || !anchorSigner || anchorSigner === myPub) {
    throw new Error('Security refusal: invalid gasless sponsor anchor transaction');
  }
  const myAddrClean = signer.address.plain().replace(/[- ]/g, '').toUpperCase();
  const anchorRecipient = anchorTx.recipient?.plain
    ? anchorTx.recipient.plain().replace(/[- ]/g, '').toUpperCase()
    : '';
  if (!anchorRecipient || anchorRecipient !== myAddrClean) {
    throw new Error('Security refusal: gasless sponsor anchor recipient must match active user wallet');
  }
  if (!Array.isArray(anchorTx.mosaics) || anchorTx.mosaics.length !== 0) {
    throw new Error('Security refusal: gasless sponsor anchor must contain zero mosaics');
  }

  // Inner[1]: User ExchangeOfferTransaction strictly BUYING XPX (Catapult BUY_OFFER = 1)
  const swapSigner = String(swapTx?.signer?.publicKey || '').toUpperCase();
  if (swapTx.type !== TX_TYPE_EXCHANGE_OFFER || swapSigner !== myPub) {
    throw new Error('Security refusal: gasless Inner[1] is not user ExchangeOfferTransaction');
  }
  const offers: any[] = Array.isArray(swapTx.offers) ? swapTx.offers : [];
  if (offers.length === 0) {
    throw new Error('Security refusal: gasless ExchangeOffer contains no legs');
  }
  let totalBoughtXpx = BigInt(0);
  for (const o of offers) {
    const offerMosaicHex = typeof o.mosaicId === 'string'
      ? String(o.mosaicId).trim().toUpperCase().replace(/^0X/, '')
      : (o.mosaicId && typeof o.mosaicId.toHex === 'function' ? o.mosaicId.toHex().toUpperCase() : '');
    const legCost = u64ToBigInt(o.cost);
    const legMosaicAmt = u64ToBigInt(o.mosaicAmount);
    if (
      Number(o.type) !== ExchangeOfferType.BUY_OFFER ||
      legCost <= BigInt(0) ||
      legMosaicAmt <= BigInt(0)
    ) {
      throw new Error('Security refusal: gasless swap must exclusively buy XPX with positive amounts');
    }
    if (offerMosaicHex !== cleanExpectedQuoteMosaic) {
      throw new Error(`Security refusal: gasless swap mosaic (${offerMosaicHex}) does not match pinned pair quote mosaic (${cleanExpectedQuoteMosaic})`);
    }
    const legPrice = Number(legMosaicAmt) / Number(legCost);
    if (legPrice > maxPrice * 1.005) {
      throw new Error(`Security refusal: gasless BUY leg price (${legPrice}) exceeds user maxPrice (${maxPrice})`);
    }
    const makerPub = String(o?.owner?.publicKey || '').trim().toUpperCase();
    if (makerPub && makerPub === myPub) {
      throw new Error('Security refusal: gasless swap attempted self-match against own resting offer');
    }
    totalBoughtXpx += legCost;
  }
  // Allow user's requestedBaseAtomic + at most 1 XPX payback + 0.5 XPX whole-XPX rounding slack
  const maxAllowedXpx = reqBaseBi + CLIENT_MAX_GASLESS_REPAY_ATOMIC + BigInt(500_000);
  if (totalBoughtXpx > maxAllowedXpx) {
    throw new Error(
      `Security refusal: gasless total XPX bought (${totalBoughtXpx.toString()}) exceeds requestedBaseAtomic + 1 XPX fee cap (${maxAllowedXpx.toString()})`
    );
  }

  // Inner[2]: User TransferTransaction repaying <= 1 XPX ONLY to Sponsor
  const repaySigner = String(repayTx?.signer?.publicKey || '').toUpperCase();
  if (repayTx.type !== TX_TYPE_TRANSFER || repaySigner !== myPub) {
    throw new Error('Security refusal: gasless Inner[2] is not user XPX payback TransferTransaction');
  }
  const repayMosaics: any[] = Array.isArray(repayTx.mosaics) ? repayTx.mosaics : [];
  if (repayMosaics.length !== 1) {
    throw new Error(`Security refusal: gasless payback must transfer exactly 1 mosaic (XPX), got ${repayMosaics.length}`);
  }
  const expectedXpxMosaic = CANONICAL_XPX_MOSAIC_BY_NET[signerNetType] || '';
  const repayMosaicHex = repayMosaics[0]?.id?.toHex ? repayMosaics[0].id.toHex().toUpperCase() : '';
  if (expectedXpxMosaic && repayMosaicHex !== expectedXpxMosaic) {
    throw new Error(`Security refusal: gasless payback attempted to send non-XPX mosaic (${repayMosaicHex})`);
  }
  const repayAmt = u64ToBigInt(repayMosaics[0].amount);
  if (repayAmt <= BigInt(0) || repayAmt > CLIENT_MAX_GASLESS_REPAY_ATOMIC) {
    throw new Error(`Security refusal: gasless payback (${repayAmt.toString()}) exceeds 1 XPX cap`);
  }
  if (expectedSponsorAddress) {
    const cleanExpected = expectedSponsorAddress.replace(/[- ]/g, '').toUpperCase();
    const actualRecipient = repayTx.recipient?.plain ? repayTx.recipient.plain().replace(/[- ]/g, '').toUpperCase() : '';
    if (actualRecipient !== cleanExpected) {
      throw new Error('Security refusal: gasless payback recipient does not match quoted Sponsor address');
    }
  }

  const cosig = CosignatureTransaction.signTransactionPayload(signer, cleanPayload, cleanGenHash);
  return {
    parentHash: String(cosig.parentHash || '').toUpperCase(),
    signer: String(cosig.signer || signer.publicKey || '').toUpperCase(),
    signature: String(cosig.signature || '').toUpperCase(),
  };
}

/**
 * Submit a user-cosigned Gasless "0-XPX" trade to the 2-of-3 BFT guarded Fee Sponsor endpoint.
 */
export async function submitGaslessL1Trade(
  apiBase: string,
  aggregateHash: string,
  aggregatePayload: string,
  userCosignature: { parentHash: string; signer: string; signature: string }
): Promise<{
  ok: boolean;
  hash?: string;
  sponsorFeeXpx?: number;
  netSponsorProfitXpx?: number;
  bftQuorumCount?: number;
  broadcastLatencyMs?: number;
  chainTiming?: L1ChainTiming | null;
  error?: string;
}> {
  const res = await fetch(`${apiBase}/api/l1-exchange/gasless/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      aggregateHash,
      aggregatePayload,
      userCosignature,
    }),
  });
  let parsed: any = null;
  try {
    parsed = await res.json();
  } catch (_) {}
  if (!res.ok) {
    return {
      ok: false,
      error: (parsed && (parsed.error || parsed.message)) || `HTTP ${res.status} submitting gasless trade`,
    };
  }
  return parsed || { ok: false, error: 'Empty response from gasless submit endpoint' };
}

/**
 * Client-side non-custodial builder & signer for Sirius -> BSC bridge withdrawal transfers.
 * Validates canonical generationHash, recipient network match, positive atomic amount,
 * and strict BSC:0x<40-hex> memo format before signing locally.
 */
export interface BridgeWithdrawExpectedConstraints {
  token: 'USDT' | 'BNB';
  amountAtomic: string;
  bscRecipient: string;
  recipientAddress?: string;
  mosaicId?: string;
}

export function signBridgeWithdrawTransfer(
  signer: Account,
  instruction: {
    recipientAddress: string;
    mosaicId: string;
    amountAtomic: string;
    message: string;
    networkType?: number;
    generationHash?: string;
  },
  expected: BridgeWithdrawExpectedConstraints
): SignedTransaction {
  if (!expected || typeof expected !== 'object') {
    throw new Error('Security refusal: signBridgeWithdrawTransfer requires explicit user withdrawal constraints');
  }
  const netType = signer.address.networkType as number;
  const expectedGenHash = CANONICAL_GEN_HASH_BY_NET[netType];
  if (!expectedGenHash) {
    throw new Error(`Unsupported Sirius networkType for bridge withdrawal: ${netType}`);
  }
  if (instruction.networkType !== undefined && Number(instruction.networkType) !== netType) {
    throw new Error('Bridge withdrawal networkType does not match active wallet network');
  }
  if (instruction.generationHash && instruction.generationHash.trim().toUpperCase() !== expectedGenHash) {
    throw new Error('Bridge withdrawal generationHash does not match canonical network hash');
  }

  // Hunt #11 C-1: Enforce client-pinned Sirius bridge burn address & token mosaic (NEVER trust /api/bridge/info!)
  const pinnedBridgeAddr = CANONICAL_SIRIUS_BRIDGE_ADDRESS_BY_NET[netType] || '';
  const expectedPrefix = netType === 184 ? 'X' : 'V';
  const addrRegex = expectedPrefix === 'X' ? /^X[A-Z2-7]{39}$/ : /^V[A-Z2-7]{39}$/;
  if (!addrRegex.test(pinnedBridgeAddr)) {
    throw new Error(`Security refusal: canonical Sirius bridge burn address is not pinned for networkType ${netType}`);
  }
  const tokenSym = String(expected.token || '').trim().toUpperCase();
  if (tokenSym !== 'USDT' && tokenSym !== 'BNB') {
    throw new Error(`Security refusal: bridge withdrawal requires explicit token ('USDT' or 'BNB')`);
  }
  const netMosaics = CANONICAL_PAIR_MOSAICS_BY_NET[netType];
  const pinnedTokenMosaic = tokenSym === 'BNB' ? netMosaics?.bnb : netMosaics?.usdt;
  if (!pinnedTokenMosaic || !/^[0-9A-F]{16}$/.test(pinnedTokenMosaic) || (netType === 184 && FORBIDDEN_MAINNET_MOSAICS.has(pinnedTokenMosaic))) {
    throw new Error(`Security refusal: canonical ${tokenSym} mosaicId is not pinned for networkType ${netType}`);
  }

  const cleanRecipientRaw = String(instruction.recipientAddress || '').replace(/[- ]/g, '').trim().toUpperCase();
  const recipient = Address.createFromRawAddress(cleanRecipientRaw);
  if (recipient.networkType !== netType) {
    throw new Error('Bridge recipient address belongs to a different Sirius network');
  }
  if (recipient.plain().toUpperCase() !== pinnedBridgeAddr) {
    throw new Error('Security refusal: bridge recipient address does not match client-pinned official bridge address');
  }
  const cleanMosaic = String(instruction.mosaicId || '').replace(/^0x/i, '').trim().toUpperCase();
  if (!/^[0-9A-F]{16}$/.test(cleanMosaic)) {
    throw new Error('Invalid Sirius mosaic ID for bridge withdrawal');
  }
  const canonicalXpx = CANONICAL_XPX_MOSAIC_BY_NET[netType] || '';
  if (canonicalXpx && cleanMosaic === canonicalXpx) {
    throw new Error('Security refusal: bridge withdrawal cannot transfer native XPX mosaic');
  }
  if (cleanMosaic !== pinnedTokenMosaic) {
    throw new Error(`Security refusal: bridge withdrawal mosaicId (${cleanMosaic}) does not match client-pinned ${tokenSym} mosaic (${pinnedTokenMosaic})`);
  }

  const amtRaw = String(instruction.amountAtomic || '').trim();
  if (!/^\d+$/.test(amtRaw)) {
    throw new Error('Bridge withdrawal amountAtomic must be a positive integer string');
  }
  const MAX_UINT64_BI = (BigInt(1) << BigInt(64)) - BigInt(1);
  const amtBi = BigInt(amtRaw);
  if (amtBi <= BigInt(0) || amtBi > MAX_UINT64_BI) {
    throw new Error('Bridge withdrawal amount is out of valid UInt64 bounds');
  }
  const memo = String(instruction.message || '').trim();
  const memoMatch = memo.match(/^BSC:(0x[0-9a-fA-F]{40})$/);
  if (!memoMatch) {
    throw new Error('Invalid BSC withdrawal memo format');
  }
  if (/^0x0{40}$/i.test(memoMatch[1])) {
    throw new Error('BSC withdrawal recipient cannot be the zero address');
  }

  const expAmt = String(expected.amountAtomic || '').trim();
  if (!/^\d+$/.test(expAmt) || amtBi !== BigInt(expAmt)) {
    throw new Error('Security refusal: bridge withdrawal amountAtomic does not match requested amount');
  }
  const expBsc = String(expected.bscRecipient || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(expBsc) || memoMatch[1].toLowerCase() !== expBsc) {
    throw new Error('Security refusal: bridge withdrawal memo BSC address does not match entered recipient');
  }
  if (expected.recipientAddress) {
    const expRec = String(expected.recipientAddress).replace(/[- ]/g, '').trim().toUpperCase();
    if (expRec !== pinnedBridgeAddr) {
      throw new Error('Security refusal: server bridgeAddress metadata disagrees with client-pinned bridge address');
    }
  }
  if (expected.mosaicId) {
    const expMos = String(expected.mosaicId).replace(/^0x/i, '').trim().toUpperCase();
    if (expMos !== pinnedTokenMosaic) {
      throw new Error(`Security refusal: server ${tokenSym} mosaicId metadata disagrees with client-pinned mosaic`);
    }
  }

  const maxFee = UInt64.fromUint(300_000); // 0.30 XPX max network fee
  const tx = TransferTransaction.create(
    Deadline.create(2),
    recipient,
    [new Mosaic(new MosaicId(cleanMosaic), UInt64.fromHex(amtBi.toString(16).padStart(16, '0')))],
    PlainMessage.create(memo),
    netType as NetworkType,
    maxFee
  );
  const signed: SignedTransaction = typeof (signer as any).preV2Sign === 'function'
    ? (signer as any).preV2Sign(tx, expectedGenHash)
    : signer.sign(tx, expectedGenHash);
  return signed;
}
