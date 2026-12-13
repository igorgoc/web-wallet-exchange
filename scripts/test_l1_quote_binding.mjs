#!/usr/bin/env node
/**
 * Regression test for Hunt #6 H-1 (rc-3 strict mandatory intent + 1-hop + 2-hop + CANCEL):
 * Verifies buildAndSignL1TxPlan():
 *   1. Refuses missing intent/economicBounds (non-optional)
 *   2. Enforces strict CANCEL intent (blocks injected EXCHANGE_OFFER / TRANSFER_UI_FEE; signs honest REMOVE_EXCHANGE_OFFER)
 *   3. Refuses 1-hop 1000x price-skewed leg vs limitPrice & summary mismatches
 *   4. Refuses 2-hop BNB/USDT price skew, XPX bridge drain (hop1Xpx < hop2Xpx+fee), and summary mismatches
 *   5. Signs honest 1-hop and honest 2-hop plans cleanly
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tsFile = path.join(ROOT, 'src/modules/services/submodule/clob/nativeL1Exchange.ts');
const src = fs.readFileSync(tsFile, 'utf8');

// 1. Static check that buildAndSignL1TxPlan enforces mandatory assertTxPlanEconomicBounds & BOTH ViewClobExchange sites pass intent
assert.ok(src.includes('assertTxPlanEconomicBounds(txPlan, economicBounds);'), 'buildAndSignL1TxPlan must unconditionally call assertTxPlanEconomicBounds');
const viewSrc = fs.readFileSync(path.join(ROOT, 'src/modules/services/submodule/clob/views/ViewClobExchange.vue'), 'utf8');
assert.ok(viewSrc.includes("intent: 'TRADE'"), 'ViewClobExchange trade path must pass intent: TRADE');
assert.ok(viewSrc.includes("intent: 'CANCEL'"), 'ViewClobExchange cancel path must pass intent: CANCEL');
assert.ok(viewSrc.includes('const expectedIs2Hop = Boolean(isTwoHopPair.value'), 'Hunt #7 H-2: is2Hop must be derived from user pair state, never trusted from server quote.is2Hop');
assert.ok(!viewSrc.includes('is2Hop: Boolean(quote.is2Hop)'), 'Hunt #7 H-2: must not pass untrusted quote.is2Hop directly into buildAndSignL1TxPlan');

// 2. Compile nativeL1Exchange.ts with local esbuild to a temp dir and execute real buildAndSignL1TxPlan!
const outDir = path.join('/tmp', `sirius-fe-quote-bind-${Date.now()}`);
try {
  fs.mkdirSync(outDir, { recursive: true });
  const esbuild = require(path.join(ROOT, 'node_modules/esbuild'));
  const transformed = esbuild.transformSync(src, {
    loader: 'ts',
    format: 'cjs',
    target: 'es2020',
    define: { 'import.meta.env': '{}' },
  });
  const compiledPath = path.join(outDir, 'nativeL1Exchange.js');
  const patchedCode = transformed.code.replace(
    /require\(["']tsjs-xpx-chain-sdk["']\)/g,
    `require(${JSON.stringify(path.join(ROOT, 'node_modules/tsjs-xpx-chain-sdk'))})`
  );
  fs.writeFileSync(compiledPath, patchedCode, 'utf8');
  const mod = require(compiledPath);
  const { Account, NetworkType } = require(path.join(ROOT, 'node_modules/tsjs-xpx-chain-sdk'));
  const signer = Account.generateNewAccount(NetworkType.TEST_NET);
  const makerPub = Account.generateNewAccount(NetworkType.TEST_NET).publicKey;
  const makerPub2 = Account.generateNewAccount(NetworkType.TEST_NET).publicKey;

  const USDT_ID = '4430AEFEF7E15D0C';
  const BNB_ID = '3CC1D3CE7447B6F9';
  const XPX_ID = '13BFC518E40549D7';
  const GEN_HASH = '56D112C98F7A7E34D1AEDC4BD01BC06CA2276DD546A93E36690B785E82439CA9';

  const basePlan = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '200000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [
          {
            mosaicId: USDT_ID,
            mosaicAmount: '25000000000', // 25,000 USDT!
            cost: '100000000',           // 100 XPX => 250 USDT/XPX (1000x skew!)
            type: 1,
            ownerPublicKey: makerPub,
          },
        ],
      },
    ],
  };

  // (a) Missing intent/bounds MUST throw!
  assert.throws(
    () => mod.buildAndSignL1TxPlan(signer, basePlan, undefined),
    /Security refusal: buildAndSignL1TxPlan requires explicit intent\/economicBounds/,
    'Omitting intent/bounds must be refused before signing'
  );

  // (b) CANCEL intent MUST refuse non-REMOVE descriptors (e.g. injected EXCHANGE_OFFER or TRANSFER_UI_FEE)!
  assert.throws(
    () => mod.buildAndSignL1TxPlan(signer, basePlan, { intent: 'CANCEL' }),
    /Security refusal: CANCEL intent cannot sign unexpected transaction kind/,
    'CANCEL intent must refuse EXCHANGE_OFFER'
  );
  const honestCancelPlan = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '200000',
    transactions: [
      {
        kind: 'REMOVE_EXCHANGE_OFFER',
        offers: [{ mosaicId: USDT_ID, offerType: 0 }],
      },
    ],
  };
  const signedCancel = mod.buildAndSignL1TxPlan(signer, honestCancelPlan, { intent: 'CANCEL' });
  assert.ok(signedCancel && signedCancel.hash && signedCancel.hash.length === 64, 'Honest CANCEL plan must sign cleanly');

  // (c) 1-hop 1000x skewed leg MUST throw BEFORE signing!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, basePlan, {
        intent: 'TRADE',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.25,
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
      }),
    /Security refusal: BUY leg price .* exceeds user limitPrice/,
    '1000x price-skewed BUY leg must be rejected before signing'
  );

  // (d) 1-hop Market order whose leg quote disagrees with summary MUST throw BEFORE signing!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, basePlan, {
        intent: 'TRADE',
        side: 'BUY',
        orderType: 'MARKET',
        limitPrice: null,
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
      }),
    /Security refusal: signed EXCHANGE_OFFER quote sum .* disagrees with summary\.sweepQuoteAtomic/,
    'Market order summary mismatch must be rejected before signing'
  );

  // (e) Honest 1-hop leg (pay 25 USDT for 100 XPX @ 0.25) signs cleanly!
  const honestPlan = {
    ...basePlan,
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [
          {
            mosaicId: USDT_ID,
            mosaicAmount: '25000000',
            cost: '100000000',
            type: 1,
            ownerPublicKey: makerPub,
          },
        ],
      },
    ],
  };
  const signed = mod.buildAndSignL1TxPlan(signer, honestPlan, {
    intent: 'TRADE',
    side: 'BUY',
    orderType: 'LIMIT',
    limitPrice: 0.25,
    is2Hop: false,
    summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
  });
  assert.ok(signed && signed.hash && signed.hash.length === 64, 'Honest 1-hop txPlan should sign cleanly');

  // (f) 2-Hop BNB/USDT BUY: 1000x price skew MUST throw BEFORE signing!
  // BUY 1 BNB (1_000_000 atomic) at 600,000 USDT instead of 600 USDT
  const skewed2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000000', cost: '1000000000', type: 0, ownerPublicKey: makerPub }],
      },
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '1000000000', type: 1, ownerPublicKey: makerPub2 }],
      },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, skewed2Hop, {
        intent: 'TRADE',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 600,
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
      }),
    /Security refusal: 2-hop BUY effective price .* exceeds user limitPrice/,
    '2-hop 1000x price skew must be rejected before signing'
  );

  // (g) 2-Hop BNB/USDT bridge XPX drain (hop1XpxReceived < hop2XpxSpent + uiFee) MUST throw!
  const drain2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '500000000', type: 0, ownerPublicKey: makerPub }],
      },
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '900000000', type: 1, ownerPublicKey: makerPub2 }],
      },
      {
        kind: 'TRANSFER_UI_FEE',
        recipientAddress: 'VB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F5WLG4XE',
        mosaicId: XPX_ID,
        amountAtomic: '1000000',
      },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, drain2Hop, {
        intent: 'TRADE',
        side: 'BUY',
        orderType: 'MARKET',
        limitPrice: null,
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
      }),
    /Security refusal: 2-hop bridge XPX deficit/,
    '2-hop XPX drain must be rejected before signing'
  );

  // (h) 2-Hop BNB/USDT summary mismatch MUST throw!
  const honest2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '1002000000', type: 0, ownerPublicKey: makerPub }],
      },
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '1000000000', type: 1, ownerPublicKey: makerPub2 }],
      },
      {
        kind: 'TRANSFER_UI_FEE',
        recipientAddress: 'VB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F5WLG4XE',
        mosaicId: XPX_ID,
        amountAtomic: '1000000',
      },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, honest2Hop, {
        intent: 'TRADE',
        side: 'BUY',
        orderType: 'MARKET',
        limitPrice: null,
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '60000000' }, // 10x smaller lie in summary!
      }),
    /Security refusal: 2-hop signed quote sum .* disagrees with summary\.sweepQuoteAtomic/,
    '2-hop summary mismatch must be rejected before signing'
  );

  // (i) Honest 2-Hop BNB/USDT BUY (600 USDT -> 1002 XPX -> 1 BNB + 1 XPX UI fee) signs cleanly!
  const signed2Hop = mod.buildAndSignL1TxPlan(signer, honest2Hop, {
    intent: 'TRADE',
    side: 'BUY',
    orderType: 'LIMIT',
    limitPrice: 600,
    is2Hop: true,
    summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
  });
  assert.ok(signed2Hop && signed2Hop.hash && signed2Hop.hash.length === 64, 'Honest 2-hop txPlan should sign cleanly');

  console.log('✅ Hunt #6 H-1 (rc-3) frontend tests passed (mandatory bounds, CANCEL intent, 1-hop & 2-hop skew/drain/summary checks)!');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
