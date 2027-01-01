# Frontend Dependency Risk Assessment (`web-wallet-exchange`, Astra `R-02`)

**Date:** `2027-01-01`  
**Scope:** Production dependency audit (`npm audit --omit=dev`) after safe non-breaking remediation (`npm audit fix`) on PR #26.

---

## 1. Remediated Directly (`npm audit fix`)
Running non-breaking `npm audit fix` updated `package-lock.json` and eliminated:
- **`immutable`** (3 high/critical advisories: `GHSA-wf6x-7x77-mvgw`, `GHSA-xvcm-6775-5m9r`, `GHSA-v56q-mh7h-f735`)
- **`picomatch`** (2 high advisories: `GHSA-3v7f-55p6-f55p`, `GHSA-c2c7-rcm5-vvqj`)

Result:
- Production advisories (`npm audit --omit=dev`): reduced from **5** → **3** (1 moderate, 2 high across 2 packages: `csv-parse` + `zod`/`@vee-validate/zod`).
- Complete tree advisories (`npm audit`, including dev/test tooling): reduced from **32** → **21**.
- Backend (`sirius-clob-backend` combined `main` after PR #46 + PR #47): **`0` vulnerabilities** (`ws@8.23.4`).

---

## 2. Production Applicability Assessment of Remaining `npm audit --omit=dev` Advisories

| Package | Advisory | Severity | Call Site(s) in Application | Production Applicability & Risk Acceptance |
| :--- | :--- | :--- | :--- | :--- |
| `csv-parse` (`<7.0.2`) | `GHSA-8cw4-87c7-c6xx` (prototype replacement via `columns` option) | Moderate | `src/modules/services/submodule/airdropToken/components/SiriusDistributionForm.vue:205` only | **Not reachable in production code.** `parse(data, { trim: true, skip_empty_lines: true })` does **not** enable `columns` (defaults to `false`, emitting plain arrays rather than keyed objects). Moreover, it only parses a local user-selected CSV file inside the optional Airdrop tool, completely isolated from wallet signing, DEX trading, Bridge, and Guardian Pause. Upgrading to `csv-parse@7.x` is a breaking major change; accepted until scheduled post-launch dependency refresh. |
| `zod` (`<4.6.6`, via `@vee-validate/zod`) | `GHSA-mrhx-c7xc-m3w5` (memory exhaustion validating oversized constrained collections) | High | `src/modules/wallet/views/ViewWalletCreate.vue:225` and `src/modules/wallet/views/ViewWalletCreatePrivateKey.vue:237` only | **Not reachable in production code.** Both call sites validate strictly three flat user-typed form strings (`name`, `password`, `confirmPassword`) with `zod.string()` — **zero collection schemas** (`array`, `set`, `map`, `record`) and zero untrusted remote/network payloads. No non-breaking upstream fix exists for `zod` under `@vee-validate/zod@4.12.6`; accepted until upstream `@vee-validate/zod` ships Zod 4.6.6+ compatibility. |

---

## 3. Dev-Only Dependency Advisories (Excluded from Production Runtime `dist/`)
The remaining advisories reported by full `npm audit` belong strictly to development/test/build tooling and are **not** shipped in production runtime bundles (`dist/`):
- `nightwatch`, `chromedriver`, `extract-zip`, `mocha`, `jsdom`, `parse5`, `serialize-javascript`, `uuid`: E2E test runner devDependencies only.
- `esbuild` (`<=0.24.2` dev-server advisory via `vite`): applies exclusively to local Vite dev server (`npm run dev`), never to static production `dist/` bundles served by Cloudflare Workers.
- `minimatch` (nested under `@vue/language-core`, `filelist`, `readdir-glob`): build/type-check tooling only.
- `elliptic` (transitive under `vite-plugin-node-polyfills` -> `crypto-browserify`): devDependency polyfill shim; wallet signing uses Catapult Ed25519 (`tsjs-xpx-chain-sdk`) and EVM Guardian/Bridge uses `ethers` v6 (`@noble/curves` secp256k1), and `guardian-pause.js` is a standalone zero-dependency browser script.
