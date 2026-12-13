#!/usr/bin/env node
/**
 * Regression test for Hunt #6 H-1 + Hunt #7 H-2 + Hunt #9 L-1 + Hunt #10 M-7 (rc-4):
 * Verifies buildAndSignL1TxPlan():
 *   1. Refuses missing intent/economicBounds (non-optional)
 *   2. Enforces strict CANCEL intent + mosaic pinning
 *   3. Refuses 1-hop 1000x price-skewed leg, summary mismatch, AND forged scam mosaicId (Hunt #10 M-7)
 *   4. Refuses 2-hop BNB/USDT price skew, XPX bridge drain, summary mismatch, AND forged/swapped hop mosaicId
 *   5. Removes dead maxSlippagePct field (Hunt #9 L-1)
 *   6. Signs honest 1-hop, honest 2-hop, and honest CANCEL plans cleanly
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tsFile = path.join(ROOT, 'src/modules/services/submodule/clob/nativeL1Exchange.ts');
const src = fs.readFileSync(tsFile, 'utf8');

// 1. Static checks
assert.ok(src.includes('assertTxPlanEconomicBounds(txPlan, economicBounds, signerNetType);'), 'buildAndSignL1TxPlan must unconditionally call assertTxPlanEconomicBounds with signerNetType');
assert.ok(!src.includes('maxSlippagePct?: number;'), 'Hunt #9 L-1: dead unused maxSlippagePct field must be removed from L1TradeEconomicBounds');
const viewSrc = fs.readFileSync(path.join(ROOT, 'src/modules/services/submodule/clob/views/ViewClobExchange.vue'), 'utf8');
assert.ok(viewSrc.includes("intent: 'TRADE'"), 'ViewClobExchange trade path must pass intent: TRADE');
assert.ok(viewSrc.includes("intent: 'CANCEL'"), 'ViewClobExchange cancel path must pass intent: CANCEL');
assert.ok(viewSrc.includes('pair: pairParam'), 'ViewClobExchange must pass pair: pairParam for canonical mosaic pinning');
assert.ok(viewSrc.includes('const expectedIs2Hop = Boolean(isTwoHopPair.value'), 'Hunt #7 H-2: is2Hop must be derived from user pair state');
assert.ok(!viewSrc.includes('is2Hop: Boolean(quote.is2Hop)'), 'Hunt #7 H-2: must not pass untrusted quote.is2Hop directly');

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
  const SCAM_ID = 'DEADBEEF12345678';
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
    /Security refusal: buildAndSignL1TxPlan requires explicit intent\/economicBounds/
  );

  // (b) CANCEL intent MUST refuse non-REMOVE descriptors & wrong mosaicId!
  assert.throws(
    () => mod.buildAndSignL1TxPlan(signer, basePlan, { intent: 'CANCEL', pair: 'xpx_usdt' }),
    /Security refusal: CANCEL intent cannot sign unexpected transaction kind/
  );
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(
        signer,
        {
          networkType: 168,
          generationHash: GEN_HASH,
          maxFeeAtomic: '200000',
          transactions: [{ kind: 'REMOVE_EXCHANGE_OFFER', offers: [{ mosaicId: SCAM_ID, offerType: 0 }] }],
        },
        { intent: 'CANCEL', pair: 'xpx_usdt' }
      ),
    /Security refusal: CANCEL mosaicId .* does not match expected/
  );
  const honestCancelPlan = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '200000',
    transactions: [{ kind: 'REMOVE_EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, offerType: 0 }] }],
  };
  const signedCancel = mod.buildAndSignL1TxPlan(signer, honestCancelPlan, { intent: 'CANCEL', pair: 'xpx_usdt' });
  assert.ok(signedCancel && signedCancel.hash && signedCancel.hash.length === 64);

  // (c) 1-hop 1000x skewed leg MUST throw!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, basePlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.25,
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
      }),
    /Security refusal: BUY leg price .* exceeds user limitPrice/
  );

  // (d) Hunt #10 M-7: Forged SCAM mosaicId at exact matching 0.25 ratio MUST throw on EXCHANGE_OFFER & ADD_EXCHANGE_OFFER!
  const scamMosaicPlan = {
    ...basePlan,
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: SCAM_ID, mosaicAmount: '25000000', cost: '100000000', type: 1, ownerPublicKey: makerPub }],
      },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, scamMosaicPlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.25,
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
      }),
    /Security refusal: EXCHANGE_OFFER mosaicId \(DEADBEEF12345678\) does not match pinned pair mosaic \(4430AEFEF7E15D0C\)/,
    'Hunt #10 M-7: forged scam mosaicId on EXCHANGE_OFFER must be rejected before signing'
  );
  const scamAddPlan = {
    ...basePlan,
    transactions: [
      {
        kind: 'ADD_EXCHANGE_OFFER',
        offers: [{ mosaicId: SCAM_ID, mosaicAmount: '25000000', cost: '100000000', type: 0, duration: '57600' }],
      },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, scamAddPlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.25,
        is2Hop: false,
        summary: { remainderBaseAtomic: '100000000' },
      }),
    /Security refusal: ADD_EXCHANGE_OFFER mosaicId \(DEADBEEF12345678\) does not match pinned pair mosaic \(4430AEFEF7E15D0C\)/,
    'Hunt #10 M-7: forged scam mosaicId on ADD_EXCHANGE_OFFER must be rejected before signing'
  );

  // (e) 1-hop Market order summary mismatch MUST throw!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, basePlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'MARKET',
        limitPrice: null,
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
      }),
    /Security refusal: signed EXCHANGE_OFFER quote sum .* disagrees with summary\.sweepQuoteAtomic/
  );

  // (f) Honest 1-hop leg signs cleanly!
  const honestPlan = {
    ...basePlan,
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: USDT_ID, mosaicAmount: '25000000', cost: '100000000', type: 1, ownerPublicKey: makerPub }],
      },
    ],
  };
  const signed = mod.buildAndSignL1TxPlan(signer, honestPlan, {
    intent: 'TRADE',
    pair: 'xpx_usdt',
    side: 'BUY',
    orderType: 'LIMIT',
    limitPrice: 0.25,
    is2Hop: false,
    summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
  });
  assert.ok(signed && signed.hash && signed.hash.length === 64);

  // (g) 2-Hop BNB/USDT BUY: scam mosaicId on Hop 2 & swapped hop mosaics MUST throw!
  const scam2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '1000000000', type: 0, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: SCAM_ID, mosaicAmount: '1000000', cost: '1000000000', type: 1, ownerPublicKey: makerPub2 }] },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, scam2Hop, {
        intent: 'TRADE',
        pair: 'bnb_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 600,
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
      }),
    /Security refusal: 2-hop Hop 2 mosaicId \(DEADBEEF12345678\) does not match pinned mosaic \(3CC1D3CE7447B6F9\)/
  );

  // (h) 2-Hop BNB/USDT BUY: 1000x price skew MUST throw!
  const skewed2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000000', cost: '1000000000', type: 0, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '1000000000', type: 1, ownerPublicKey: makerPub2 }] },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, skewed2Hop, {
        intent: 'TRADE',
        pair: 'bnb_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 600,
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
      }),
    /Security refusal: 2-hop BUY effective price .* exceeds user limitPrice/
  );

  // (i) 2-Hop BNB/USDT bridge XPX drain MUST throw!
  const drain2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '500000000', type: 0, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '900000000', type: 1, ownerPublicKey: makerPub2 }] },
      { kind: 'TRANSFER_UI_FEE', recipientAddress: 'VB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F5WLG4XE', mosaicId: XPX_ID, amountAtomic: '1000000' },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, drain2Hop, {
        intent: 'TRADE',
        pair: 'bnb_usdt',
        side: 'BUY',
        orderType: 'MARKET',
        limitPrice: null,
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
      }),
    /Security refusal: 2-hop bridge XPX deficit/
  );

  // (j) Honest 2-Hop BNB/USDT BUY signs cleanly!
  const honest2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '1002000000', type: 0, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '1000000000', type: 1, ownerPublicKey: makerPub2 }] },
      { kind: 'TRANSFER_UI_FEE', recipientAddress: 'VB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F5WLG4XE', mosaicId: XPX_ID, amountAtomic: '1000000' },
    ],
  };
  const signed2Hop = mod.buildAndSignL1TxPlan(signer, honest2Hop, {
    intent: 'TRADE',
    pair: 'bnb_usdt',
    side: 'BUY',
    orderType: 'LIMIT',
    limitPrice: 600,
    is2Hop: true,
    summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
  });
  assert.ok(signed2Hop && signed2Hop.hash && signed2Hop.hash.length === 64);

  console.log('✅ Hunt #6 H-1 / #7 H-2 / #9 L-1 / #10 M-7 (rc-4) frontend tests passed!');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
