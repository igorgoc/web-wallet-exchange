#!/usr/bin/env node
/**
 * Regression test for Hunt #6 H-1 + Hunt #7 H-2 + Hunt #9 L-1 + Hunt #10 M-7 + Hunt #11 C-1/C-2/H-9/M-1/L-2 (rc-5):
 * Verifies:
 *   1. buildAndSignL1TxPlan():
 *      - Refuses missing intent/economicBounds, missing limitPrice (including MARKET), and missing requestedBaseAtomic
 *      - Enforces strict CANCEL intent + mosaic pinning + side/expectedOfferType pinning
 *      - Refuses 1-hop & 2-hop ExchangeOfferType (o.type) side-flips (Hunt #11 C-2)
 *      - Refuses server-inflated size > user requestedBaseAtomic (even when quote.summary matches!)
 *      - Refuses ADD_EXCHANGE_OFFER or REMOVE_EXCHANGE_OFFER inside MARKET trades
 *      - Refuses forged scam mosaicId across EXCHANGE_OFFER, ADD_EXCHANGE_OFFER, REMOVE_EXCHANGE_OFFER, and 2-hop hops
 *      - Signs honest 1-hop, honest 2-hop (Hop1=1, Hop2=0), honest atomic replace, and honest CANCEL plans cleanly
 *   2. signBridgeWithdrawTransfer() & canonicalBridgePins.ts (Hunt #11 C-1):
 *      - Refuses attacker Sirius recipient address & token mosaic swap even when expected.* metadata is poisoned
 *      - Verifies local CREATE2 deposit address matches bsc_bridge_quorum.js bit-for-bit (0x9FEE09A2EcFdF2dc62d137DF9f9A719349864Be6)
 *      - Verifies verifyBridgeInfoAgainstPins rejects tampered vault, factory, USDT contract, bridge address, or mosaics
 *   3. cosignGaslessL1Aggregate() (Hunt #11 H-9):
 *      - Enforces pinned pair mosaic, maxPrice bound, and requestedBaseAtomic + 1 XPX fee cap
 *   4. ViewClobExchange.vue & public/_headers static checks (Hunt #11 M-1, L-2)
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tsFile = path.join(ROOT, 'src/modules/services/submodule/clob/nativeL1Exchange.ts');
const pinsFile = path.join(ROOT, 'src/modules/services/submodule/clob/canonicalBridgePins.ts');
const src = fs.readFileSync(tsFile, 'utf8');
const pinsSrc = fs.readFileSync(pinsFile, 'utf8');

// 1. Static checks
assert.ok(src.includes('assertTxPlanEconomicBounds(txPlan, economicBounds, signerNetType);'), 'buildAndSignL1TxPlan must unconditionally call assertTxPlanEconomicBounds with signerNetType');
assert.ok(!src.includes('maxSlippagePct?: number;'), 'Hunt #9 L-1: dead unused maxSlippagePct field must be removed from L1TradeEconomicBounds');

const viewSrc = fs.readFileSync(path.join(ROOT, 'src/modules/services/submodule/clob/views/ViewClobExchange.vue'), 'utf8');
assert.ok(viewSrc.includes("intent: 'TRADE'"), 'ViewClobExchange trade path must pass intent: TRADE');
assert.ok(viewSrc.includes("intent: 'CANCEL'"), 'ViewClobExchange cancel path must pass intent: CANCEL');
assert.ok(viewSrc.includes('pair: pairParam'), 'ViewClobExchange must pass pair: pairParam for canonical mosaic pinning');
assert.ok(viewSrc.includes('requestedBaseAtomic: requestedBaseAtomicStr'), 'Hunt #11 C-2: ViewClobExchange must pass client-derived requestedBaseAtomic');
assert.ok(viewSrc.includes('limitPrice: currentExecPrice,'), 'Hunt #11 C-2: ViewClobExchange must pass currentExecPrice slippage/limit bound on all trades');
assert.ok(!viewSrc.includes("limitPrice: l1OrderType === 'MARKET' ? null : currentExecPrice,\n        is2Hop"), 'Hunt #11 C-2: must not pass limitPrice: null to buildAndSignL1TxPlan');
assert.ok(viewSrc.includes('confirmFatFinger: Boolean(confirmFatFinger)'), 'Hunt #14 M-1: ViewClobExchange must send confirmFatFinger in quote body');
assert.ok(viewSrc.includes("quote.code === 'FAT_FINGER_BLOCKED'"), 'Hunt #14 M-1: ViewClobExchange must handle server FAT_FINGER_BLOCKED via modal confirmation');
assert.ok(viewSrc.includes('expectedUiFeeAtomic:'), 'Hunt #15 L-1: ViewClobExchange must pass expectedUiFeeAtomic to buildAndSignL1TxPlan');
assert.ok(!viewSrc.includes('Math.max(1, Math.round(raw))'), 'Hunt #11 M-1: @blur must not silently floor 0.1 XPX up 10x to 1 XPX');

const bridgeModalSrc = fs.readFileSync(path.join(ROOT, 'src/modules/services/submodule/clob/components/BscBridgeModal.vue'), 'utf8');
assert.ok(bridgeModalSrc.includes('verifyBridgeInfoAgainstPins'), 'Hunt #11 C-1: BscBridgeModal must verify /api/bridge/info against client pins');
assert.ok(bridgeModalSrc.includes('computeCanonicalPersonalDepositAddress'), 'Hunt #11 C-1: BscBridgeModal must derive CREATE2 deposit address locally');
assert.ok(bridgeModalSrc.includes('PINNED_VAULT_ABI'), 'Hunt #11 C-1: BscBridgeModal must use client-pinned Vault ABI');

const headersSrc = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
for (const origin of [
  'https://data-seed-prebsc-1-s1.binance.org:8545',
  'https://data-seed-prebsc-2-s1.binance.org:8545',
  'https://bsc-rpc.publicnode.com',
  'https://bsc-dataseed1.defibit.io',
]) {
  assert.ok(headersSrc.includes(origin), `Hunt #11 L-2: CSP connect-src in public/_headers must include fallback BSC RPC ${origin}`);
}

// 2. Compile nativeL1Exchange.ts & canonicalBridgePins.ts with local esbuild and run runtime security assertions!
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
  fs.writeFileSync(
    compiledPath,
    transformed.code.replace(
      /require\(["']tsjs-xpx-chain-sdk["']\)/g,
      `require(${JSON.stringify(path.join(ROOT, 'node_modules/tsjs-xpx-chain-sdk'))})`
    ),
    'utf8'
  );

  const transformedPins = esbuild.transformSync(pinsSrc, {
    loader: 'ts',
    format: 'cjs',
    target: 'es2020',
    define: { 'import.meta.env': '{}' },
  });
  const compiledPinsPath = path.join(outDir, 'canonicalBridgePins.js');
  fs.writeFileSync(
    compiledPinsPath,
    transformedPins.code
      .replace(
        /require\(["']ethers["']\)/g,
        `require(${JSON.stringify(path.join(ROOT, 'node_modules/ethers'))})`
      )
      .replace(
        /require\(["']tsjs-xpx-chain-sdk["']\)/g,
        `require(${JSON.stringify(path.join(ROOT, 'node_modules/tsjs-xpx-chain-sdk'))})`
      ),
    'utf8'
  );

  const mod = require(compiledPath);
  const pinsMod = require(compiledPinsPath);
  const sdk = require(path.join(ROOT, 'node_modules/tsjs-xpx-chain-sdk'));
  const {
    Account,
    AggregateTransaction,
    Deadline,
    ExchangeOffer,
    ExchangeOfferTransaction,
    ExchangeOfferType,
    Mosaic,
    MosaicId,
    NetworkType,
    PlainMessage,
    TransferTransaction,
    UInt64,
  } = sdk;

  const signer = Account.generateNewAccount(NetworkType.TEST_NET);
  const makerAcct = Account.generateNewAccount(NetworkType.TEST_NET);
  const makerPub = makerAcct.publicKey;
  const makerPub2 = Account.generateNewAccount(NetworkType.TEST_NET).publicKey;
  const sponsorAcct = Account.generateNewAccount(NetworkType.TEST_NET);

  const USDT_ID = '4430AEFEF7E15D0C';
  const BNB_ID = '3CC1D3CE7447B6F9';
  const XPX_ID = '13BFC518E40549D7';
  const SCAM_ID = 'DEADBEEF12345678';
  const GEN_HASH = '56D112C98F7A7E34D1AEDC4BD01BC06CA2276DD546A93E36690B785E82439CA9';
  const PINNED_BRIDGE_SIRIUS = 'VC46DFR25R5EWJWR32E4TFOYC57VXFNPKAASJTLV';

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
            mosaicAmount: '25000000000', // 25,000 USDT
            cost: '100000000',           // 100 XPX => 250 USDT/XPX (1000x skew!)
            type: 1,
            ownerPublicKey: makerPub,
          },
        ],
      },
    ],
  };

  // (a) Missing intent/bounds, missing limitPrice, or missing requestedBaseAtomic MUST throw!
  assert.throws(
    () => mod.buildAndSignL1TxPlan(signer, basePlan, undefined),
    /Security refusal: buildAndSignL1TxPlan requires explicit intent\/economicBounds/
  );
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, basePlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'MARKET',
        limitPrice: null,
        requestedBaseAtomic: '100000000',
        is2Hop: false,
      }),
    /Security refusal: TRADE intent requires a positive limitPrice \/ slippage bound/
  );
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, basePlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.25,
        requestedBaseAtomic: '',
        is2Hop: false,
      }),
    /Security refusal: TRADE intent requires positive integer user requestedBaseAtomic/
  );

  // (b) CANCEL intent MUST enforce REMOVE_EXCHANGE_OFFER, canonical mosaicId, AND side/expectedOfferType!
  assert.throws(
    () => mod.buildAndSignL1TxPlan(signer, basePlan, { intent: 'CANCEL', pair: 'xpx_usdt', side: 'BUY' }),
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
          transactions: [{ kind: 'REMOVE_EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, offerType: 0 }] }],
        },
        { intent: 'CANCEL', pair: 'xpx_usdt' } // missing side/expectedOfferType!
      ),
    /Security refusal: CANCEL intent requires explicit side/
  );
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(
        signer,
        {
          networkType: 168,
          generationHash: GEN_HASH,
          maxFeeAtomic: '200000',
          transactions: [{ kind: 'REMOVE_EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, offerType: 1 }] }],
        },
        { intent: 'CANCEL', pair: 'xpx_usdt', side: 'BUY' } // BUY resting order has offerType 0, server returned 1!
      ),
    /Security refusal: CANCEL offerType \(1\) does not match expected \(0\)/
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
        { intent: 'CANCEL', pair: 'xpx_usdt', side: 'BUY' }
      ),
    /Security refusal: CANCEL mosaicId .* does not match expected/
  );
  const honestCancelPlan = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '200000',
    transactions: [{ kind: 'REMOVE_EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, offerType: 0 }] }],
  };
  const signedCancel = mod.buildAndSignL1TxPlan(signer, honestCancelPlan, {
    intent: 'CANCEL',
    pair: 'xpx_usdt',
    side: 'BUY',
  });
  assert.ok(signedCancel && signedCancel.hash && signedCancel.hash.length === 64);

  // (c) Hunt #11 C-2: 1-hop ExchangeOfferType side-flip (LIMIT BUY returning type=0 SELL_OFFER) MUST throw!
  const sideFlip1Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '200000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: USDT_ID, mosaicAmount: '1', cost: '100000000', type: 0, ownerPublicKey: makerPub }],
      },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, sideFlip1Hop, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.00008,
        requestedBaseAtomic: '100000000',
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '1' },
      }),
    /Security refusal: EXCHANGE_OFFER offerType \(0\) is side-flipped for BUY order \(expected 1\)/
  );

  // (c2) Hunt #11 C-2: Server-inflated size > user requestedBaseAtomic (even when quote.summary agrees!) MUST throw!
  const inflatedSizePlan = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '200000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: USDT_ID, mosaicAmount: '250000000', cost: '1000000000', type: 1, ownerPublicKey: makerPub }],
      },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, inflatedSizePlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.25,
        requestedBaseAtomic: '100000000', // User asked for 100 XPX, server quoted 1,000 XPX!
        is2Hop: false,
        summary: { sweepBaseAtomic: '1000000000', sweepQuoteAtomic: '250000000' },
      }),
    /Security refusal: 1-hop signed base XPX \(1000000000\) exceeds user requestedBaseAtomic \(100000000\)/
  );

  // (c3) 1-hop 1000x skewed leg price MUST throw on BOTH LIMIT and MARKET!
  for (const ordType of ['LIMIT', 'MARKET']) {
    assert.throws(
      () =>
        mod.buildAndSignL1TxPlan(signer, basePlan, {
          intent: 'TRADE',
          pair: 'xpx_usdt',
          side: 'BUY',
          orderType: ordType,
          limitPrice: 0.25,
          requestedBaseAtomic: '100000000',
          is2Hop: false,
          summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
        }),
      /Security refusal: BUY leg price .* exceeds user limitPrice/
    );
  }

  // (d) Hunt #10 M-7: Forged SCAM mosaicId MUST throw on EXCHANGE_OFFER & ADD_EXCHANGE_OFFER!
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
        requestedBaseAtomic: '100000000',
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
      }),
    /Security refusal: EXCHANGE_OFFER mosaicId \(DEADBEEF12345678\) does not match pinned pair mosaic \(4430AEFEF7E15D0C\)/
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
        requestedBaseAtomic: '100000000',
        is2Hop: false,
        summary: { remainderBaseAtomic: '100000000' },
      }),
    /Security refusal: ADD_EXCHANGE_OFFER mosaicId \(DEADBEEF12345678\) does not match pinned pair mosaic \(4430AEFEF7E15D0C\)/
  );

  // (e) Bundling REMOVE_EXCHANGE_OFFER or ADD_EXCHANGE_OFFER inside a MARKET trade MUST throw!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(
        signer,
        {
          networkType: 168,
          generationHash: GEN_HASH,
          maxFeeAtomic: '400000',
          transactions: [
            { kind: 'REMOVE_EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, offerType: 0 }] },
            { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '25000000', cost: '100000000', type: 1, ownerPublicKey: makerPub }] },
          ],
        },
        {
          intent: 'TRADE',
          pair: 'xpx_usdt',
          side: 'BUY',
          orderType: 'MARKET',
          limitPrice: 0.25,
          requestedBaseAtomic: '100000000',
          is2Hop: false,
          allowReplace: true,
        }
      ),
    /Security refusal: unexpected REMOVE_EXCHANGE_OFFER inside non-replace TRADE plan/
  );

  // (e2) POST_ONLY trade MUST refuse EXCHANGE_OFFER (would cross the spread!)
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(
        signer,
        {
          networkType: 168,
          generationHash: GEN_HASH,
          maxFeeAtomic: '200000',
          transactions: [
            { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '25000000', cost: '100000000', type: 1, ownerPublicKey: makerPub }] },
          ],
        },
        {
          intent: 'TRADE',
          pair: 'xpx_usdt',
          side: 'BUY',
          orderType: 'POST_ONLY',
          limitPrice: 0.25,
          requestedBaseAtomic: '100000000',
          is2Hop: false,
        }
      ),
    /Security refusal: POST_ONLY trade plan cannot contain taker EXCHANGE_OFFER legs/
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
    requestedBaseAtomic: '100000000',
    is2Hop: false,
    summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
  });
  assert.ok(signed && signed.hash && signed.hash.length === 64);

  // (g) 2-Hop BNB/USDT BUY: scam mosaicId, side-flipped hop types, 1000x price skew, XPX deficit, and inflated base MUST throw!
  const scam2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '1000000000', type: 1, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: SCAM_ID, mosaicAmount: '1000000', cost: '1000000000', type: 0, ownerPublicKey: makerPub2 }] },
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
        requestedBaseAtomic: '1000000',
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
      }),
    /Security refusal: 2-hop Hop 2 mosaicId \(DEADBEEF12345678\) does not match pinned mosaic \(3CC1D3CE7447B6F9\)/
  );

  // Dual-asset drain vector (Hop 1 type=1 AND Hop 2 type=1) MUST throw!
  const dualDrain2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '1000000', type: 1, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '1000000', type: 1, ownerPublicKey: makerPub2 }] },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, dualDrain2Hop, {
        intent: 'TRADE',
        pair: 'bnb_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 600,
        requestedBaseAtomic: '1000000',
        is2Hop: true,
      }),
    /Security refusal: 2-hop Hop 2 offerType \(1\) must be SELL_OFFER \(0\)/
  );

  const skewed2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000000', cost: '1000000000', type: 1, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '1000000000', type: 0, ownerPublicKey: makerPub2 }] },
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
        requestedBaseAtomic: '1000000',
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
      }),
    /Security refusal: 2-hop BUY effective price .* exceeds user limitPrice/
  );

  const drain2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '500000000', type: 1, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '900000000', type: 0, ownerPublicKey: makerPub2 }] },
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
        limitPrice: 600,
        requestedBaseAtomic: '1000000',
        is2Hop: true,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
      }),
    /Security refusal: 2-hop bridge XPX deficit/
  );

  // Honest 2-Hop BNB/USDT BUY (Hop1 type=1 BUY_OFFER, Hop2 type=0 SELL_OFFER) signs cleanly!
  const honest2Hop = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '500000',
    transactions: [
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: USDT_ID, mosaicAmount: '600000000', cost: '1002000000', type: 1, ownerPublicKey: makerPub }] },
      { kind: 'EXCHANGE_OFFER', offers: [{ mosaicId: BNB_ID, mosaicAmount: '1000000', cost: '1000000000', type: 0, ownerPublicKey: makerPub2 }] },
      { kind: 'TRANSFER_UI_FEE', recipientAddress: 'VB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F5WLG4XE', mosaicId: XPX_ID, amountAtomic: '1000000' },
    ],
  };
  const signed2Hop = mod.buildAndSignL1TxPlan(signer, honest2Hop, {
    intent: 'TRADE',
    pair: 'bnb_usdt',
    side: 'BUY',
    orderType: 'LIMIT',
    limitPrice: 600,
    requestedBaseAtomic: '1000000',
    is2Hop: true,
    summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '600000000' },
  });
  assert.ok(signed2Hop && signed2Hop.hash && signed2Hop.hash.length === 64);

  // (h) Hunt #11 C-1: Canonical Bridge Pins, CREATE2 parity, and signBridgeWithdrawTransfer zero-trust checks!
  const derivedCreate2 = pinsMod.computeCanonicalPersonalDepositAddress(PINNED_BRIDGE_SIRIUS, 168);
  assert.strictEqual(
    derivedCreate2,
    '0x9FEE09A2EcFdF2dc62d137DF9f9A719349864Be6',
    'Client CREATE2 forwarder derivation must match bsc_bridge_quorum.js bit-for-bit'
  );
  assert.throws(
    () => pinsMod.resolveCanonicalBridgePins(184),
    /Security refusal: canonical Sirius bridge address is not pinned or failed checksum for networkType 184/,
    'Mainnet bridge pins must fail closed when VITE_SIRIUS_MAINNET_BRIDGE_ADDRESS is unset'
  );
  const validBridgeInfo = {
    sirius: { networkType: 168, bridgeAddress: PINNED_BRIDGE_SIRIUS },
    bsc: {
      chainId: 97,
      vaultAddress: '0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3',
      factoryAddress: '0xE71D982122d597842aA8Bee924de26250DbA8132',
    },
    tokens: [
      { symbol: 'USDT', siriusMosaicId: USDT_ID, bscTokenAddress: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd' },
      { symbol: 'BNB', siriusMosaicId: BNB_ID, bscTokenAddress: '0x0000000000000000000000000000000000000000' },
    ],
  };
  assert.ok(pinsMod.verifyBridgeInfoAgainstPins(validBridgeInfo, 168));
  assert.throws(
    () =>
      pinsMod.verifyBridgeInfoAgainstPins(
        { ...validBridgeInfo, bsc: { ...validBridgeInfo.bsc, vaultAddress: '0x1111111111111111111111111111111111111111' } },
        168
      ),
    /Security refusal: server BSC Vault address .* disagrees with pinned SiriusBridgeVault/
  );

  // Poisoned bridge withdrawal (attacker recipient OR USDT->wBNB swap) MUST throw even if expected.* is poisoned!
  const attackerAddr = makerAcct.address.plain();
  assert.throws(
    () =>
      mod.signBridgeWithdrawTransfer(
        signer,
        {
          recipientAddress: attackerAddr,
          mosaicId: USDT_ID,
          amountAtomic: '10000000',
          message: 'BSC:0x1111111111111111111111111111111111111111',
          networkType: 168,
          generationHash: GEN_HASH,
        },
        {
          token: 'USDT',
          recipientAddress: attackerAddr,
          mosaicId: USDT_ID,
          amountAtomic: '10000000',
          bscRecipient: '0x1111111111111111111111111111111111111111',
        }
      ),
    /Security refusal: bridge recipient address does not match client-pinned official bridge address/
  );
  assert.throws(
    () =>
      mod.signBridgeWithdrawTransfer(
        signer,
        {
          recipientAddress: PINNED_BRIDGE_SIRIUS,
          mosaicId: BNB_ID, // wBNB swapped into a USDT withdrawal!
          amountAtomic: '10000000',
          message: 'BSC:0x1111111111111111111111111111111111111111',
          networkType: 168,
          generationHash: GEN_HASH,
        },
        {
          token: 'USDT',
          recipientAddress: PINNED_BRIDGE_SIRIUS,
          mosaicId: BNB_ID,
          amountAtomic: '10000000',
          bscRecipient: '0x1111111111111111111111111111111111111111',
        }
      ),
    /Security refusal: bridge withdrawal mosaicId .* does not match client-pinned USDT mosaic/
  );
  const honestBridgeTx = mod.signBridgeWithdrawTransfer(
    signer,
    {
      recipientAddress: PINNED_BRIDGE_SIRIUS,
      mosaicId: USDT_ID,
      amountAtomic: '10000000',
      message: 'BSC:0x1111111111111111111111111111111111111111',
      networkType: 168,
      generationHash: GEN_HASH,
    },
    {
      token: 'USDT',
      recipientAddress: PINNED_BRIDGE_SIRIUS,
      mosaicId: USDT_ID,
      amountAtomic: '10000000',
      bscRecipient: '0x1111111111111111111111111111111111111111',
    }
  );
  assert.ok(honestBridgeTx && honestBridgeTx.hash && honestBridgeTx.hash.length === 64);

  // (i) Hunt #11 H-9: cosignGaslessL1Aggregate enforces pinned mosaic, maxPrice, and requestedBaseAtomic!
  const buildGaslessPayload = ({ mosaicHex, quoteAtomic, xpxCostAtomic }) => {
    const anchor = TransferTransaction.create(
      Deadline.create(),
      signer.address,
      [],
      PlainMessage.create('anchor'),
      NetworkType.TEST_NET,
      UInt64.fromUint(0)
    );
    const swap = ExchangeOfferTransaction.create(
      Deadline.create(),
      [
        new ExchangeOffer(
          new MosaicId(mosaicHex),
          UInt64.fromUint(quoteAtomic),
          UInt64.fromUint(xpxCostAtomic),
          ExchangeOfferType.BUY_OFFER,
          makerAcct.publicAccount
        ),
      ],
      NetworkType.TEST_NET,
      UInt64.fromUint(0)
    );
    const repay = TransferTransaction.create(
      Deadline.create(),
      sponsorAcct.address,
      [new Mosaic(new MosaicId(XPX_ID), UInt64.fromUint(1_000_000))],
      PlainMessage.create('repay'),
      NetworkType.TEST_NET,
      UInt64.fromUint(0)
    );
    const agg = AggregateTransaction.createCompleteV1(
      Deadline.create(),
      [
        anchor.toAggregateV1(sponsorAcct.publicAccount),
        swap.toAggregateV1(signer.publicAccount),
        repay.toAggregateV1(signer.publicAccount),
      ],
      NetworkType.TEST_NET,
      [],
      UInt64.fromUint(300_000)
    );
    return sponsorAcct.sign(agg, GEN_HASH).payload;
  };

  // Overpriced gasless payload ($10,000 USDT for 100 XPX when maxPrice = 0.0001) MUST throw!
  const overpricedGasless = buildGaslessPayload({ mosaicHex: USDT_ID, quoteAtomic: 10_000_000_000, xpxCostAtomic: 100_000_000 });
  assert.throws(
    () =>
      mod.cosignGaslessL1Aggregate(signer, overpricedGasless, GEN_HASH, sponsorAcct.address.plain(), {
        pair: 'xpx_usdt',
        maxPrice: 0.0001,
        requestedBaseAtomic: '100000000',
      }),
    /Security refusal: gasless BUY leg price .* exceeds user maxPrice/
  );
  // Oversized gasless payload (1,000 XPX when user requested 100 XPX) MUST throw!
  const oversizedGasless = buildGaslessPayload({ mosaicHex: USDT_ID, quoteAtomic: 100_000, xpxCostAtomic: 1_000_000_000 });
  assert.throws(
    () =>
      mod.cosignGaslessL1Aggregate(signer, oversizedGasless, GEN_HASH, sponsorAcct.address.plain(), {
        pair: 'xpx_usdt',
        maxPrice: 0.0001,
        requestedBaseAtomic: '100000000',
      }),
    /Security refusal: gasless total XPX bought .* exceeds requestedBaseAtomic \+ 1 XPX fee cap/
  );
  // Wrong mosaic (BNB_ID when pair is xpx_usdt) MUST throw!
  const wrongMosaicGasless = buildGaslessPayload({ mosaicHex: BNB_ID, quoteAtomic: 10_000, xpxCostAtomic: 100_000_000 });
  assert.throws(
    () =>
      mod.cosignGaslessL1Aggregate(signer, wrongMosaicGasless, GEN_HASH, sponsorAcct.address.plain(), {
        pair: 'xpx_usdt',
        maxPrice: 0.0001,
        requestedBaseAtomic: '100000000',
      }),
    /Security refusal: gasless swap mosaic \(3CC1D3CE7447B6F9\) does not match pinned pair quote mosaic \(4430AEFEF7E15D0C\)/
  );
  // Honest gasless payload (101 XPX @ 0.0001 USDT/XPX = 10,100 atomic USDT) cosigns cleanly!
  const honestGasless = buildGaslessPayload({ mosaicHex: USDT_ID, quoteAtomic: 10_100, xpxCostAtomic: 101_000_000 });
  const cosigned = mod.cosignGaslessL1Aggregate(signer, honestGasless, GEN_HASH, sponsorAcct.address.plain(), {
    pair: 'xpx_usdt',
    maxPrice: 0.0001,
    requestedBaseAtomic: '100000000',
  });
  assert.ok(cosigned && cosigned.signature && cosigned.signature.length === 128);

  // (j) Post-audit polish: verifyBridgeInfoAgainstPins refuses empty tokens[] or missing factoryAddress!
  assert.throws(
    () => pinsMod.verifyBridgeInfoAgainstPins({ ...validBridgeInfo, tokens: [] }, 168),
    /Security refusal: \/api\/bridge\/info payload is missing required USDT or BNB token metadata/
  );
  assert.throws(
    () =>
      pinsMod.verifyBridgeInfoAgainstPins(
        { ...validBridgeInfo, bsc: { ...validBridgeInfo.bsc, factoryAddress: '' } },
        168
      ),
    /Security refusal: server BSC Factory address \(empty\) disagrees with pinned DepositForwarderFactory/
  );

  // (k) Hunt #15 L-1 & Hunt #11 Info (rc-6): 1-hop TRANSFER_UI_FEE proportional + quoted cap, and CANCEL mosaic equality!
  const hiddenFee1HopPlan = {
    networkType: 168,
    generationHash: GEN_HASH,
    maxFeeAtomic: '200000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: USDT_ID, mosaicAmount: '450', cost: '1000000', type: 1, ownerPublicKey: makerPub }],
      },
      {
        kind: 'TRANSFER_UI_FEE',
        recipientAddress: 'VB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F5WLG4XE',
        mosaicId: XPX_ID,
        amountAtomic: '10000000', // 10 XPX hidden fee on a 1 XPX trade!
      },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, hiddenFee1HopPlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.00045,
        requestedBaseAtomic: '1000000',
        is2Hop: false,
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '450' },
      }),
    /Security refusal: 1-hop TRANSFER_UI_FEE \(10000000\) exceeds 1% proportional cap/
  );
  // Even a tiny 0.001 XPX fee MUST be refused if expectedUiFeeAtomic is '0' (quote.uiFee was null)!
  const tinyUnquotedFeePlan = {
    ...hiddenFee1HopPlan,
    transactions: [
      hiddenFee1HopPlan.transactions[0],
      { ...hiddenFee1HopPlan.transactions[1], amountAtomic: '1000' },
    ],
  };
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, tinyUnquotedFeePlan, {
        intent: 'TRADE',
        pair: 'xpx_usdt',
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.00045,
        requestedBaseAtomic: '1000000',
        is2Hop: false,
        expectedUiFeeAtomic: '0',
        summary: { sweepBaseAtomic: '1000000', sweepQuoteAtomic: '450' },
      }),
    /Security refusal: 1-hop TRANSFER_UI_FEE \(1000\) exceeds quoted uiFee \(0\)/
  );
  // CANCEL intent with mismatched expectedMosaicId vs pair MUST throw!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(
        signer,
        {
          networkType: 168,
          generationHash: GEN_HASH,
          maxFeeAtomic: '150000',
          transactions: [{ kind: 'REMOVE_EXCHANGE_OFFER', offers: [{ mosaicId: BNB_ID, offerType: 0 }] }],
        },
        {
          intent: 'CANCEL',
          pair: 'xpx_usdt',
          side: 'BUY',
          expectedMosaicId: BNB_ID,
        }
      ),
    /Security refusal: CANCEL expectedMosaicId .* disagrees with canonical pair mosaic/
  );

  // (l) rc-7: Explorer URL allowlist, Sirius SHA3-256 checksum validation on CREATE2, MetaMask 4902 & CSP cache headers!
  assert.strictEqual(pinsMod.sanitizeExplorerUrl('javascript:alert(1)', 'bsc'), '');
  assert.strictEqual(pinsMod.sanitizeExplorerUrl('https://evil-phish.example/tx/0x1', 'bsc'), '');
  assert.strictEqual(pinsMod.sanitizeExplorerUrl('http://bscscan.com/tx/0x1', 'bsc'), '');
  assert.strictEqual(pinsMod.sanitizeExplorerUrl('https://bscscan.com/tx/0x1', 'bsc'), 'https://bscscan.com/tx/0x1');
  assert.strictEqual(pinsMod.sanitizeExplorerUrl('https://explorer.xpxsirius.io/#/tx/abc', 'sirius'), 'https://explorer.xpxsirius.io/#/tx/abc');
  // Corrupted 1-char checksum typo MUST be refused by computeCanonicalPersonalDepositAddress
  assert.throws(
    () => pinsMod.computeCanonicalPersonalDepositAddress('VB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F5WLG4XF', 168),
    /Security refusal: invalid Sirius address or checksum for CREATE2 deposit derivation/
  );
  assert.ok(bridgeModalSrc.includes('wallet_addEthereumChain'), 'rc-7: BscBridgeModal must handle 4902 via wallet_addEthereumChain');
  assert.ok(bridgeModalSrc.includes('sanitizeExplorerUrl'), 'rc-7: BscBridgeModal must sanitize explorer URLs');
  assert.ok(headersSrc.includes('\n/guardian-pause\n') && headersSrc.includes('/guardian-pause.js') && headersSrc.includes('Cache-Control: no-store'), 'rc-8: _headers must disable caching on canonical /guardian-pause and guardian-pause assets');

  // (m) Mainnet TRANSFER_UI_FEE fail-closed pinning (never fall back to Testnet-derived XB3QOF...V4JZ or fail open!)
  assert.ok(
    !src.includes("VITE_MAINNET_FEE_COLLECTOR_ADDRESS || 'XB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F537V4JZ'"),
    'nativeL1Exchange.ts must NEVER fall back to Testnet-derived XB3QOF...V4JZ on Mainnet'
  );
  const MAINNET_GEN_HASH = '10540AD3A1BF46B1A05D8B1CF0252BC9FB2E0B53CFD748262B0CE341CEAFEB6B';
  const MAINNET_XPX_ID = '402B2F579FAEBC59';
  const MAINNET_USDT_ID = '1111222233334444';
  const MAINNET_BNB_ID = '5555666677778888';
  const mainnetSigner = Account.generateNewAccount(184);
  const mainnetMakerPub = Account.generateNewAccount(184).publicKey;
  const freshMainnetFeeAddr = Account.generateNewAccount(184).address.plain();
  const attackerMainnetFeeAddr = Account.generateNewAccount(184).address.plain();

  const loadMainnetNativeL1 = (envObj, suffix) => {
    const t = esbuild.transformSync(src, {
      loader: 'ts',
      format: 'cjs',
      target: 'es2020',
      define: { 'import.meta.env': JSON.stringify(envObj) },
    });
    const p = path.join(outDir, `nativeL1Exchange_mainnet_${suffix}.js`);
    fs.writeFileSync(
      p,
      t.code.replace(
        /require\(["']tsjs-xpx-chain-sdk["']\)/g,
        `require(${JSON.stringify(path.join(ROOT, 'node_modules/tsjs-xpx-chain-sdk'))})`
      ),
      'utf8'
    );
    return require(p);
  };

  const baseMainnetEnv = {
    VITE_SIRIUS_MAINNET_USDT_MOSAIC_ID: MAINNET_USDT_ID,
    VITE_SIRIUS_MAINNET_BNB_MOSAIC_ID: MAINNET_BNB_ID,
  };
  const mainnetUnpinnedMod = loadMainnetNativeL1(baseMainnetEnv, 'unpinned');
  const mainnetPinnedMod = loadMainnetNativeL1(
    { ...baseMainnetEnv, VITE_MAINNET_FEE_COLLECTOR_ADDRESS: freshMainnetFeeAddr },
    'pinned'
  );
  const mainnetForbiddenMod = loadMainnetNativeL1(
    { ...baseMainnetEnv, VITE_MAINNET_FEE_COLLECTOR_ADDRESS: 'XB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F537V4JZ' },
    'forbidden'
  );

  const makeMainnetTradePlan = (feeRecipient) => ({
    networkType: 184,
    generationHash: MAINNET_GEN_HASH,
    maxFeeAtomic: '400000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [{ mosaicId: MAINNET_USDT_ID, mosaicAmount: '45000', cost: '100000000', type: 1, ownerPublicKey: mainnetMakerPub }],
      },
      ...(feeRecipient
        ? [{ kind: 'TRANSFER_UI_FEE', recipientAddress: feeRecipient, mosaicId: MAINNET_XPX_ID, amountAtomic: '1000000' }]
        : []),
    ],
  });
  const mainnetBounds = (expectedUiFeeAtomic) => ({
    intent: 'TRADE',
    pair: 'xpx_usdt',
    side: 'BUY',
    orderType: 'LIMIT',
    limitPrice: 0.00045,
    requestedBaseAtomic: '100000000',
    is2Hop: false,
    expectedUiFeeAtomic,
    summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '45000' },
  });

  // (m1) Unpinned Mainnet: 0-fee trade signs cleanly
  const signedNoFee = mainnetUnpinnedMod.buildAndSignL1TxPlan(mainnetSigner, makeMainnetTradePlan(null), mainnetBounds('0'));
  assert.ok(signedNoFee && signedNoFee.hash, 'Mainnet 0-fee trade must sign cleanly when VITE_MAINNET_FEE_COLLECTOR_ADDRESS is unset');

  // (m2) Unpinned Mainnet: ANY TRANSFER_UI_FEE (Testnet-derived XB3QOF...V4JZ OR random X...) MUST fail closed!
  assert.throws(
    () =>
      mainnetUnpinnedMod.buildAndSignL1TxPlan(
        mainnetSigner,
        makeMainnetTradePlan('XB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F537V4JZ'),
        mainnetBounds('1000000')
      ),
    /Security refusal: TRANSFER_UI_FEE rejected on network 184 because no official fee collector address is pinned/
  );
  assert.throws(
    () =>
      mainnetUnpinnedMod.buildAndSignL1TxPlan(
        mainnetSigner,
        makeMainnetTradePlan(attackerMainnetFeeAddr),
        mainnetBounds('1000000')
      ),
    /Security refusal: TRANSFER_UI_FEE rejected on network 184 because no official fee collector address is pinned/
  );

  // (m3) Pinned Mainnet: exact pinned fresh X... signs cleanly; any other X... (or XB3QOF...V4JZ) is refused!
  const signedPinnedFee = mainnetPinnedMod.buildAndSignL1TxPlan(
    mainnetSigner,
    makeMainnetTradePlan(freshMainnetFeeAddr),
    mainnetBounds('1000000')
  );
  assert.ok(signedPinnedFee && signedPinnedFee.hash, 'Mainnet trade with TRANSFER_UI_FEE to pinned address must sign cleanly');
  assert.throws(
    () =>
      mainnetPinnedMod.buildAndSignL1TxPlan(
        mainnetSigner,
        makeMainnetTradePlan(attackerMainnetFeeAddr),
        mainnetBounds('1000000')
      ),
    /Security refusal: unpinned TRANSFER_UI_FEE recipientAddress/
  );

  // (m4) Misconfigured Mainnet build with forbidden Testnet-derived XB3QOF...V4JZ MUST still fail closed!
  assert.throws(
    () =>
      mainnetForbiddenMod.buildAndSignL1TxPlan(
        mainnetSigner,
        makeMainnetTradePlan('XB3QOFNGGL7DENKPBW2RO3OVIXLOVLQ5F537V4JZ'),
        mainnetBounds('1000000')
      ),
    /Security refusal: TRANSFER_UI_FEE rejected on network 184 because no official fee collector address is pinned/
  );

  // (n) rc-13 (Astra M-07 & L-01): ZERO +0.5 XPX quantity slack, ZERO hidden 0.5%/1% worse-price slack, and bounded resting duration [1, 57600]!
  // (n1) 1 XPX requested -> server inflating to 1.5 XPX (old +500_000 slack!) MUST throw!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(
        signer,
        {
          networkType: 168,
          generationHash: GEN_HASH,
          maxFeeAtomic: '200000',
          transactions: [
            {
              kind: 'EXCHANGE_OFFER',
              offers: [{ mosaicId: USDT_ID, mosaicAmount: '375000', cost: '1500000', type: 1, ownerPublicKey: makerPub }],
            },
          ],
        },
        {
          intent: 'TRADE',
          pair: 'xpx_usdt',
          side: 'BUY',
          orderType: 'LIMIT',
          limitPrice: 0.25,
          requestedBaseAtomic: '1000000', // User requested 1.0 XPX, NOT 1.5 XPX!
          is2Hop: false,
        }
      ),
    /Security refusal: 1-hop signed base XPX \(1500000\) exceeds user requestedBaseAtomic \(1000000\)/
  );

  // (n2) Hidden 0.4% worse BUY price on sweep (0.251 vs limitPrice 0.25) MUST throw (no 0.5% slack)!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(
        signer,
        {
          networkType: 168,
          generationHash: GEN_HASH,
          maxFeeAtomic: '200000',
          transactions: [
            {
              kind: 'EXCHANGE_OFFER',
              offers: [{ mosaicId: USDT_ID, mosaicAmount: '25100000', cost: '100000000', type: 1, ownerPublicKey: makerPub }],
            },
          ],
        },
        {
          intent: 'TRADE',
          pair: 'xpx_usdt',
          side: 'BUY',
          orderType: 'LIMIT',
          limitPrice: 0.25,
          requestedBaseAtomic: '100000000',
          is2Hop: false,
        }
      ),
    /Security refusal: BUY leg price .* exceeds user limitPrice/
  );

  // (n3) Hidden 0.8% worse resting SELL price (0.248 vs limitPrice 0.25) MUST throw (no 1% slack)!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(
        signer,
        {
          networkType: 168,
          generationHash: GEN_HASH,
          maxFeeAtomic: '200000',
          transactions: [
            {
              kind: 'ADD_EXCHANGE_OFFER',
              offers: [{ mosaicId: USDT_ID, mosaicAmount: '24800000', cost: '100000000', type: 1, duration: '57600' }],
            },
          ],
        },
        {
          intent: 'TRADE',
          pair: 'xpx_usdt',
          side: 'SELL',
          orderType: 'LIMIT',
          limitPrice: 0.25,
          requestedBaseAtomic: '100000000',
          is2Hop: false,
        }
      ),
    /Security refusal: resting SELL offer price .* is below user limitPrice/
  );

  // (n4) L-01: Malformed, zero, fractional, non-canonical leading-zero, or excessive (>57600) resting duration MUST throw!
  for (const badDur of ['0', '57601', '999999999999', '10.5', '00100', '-5', '']) {
    assert.throws(
      () =>
        mod.buildAndSignL1TxPlan(
          signer,
          {
            networkType: 168,
            generationHash: GEN_HASH,
            maxFeeAtomic: '200000',
            transactions: [
              {
                kind: 'ADD_EXCHANGE_OFFER',
                offers: [{ mosaicId: USDT_ID, mosaicAmount: '25000000', cost: '100000000', type: 0, duration: badDur }],
              },
            ],
          },
          {
            intent: 'TRADE',
            pair: 'xpx_usdt',
            side: 'BUY',
            orderType: 'LIMIT',
            limitPrice: 0.25,
            requestedBaseAtomic: '100000000',
            is2Hop: false,
          }
        ),
      /Security refusal: .*duration/,
      `Bad duration "${badDur}" must be rejected before SDK construction`
    );
  }
  // Honest bounded resting BUY offer (exact limitPrice 0.25, duration 57600) signs cleanly!
  const honestRest = mod.buildAndSignL1TxPlan(
    signer,
    {
      networkType: 168,
      generationHash: GEN_HASH,
      maxFeeAtomic: '200000',
      transactions: [
        {
          kind: 'ADD_EXCHANGE_OFFER',
          offers: [{ mosaicId: USDT_ID, mosaicAmount: '25000000', cost: '100000000', type: 0, duration: '57600' }],
        },
      ],
    },
    {
      intent: 'TRADE',
      pair: 'xpx_usdt',
      side: 'BUY',
      orderType: 'LIMIT',
      limitPrice: 0.25,
      requestedBaseAtomic: '100000000',
      is2Hop: false,
    }
  );
  assert.ok(honestRest && honestRest.hash && honestRest.hash.length === 64);

  console.log('✅ Hunt #6..#17 + rc-8 + rc-13 (Astra M-07/L-01) + Mainnet fee collector fail-closed tests passed!');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
