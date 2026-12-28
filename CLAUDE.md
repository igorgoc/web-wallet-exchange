# ProximaX Sirius Web Wallet & Native L1 DEX — Contributor Guide

Essential architectural invariants and commands for the **ProximaX Sirius Web Wallet, Native L1 Exchange (`catapult.plugins.exchange`), and BSC <-> Sirius Bridge** frontend (`rc-15.2`).

---

## 1. Project Overview

- **Stack:** Vue 3 (Composition API / `<script setup>`), TypeScript, Tailwind CSS / custom dark terminal styling, Vite (`Node.js v20.x`).
- **Port:** Runs on port `3030` (`http://localhost:3030`).
- **Core Features:**
  - Non-custodial Sirius Web Wallet (Mainnet `184` `X...` & Testnet 2 `168` `V...`: account creation, transfers, mosaics, namespaces, multisig, delegated harvesting).
  - Native L1 Exchange Interface (`src/modules/services/submodule/clob/views/ViewClobExchange.vue` at route `/#/clob-exchange`): `XPX/USDT`, `XPX/BNB`, and atomic 2-hop `BNB/USDT` via `XPX`.
  - Cross-Chain BSC <-> Sirius Bridge UI (`src/modules/services/submodule/clob/components/BscBridgeModal.vue`, opened inside `/#/clob-exchange`).
  - Standalone Guardian Emergency Pause page (`public/guardian-pause.html` + `public/guardian-pause.js`, served at `/guardian-pause.html`).

---

## 2. Key Architectural Invariants

### A. Backend API Base Resolution (`src/modules/services/submodule/clob/clobConfig.ts`)
- **Mainnet (`184` / `X...`):** Strictly requires `VITE_CLOB_MAINNET_API_URL` at build time (fails closed if unset). Plain `http://` is permitted **only** on `localhost` / `127.0.0.1` / `[::1]` (Private Solo SSH tunnel mode via `npx vite preview --port 3030`); public deployments require `https://`.
- **Testnet 2 (`168` / `V...`):** Resolves `VITE_CLOB_TESTNET2_API_URL` (defaulting to the Testnet 2 backend URL).

### B. Canonical Network Profiles, Contracts & Mosaics
- **Sirius Mainnet (Network `184`, prefix `X`) <-> BSC Mainnet (Chain ID `56`):**
  - `generationHash`: `10540AD3A1BF46B1A05D8B1CF0252BC9FB2E0B53CFD748262B0CE341CEAFEB6B`
  - Native XPX (`prx.xpx` = `bffb42a19116bdf6`): **`402B2F579FAEBC59`**
  - Wrapped USDT (`wUSDT`, 6 dec): **`1F860AF8E86E6BB0`** *(injected via `VITE_SIRIUS_MAINNET_USDT_MOSAIC_ID`)*
  - Wrapped BNB (`wBNB`, 6 dec): **`29359BDADDA3F2FD`** *(injected via `VITE_SIRIUS_MAINNET_BNB_MOSAIC_ID`)*
  - Sirius Burn Vault (`S1`, 2-of-2 multisig): **`XBXJ7IL2TWAHPTNSBUVO73QUY7T4KLRBKAB7CMRB`**
  - BSC Vault (`0xBE370b017659058f83b2Ccf36C7980e086AF65a6`), Factory (`0xD247C951519933dCc38767a162b2f3bd204A5BB4`), Timelock (`0x9Fb4BabE1B3D03a556c425936046D3e485634f3c`), USDT (`0x55d398326f99059fF775485246999027B3197955`).
  - Legacy placeholders (`7525381A171D1E44`, `1E5C5FADEC7B34DD`) are **explicitly rejected** by `FORBIDDEN_MAINNET_MOSAICS` in `canonicalBridgePins.ts` & `nativeL1Exchange.ts`.
- **Sirius Testnet 2 (Network `168`, prefix `V`) <-> BSC Testnet (Chain ID `97`):**
  - Native XPX: `13BFC518E40549D7`
  - Wrapped USDT: `4430AEFEF7E15D0C`
  - Wrapped BNB: `3CC1D3CE7447B6F9`

### C. Key Privacy & Zero-Blind-Signing
- Unlocked trading keys live strictly inside an in-memory closure (`tradingSession.ts`) with a 20-minute sliding auto-lock — never persisted to `localStorage`/`sessionStorage` and never sent to any backend.
- Every DEX order/swap/cancel and every Bridge withdrawal burn is validated against client-side canonical pins (`canonicalBridgePins.ts` + `nativeL1Exchange.ts`) before local Ed25519 signing.
- Mainnet UI taker fee is `0%` (`L1_EXCHANGE_UI_FEE_BPS=0`, `VITE_MAINNET_FEE_COLLECTOR_ADDRESS` unset → fail-closed against any unexpected `TRANSFER_UI_FEE`).

---

## 3. Standard Commands

```bash
# Install exact locked dependencies
npm ci

# TypeScript check (must be 0 errors)
npm run type-check

# Unit tests + security/quote-binding tests
npm run test:unit
node scripts/test_l1_quote_binding.mjs

# Local development server on port 3030
npm run dev

# Build production bundle (set VITE_* Mainnet pins from .env.example first!)
npm run build

# Serve built dist/ locally for Private Solo Mainnet (SSH tunnel to 127.0.0.1:8088)
npx vite preview --port 3030
```

---

## 4. Companion Repository

- **Backend API, Native L1 Indexer, Bridge Relayer, Isolated Signers, Watchtower & Solidity Contracts (`rc-16.4`):** `/Users/igorgoc/Projects/sirius-clob-backend` (`https://github.com/igorgoc/sirius-clob-backend`)
