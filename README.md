# Sirius Web Wallet & L1 Exchange Frontend

Vue 3 + TypeScript web wallet, **Sirius L1 Central Limit Order Book (CLOB) Exchange**, and **BSC <-> Sirius Bridge** frontend deployed on **Cloudflare Workers Static Assets**.

- **Repository:** `https://github.com/igorgoc/web-wallet-exchange`
- **Backend repository:** `https://github.com/igorgoc/sirius-clob-backend`

---

## Features

### 1. Non-Custodial Sirius Web Wallet
- Create, import, and manage ProximaX Sirius accounts on **Testnet 2 (Network `168`, `V...`)** and **Mainnet (Network `184`, `X...`)**.
- Supports standard transfers, mosaics/assets, namespaces, multisig accounts, and delegated harvesting.
- **Trading key security:** Unlocked trading keys are kept strictly in memory (single closure holder with a 20-minute inactivity auto-lock) and are never written to `sessionStorage` or `localStorage`.

### 2. Sirius L1 CLOB Exchange (`#/clob-exchange`)
- Spot orderbook trading (`XPX/USDT`, `XPX/BNB`), live WebSocket depth & trade tape, interactive OHLCV charts, limit/market orders, and 2-hop atomic routing.
- Connects to the Sirius CLOB backend API (`sirius-clob-backend`).

### 3. BSC <-> Sirius Bridge (`BscBridgeModal`)
- Two-way BNB and BEP-20 USDT bridging between **BSC (Chain ID `97` Testnet / `56` Mainnet)** and **Sirius L1**.
- Supports both **Direct Address (keyless CREATE2 forwarder, no MetaMask required)** and **MetaMask direct vault deposit**.
- Client-side **SHA3-256 Sirius address checksum validation** before submitting any deposit.
- Live Proof-of-Reserves view and censorship-resistant self-claim withdrawal proof export.
- **Trust Model Notice:** The Mainnet bridge launches as an **operator-run, single-host capped beta** protected by explicit outflow/deposit/hot-float caps, a 48-hour on-chain Timelock, offline multisig/guardian keys, and external monitoring.

---

## Security Headers & Cloudflare Workers Deployment

Static assets are deployed via **Cloudflare Workers** (`wrangler.json`, serving `./dist`) with HTTP security headers in `public/_headers`:
- Strict `Content-Security-Policy` (`frame-ancestors 'none'`, no `'unsafe-inline'` in `script-src`, explicit `connect-src` allowlist for the CLOB backend, Sirius nodes including `:3000`, and BSC RPCs).
- `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.

---

## Developer Quick Start

### Prerequisites
- **Node.js:** `v20.x` (LTS)
- **npm:** `v10.x+`

### Commands
```bash
# Install dependencies
npm ci

# Local development server
npm run dev

# TypeScript type check (0 errors)
npm run type-check

# Unit & security tests
npm run test:unit

# Production build (outputs ./dist including dist/_headers)
npm run build

# Local Cloudflare Workers preview (serves dist/_headers accurately)
npx wrangler dev
```
