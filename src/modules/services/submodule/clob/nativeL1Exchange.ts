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
  RemoveExchangeOffer,
  RemoveExchangeOfferTransaction,
  SignedTransaction,
  TransferTransaction,
  UInt64,
} from 'tsjs-xpx-chain-sdk';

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

function uint64FromDecimalStr(val: string | number): UInt64 {
  const s = String(val ?? '0').trim();
  const bi = BigInt(/^\d+$/.test(s) ? s : '0');
  const mask = BigInt(0xffffffff);
  const shift = BigInt(32);
  const low = Number(bi & mask);
  const high = Number((bi >> shift) & mask);
  return new UInt64([low, high]);
}

function buildSingleTransaction(desc: L1TxDescriptor, netType: NetworkType, maxFee: UInt64) {
  if (desc.kind === 'EXCHANGE_OFFER') {
    const offers = (desc.offers || []).map(
      (o) =>
        new ExchangeOffer(
          new MosaicId(o.mosaicId),
          uint64FromDecimalStr(o.mosaicAmount || '0'),
          uint64FromDecimalStr(o.cost || '0'),
          Number(o.type) === 1 ? ExchangeOfferType.BUY_OFFER : ExchangeOfferType.SELL_OFFER,
          PublicAccount.createFromPublicKey(String(o.ownerPublicKey || ''), netType)
        )
    );
    return ExchangeOfferTransaction.create(Deadline.create(), offers, netType, maxFee);
  }

  if (desc.kind === 'ADD_EXCHANGE_OFFER') {
    const offers = (desc.offers || []).map(
      (o) =>
        new AddExchangeOffer(
          new MosaicId(o.mosaicId),
          uint64FromDecimalStr(o.mosaicAmount || '0'),
          uint64FromDecimalStr(o.cost || '0'),
          Number(o.type) === 1 ? ExchangeOfferType.BUY_OFFER : ExchangeOfferType.SELL_OFFER,
          uint64FromDecimalStr(o.duration || '57600')
        )
    );
    return AddExchangeOfferTransaction.create(Deadline.create(), offers, netType, maxFee);
  }

  if (desc.kind === 'REMOVE_EXCHANGE_OFFER') {
    const offers = (desc.offers || []).map(
      (o) =>
        new RemoveExchangeOffer(
          new MosaicId(o.mosaicId),
          Number(o.offerType ?? o.type) === 1 ? ExchangeOfferType.BUY_OFFER : ExchangeOfferType.SELL_OFFER
        )
    );
    return RemoveExchangeOfferTransaction.create(Deadline.create(), offers, netType, maxFee);
  }

  if (desc.kind === 'TRANSFER_UI_FEE') {
    return TransferTransaction.create(
      Deadline.create(),
      Address.createFromRawAddress(String(desc.recipientAddress || '')),
      [new Mosaic(new MosaicId(String(desc.mosaicId || '')), uint64FromDecimalStr(desc.amountAtomic || '0'))],
      PlainMessage.create(String(desc.message || 'SiriusDEX L1 Fee').slice(0, 128)),
      netType,
      maxFee
    );
  }

  throw new Error(`Unsupported L1 transaction descriptor kind: ${(desc as any).kind}`);
}

/**
 * Build and locally sign an unsigned L1 Exchange `txPlan` with the user's Main Wallet Account.
 */
export function buildAndSignL1TxPlan(signer: Account, txPlan: L1TxPlan): SignedTransaction {
  if (!txPlan || !Array.isArray(txPlan.transactions) || txPlan.transactions.length === 0) {
    throw new Error('Empty L1 transaction plan');
  }
  const netType = txPlan.networkType as NetworkType;
  const maxFee = uint64FromDecimalStr(txPlan.maxFeeAtomic || '150000');
  const genHash = String(txPlan.generationHash || '').trim();
  if (!genHash || genHash.length !== 64) {
    throw new Error('Missing valid generationHash in L1 transaction plan');
  }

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
  return await res.json();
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
  return await res.json();
}

/**
 * Pillar 3: Cosign a Gasless "0-XPX" First-Trade AggregateCompleteTransaction locally in-browser.
 * The FeeSponsorAccount signed the outer envelope & pays the Sirius L1 gas fee;
 * the user's Main Wallet cosigns to authorize the atomic [USDT/BNB -> XPX swap + 0.25 XPX payback].
 */
export function cosignGaslessL1Aggregate(
  signer: Account,
  aggregatePayloadHex: string,
  generationHash: string
): { parentHash: string; signer: string; signature: string } {
  const cosig = CosignatureTransaction.signTransactionPayload(
    signer,
    String(aggregatePayloadHex || '').trim().toUpperCase(),
    String(generationHash || '').trim().toUpperCase()
  );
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
  return await res.json();
}
