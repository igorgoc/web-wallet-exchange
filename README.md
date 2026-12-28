# Sirius Web Wallet & Native L1 DEX Frontend

Vue 3 + TypeScript non-custodial web wallet, **Sirius Native L1 Exchange (`catapult.plugins.exchange`)**, and **BSC <-> Sirius Bridge** frontend deployed on **Cloudflare Workers Static Assets**.

- **Repository:** `https://github.com/igorgoc/web-wallet-exchange` (Frozen Mainnet Release: **`rc-15.2`**)
- **Backend repository:** `https://github.com/igorgoc/sirius-clob-backend` (Frozen Mainnet Release: **`rc-16.4`**)

---

## Features

### 1. Non-Custodial Sirius Web Wallet
- Create, import, and manage ProximaX Sirius accounts on **Sirius Mainnet (Network `184`, `X...`)** and **Sirius Testnet 2 (Network `168`, `V...`)**.
- Supports standard transfers, mosaics/assets, namespaces, multisig accounts, and delegated harvesting.
- **Trading key security:** Unlocked trading keys live strictly in memory (single closure holder with a 20-minute inactivity auto-lock) and are never written to `sessionStorage` or `localStorage`.

### 2. Sirius Native L1 Exchange (`#/clob-exchange`)
- 100% non-custodial on-chain spot orderbook trading (`XPX/USDT`, `XPX/BNB`, and atomic 2-hop `BNB/USDT` via `XPX`) powered by `catapult.plugins.exchange`.
- Live WebSocket depth & trade tape, interactive OHLCV charts, limit/market/post-only orders, 1-click atomic order replace/cancel, and strict client-side transaction verification before signing.

### 3. BSC <-> Sirius Bridge (`BscBridgeModal`)
- Two-way BNB and BEP-20 USDT bridging between **BSC Mainnet (Chain ID `56`)** / **BSC Testnet (Chain ID `97`)** and **Sirius L1**.
- Supports both **Direct Address (keyless CREATE2 forwarder, no MetaMask required)** and **MetaMask direct vault deposit**, cross-checked against build-time canonical client pins.
- Client-side **SHA3-256 Sirius address checksum validation** before submitting any deposit.
- Live Proof-of-Reserves view and censorship-resistant self-claim withdrawal proof export.
- **Trust Model Notice:** The Mainnet bridge launches as an **operator-run, single-host capped beta** protected by explicit outflow/deposit/hot-float caps (`0.1 BNB + 40 USDT` max configured outstanding deposit TVL in Private Solo phase), a configured **48-hour on-chain Timelock** (`BridgeTimelock`), offline `SAFE` multisig and `B4` guardian key separation, and external zero-key Cloudflare monitoring.

### 4. Standalone Emergency Guardian Pause Page (`/guardian-pause.html`)
- Zero-dependency static pause page for the offline Emergency Guardian (`B4`) to call `SiriusBridgeVault.pause()` directly via MetaMask Mobile or hardware wallet, with a Zero-Cloudflare direct BscScan WriteContract fallback.
- *(Note: During the Private Solo phase on `rc-15.2`, select **BSC Mainnet (Chain ID 56)** in the network dropdown before connecting `B4`; Stage 7 public cutover switches the default dropdown to `56`.)*

---

## Live Mainnet Public Contracts & Canonical Wallet Labels (Zero Secrets)

| Label | Network | Public Address / ID | Role |
|---|---|---|---|
| **`SAFE`** | BSC (`56`) | `0x20CB499B176124542b4366937A03c789a886451e` | 2-of-3 Gnosis Safe (`B1`/`B2`/`B3`): Timelock admin + `UNPAUSER` + `RISK_REDUCER` |
| **`B4`** | BSC (`56`) | `0x747215eA408dCEB484924238967aa06E5B352Ae2` | Phone Emergency Guardian (`GUARDIAN_ROLE`, `pause()` only) |
| **`B6`** | BSC (`56`) | `0xC022a434dE59508Ed8c970b511956CCF22cCa599` | ThinkPad BSC Relayer (gas-only) |
| **`B7`–`B9`** | BSC (`56`) | `0x962e...4A9`, `0x87Dc...48`, `0x3ffA...2A0` | Isolated `bsc-signer-1..3` (2-of-3 EIP-712 quorum) |
| **`S1`** | Sirius (`184`) | `XBXJ7IL2TWAHPTNSBUVO73QUY7T4KLRBKAB7CMRB` | 2-of-2 Cold Mosaic Creator & Burn Vault (`S2`+`S3` cosigners) |
| **`S4`** | Sirius (`184`) | `XCOIZWU2JTFTSYA365IEKGNI5A24D22WYIKYCQPH` | ThinkPad Sirius Hot Float |
| **Vault** | BSC (`56`) | `0xBE370b017659058f83b2Ccf36C7980e086AF65a6` | `SiriusBridgeVault` (deploy block `141876129`) |
| **Factory** | BSC (`56`) | `0xD247C951519933dCc38767a162b2f3bd204A5BB4` | `DepositForwarderFactory` |
| **Timelock** | BSC (`56`) | `0x9Fb4BabE1B3D03a556c425936046D3e485634f3c` | `BridgeTimelock` (`172,800s` = 48h) |
| **Mosaics** | Sirius (`184`) | `XPX: 402B2F579FAEBC59` · `wUSDT: 1F860AF8E86E6BB0` · `wBNB: 29359BDADDA3F2FD` | Native XPX + permanent 6-dec wrapped mosaics |

---

## Mainnet Build-Time Environment Variables (Required — Fail-Closed)

A plain `npm run build` without the `VITE_*` Mainnet pins below intentionally **fails closed** on Mainnet DEX, Bridge, and Guardian Pause. Copy [`.env.example`](.env.example) or export these variables before `npm run build`:

| Variable | Live Mainnet Value | Notes |
|---|---|---|
| `VITE_BSC_MAINNET_VAULT_ADDRESS` | `0xBE370b017659058f83b2Ccf36C7980e086AF65a6` | Pinned in Bridge UI & injected into `dist/guardian-pause.js` |
| `VITE_BSC_MAINNET_FACTORY_ADDRESS` | `0xD247C951519933dCc38767a162b2f3bd204A5BB4` | Used for local CREATE2 deposit address verification |
| `VITE_BSC_MAINNET_USDT_ADDRESS` | `0x55d398326f99059fF775485246999027B3197955` | Canonical BSC Mainnet BEP-20 USDT |
| `VITE_SIRIUS_MAINNET_BRIDGE_ADDRESS` | `XBXJ7IL2TWAHPTNSBUVO73QUY7T4KLRBKAB7CMRB` | `S1` 2-of-2 Sirius Burn Vault |
| `VITE_SIRIUS_MAINNET_USDT_MOSAIC_ID` | `1F860AF8E86E6BB0` | Permanent Mainnet `wUSDT` mosaic |
| `VITE_SIRIUS_MAINNET_BNB_MOSAIC_ID` | `29359BDADDA3F2FD` | Permanent Mainnet `wBNB` mosaic |
| `VITE_CLOB_MAINNET_API_URL` | `http://127.0.0.1:8088` *(solo)* or `https://api.<domain>` *(public)* | Auto-injected into `dist/_headers` CSP when `https://` |
| `VITE_MAINNET_FEE_COLLECTOR_ADDRESS` | *(leave unset when `L1_EXCHANGE_UI_FEE_BPS=0`)* | Required `X...` collector only if backend UI fee > 0 |

---

## Security Headers & Cloudflare Workers Deployment

Static assets are deployed via **Cloudflare Workers** (`wrangler.json`, serving `./dist`) with HTTP security headers in `public/_headers`:
- Strict `Content-Security-Policy` (`frame-ancestors 'none'`, no `'unsafe-inline'` in `script-src`, explicit `connect-src` allowlist for the backend API, Sirius nodes including `:3000`, and BSC RPCs).
- `vite.config.ts` automatically appends any public `https://` `VITE_CLOB_MAINNET_API_URL` (and its `wss://` WebSocket origin) into `dist/_headers` at build time.
- **Private Solo Mode Note:** When testing locally against an SSH-tunneled backend (`VITE_CLOB_MAINNET_API_URL=http://127.0.0.1:8088`), serve `./dist` with `npx vite preview --port 3030` (open strictly at `http://localhost:3030`) rather than `wrangler dev`, because `dist/_headers` enforces `upgrade-insecure-requests` and does not allow plain `http://127.0.0.1:8088`.

---

## Developer Quick Start

### Prerequisites
- **Node.js:** `v20.x` (LTS, see `.nvmrc`)
- **npm:** `v10.x+`

### Commands
```bash
# Install dependencies
npm ci

# Local development server (http://localhost:3030)
npm run dev

# TypeScript type check (0 errors)
npm run type-check

# Unit & security tests (including quote/bridge pin binding tests)
npm run test:unit
node scripts/test_l1_quote_binding.mjs

# Production build (export VITE_* Mainnet pins first — see .env.example!)
npm run build

# Private Solo local Mainnet preview (over SSH tunnel to 127.0.0.1:8088)
npx vite preview --port 3030

# Public Cloudflare Workers preview (serves dist/_headers accurately for https:// API builds)
npx wrangler dev
```
