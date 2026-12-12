#!/usr/bin/env node
/**
 * Regression test for Hunt #6 H-1:
 * Verifies buildAndSignL1TxPlan() refuses a 1000x price-skewed txPlan vs user limitPrice / summary
 * BEFORE signing, while allowing an honest matching txPlan.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tsFile = path.join(ROOT, 'src/modules/services/submodule/clob/nativeL1Exchange.ts');
const src = fs.readFileSync(tsFile, 'utf8');

// 1. Static check that buildAndSignL1TxPlan enforces assertTxPlanEconomicBounds & ViewClobExchange passes bounds
assert.ok(src.includes('assertTxPlanEconomicBounds(txPlan, economicBounds)'), 'buildAndSignL1TxPlan must call assertTxPlanEconomicBounds');
const viewSrc = fs.readFileSync(path.join(ROOT, 'src/modules/services/submodule/clob/views/ViewClobExchange.vue'), 'utf8');
assert.ok(viewSrc.includes('buildAndSignL1TxPlan(signer, quote.txPlan, {'), 'ViewClobExchange must pass economicBounds into buildAndSignL1TxPlan');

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
  // Patch tsjs-xpx-chain-sdk require path so node resolves from project node_modules
  const patchedCode = transformed.code.replace(
    /require\(["']tsjs-xpx-chain-sdk["']\)/g,
    `require(${JSON.stringify(path.join(ROOT, 'node_modules/tsjs-xpx-chain-sdk'))})`
  );
  fs.writeFileSync(compiledPath, patchedCode, 'utf8');
  const mod = require(compiledPath);
  const { Account, NetworkType } = require(path.join(ROOT, 'node_modules/tsjs-xpx-chain-sdk'));
  const signer = Account.generateNewAccount(NetworkType.TEST_NET);
  const makerPub = Account.generateNewAccount(NetworkType.TEST_NET).publicKey;

  const basePlan = {
    networkType: 168,
    generationHash: '56D112C98F7A7E34D1AEDC4BD01BC06CA2276DD546A93E36690B785E82439CA9',
    maxFeeAtomic: '200000',
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [
          {
            mosaicId: '4430AEFEF7E15D0C',
            mosaicAmount: '25000000000', // 25,000 USDT!
            cost: '100000000',           // 100 XPX => 250 USDT/XPX (1000x skew!)
            type: 1,
            ownerPublicKey: makerPub,
          },
        ],
      },
    ],
  };

  // (a) 1000x skewed leg MUST throw BEFORE signing!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, basePlan, {
        side: 'BUY',
        orderType: 'LIMIT',
        limitPrice: 0.25,
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
      }),
    /Security refusal: BUY leg price .* exceeds user limitPrice/,
    '1000x price-skewed BUY leg must be rejected before signing'
  );

  // (b) Market order whose leg quote disagrees with summary MUST throw BEFORE signing!
  assert.throws(
    () =>
      mod.buildAndSignL1TxPlan(signer, basePlan, {
        side: 'BUY',
        orderType: 'MARKET',
        limitPrice: null,
        is2Hop: false,
        summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
      }),
    /Security refusal: signed EXCHANGE_OFFER quote sum .* disagrees with summary\.sweepQuoteAtomic/,
    'Market order summary mismatch must be rejected before signing'
  );

  // (c) Honest matching leg (pay 25 USDT for 100 XPX @ 0.25) signs cleanly!
  const honestPlan = {
    ...basePlan,
    transactions: [
      {
        kind: 'EXCHANGE_OFFER',
        offers: [
          {
            mosaicId: '4430AEFEF7E15D0C',
            mosaicAmount: '25000000', // 25 USDT
            cost: '100000000',        // 100 XPX @ 0.25 USDT/XPX
            type: 1,
            ownerPublicKey: makerPub,
          },
        ],
      },
    ],
  };
  const signed = mod.buildAndSignL1TxPlan(signer, honestPlan, {
    side: 'BUY',
    orderType: 'LIMIT',
    limitPrice: 0.25,
    is2Hop: false,
    summary: { sweepBaseAtomic: '100000000', sweepQuoteAtomic: '25000000' },
  });
  assert.ok(signed && signed.hash && signed.hash.length === 64, 'Honest matching plan must sign cleanly');
  console.log('✅ Hunt #6 H-1 frontend quote-binding regression tests passed (1000x skew & summary mismatch blocked; honest plan signed)!');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
