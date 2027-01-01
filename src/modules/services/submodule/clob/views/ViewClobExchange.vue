<template>
  <div class="clob-wrapper">
    <!-- Top Bar / Cockpit Header -->
    <header class="clob-header">
      <div class="header-left">
        <!-- Back to Wallet Button -->
        <button 
          type="button" 
          @click="handleBackToWallet" 
          class="back-wallet-btn" 
          :title="isWalletLoggedIn ? 'Back to Wallet Dashboard' : 'Back to Wallet Selection'"
        >
          <svg class="back-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="19" y1="12" x2="5" y2="12"></line>
            <polyline points="12 19 5 12 12 5"></polyline>
          </svg>
          <span>Wallet</span>
        </button>

        <!-- Searchable Trading Pair Selector Dropdown -->
        <div ref="marketSelectorRef" class="pair-selector pair-dropdown-wrap">
          <button
            type="button"
            class="pair-dropdown-trigger"
            :class="{ open: marketDropdownOpen }"
            @click="toggleMarketDropdown"
            aria-haspopup="listbox"
            :aria-expanded="marketDropdownOpen"
          >
            <span class="pair-trigger-label">{{ selectedPair.replace('/', ' / ') }}</span>
            <svg class="pair-chevron" :class="{ rotated: marketDropdownOpen }" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
            </svg>
          </button>

          <div v-if="marketDropdownOpen" class="pair-dropdown-menu" role="listbox">
            <div class="pair-search-box">
              <input
                v-model="marketSearchQuery"
                type="text"
                class="pair-search-input"
                placeholder="Search markets..."
                autocomplete="off"
                spellcheck="false"
              />
            </div>

            <div class="pair-quote-tabs">
              <button
                v-for="qf in MARKET_QUOTE_FILTERS"
                :key="qf"
                type="button"
                class="pair-quote-tab"
                :class="{ active: marketQuoteFilter === qf }"
                @click="marketQuoteFilter = qf"
              >
                {{ qf }}
              </button>
            </div>

            <div class="pair-list">
              <div
                v-for="m in filteredMarkets"
                :key="m.id"
                class="pair-list-row"
                :class="{ active: selectedPair === m.id }"
                role="option"
                :aria-selected="selectedPair === m.id"
                @click="selectMarketFromDropdown(m.id)"
              >
                <button
                  type="button"
                  class="pair-fav-btn"
                  :class="{ starred: favoriteMarkets.includes(m.id) }"
                  :title="favoriteMarkets.includes(m.id) ? 'Remove from favorites' : 'Add to favorites'"
                  @click.stop="toggleFavoriteMarket(m.id)"
                >
                  {{ favoriteMarkets.includes(m.id) ? '★' : '☆' }}
                </button>
                <span class="pair-row-name">
                  <strong>{{ m.base }}</strong><span class="pair-row-quote"> / {{ m.quote }}</span>
                </span>
                <span class="pair-row-tag">{{ m.tag }}</span>
              </div>
              <div v-if="filteredMarkets.length === 0" class="pair-list-empty">
                No matching markets
              </div>
            </div>
          </div>
        </div>

        <!-- Always-visible Network Identity Badge (Testnet 2 vs Mainnet) -->
        <span
          class="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded border flex-shrink-0"
          :class="getActiveNetworkId() === 184
            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
            : 'bg-amber-500/15 text-amber-300 border-amber-500/40'"
          :title="getActiveNetworkId() === 184 ? 'Connected to Sirius Mainnet (Network ID 184)' : 'Connected to Sirius Testnet 2 (Network ID 168) — test tokens only'"
        >
          {{ getActiveNetworkId() === 184 ? 'MAINNET' : 'TESTNET 2' }}
        </span>

        <div class="stat-item main-price mobile-hide">
          <div class="flex items-center gap-1.5">
            <span class="stat-val font-mono stat-price-white">{{ formatCleanPrice(currentPrice) }}</span>
            <span
              v-if="!hasConfirmedTrades"
              class="font-mono text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border border-slate-600/80 bg-slate-800/80 text-slate-300"
              title="Indicative reference price — no confirmed Sirius L1 trades in the current lookback window yet"
            >
              Ref
            </span>
          </div>
          <span class="stat-change font-mono" :class="change24h >= 0 ? 'up' : 'down'">
            {{ change24h > 0 ? `+${change24h.toFixed(2)}%` : `${change24h.toFixed(2)}%` }}
          </span>
        </div>

        <!-- Reference Index Price -->
        <div
          v-if="bftOracle && bftOracle.markPrice > 0"
          class="stat-item mobile-hide"
          title="Reference market index price"
        >
          <span class="stat-lbl">Index Price</span>
          <span class="stat-val font-mono text-slate-200">{{ formatCleanPrice(bftOracle.markPrice) }}</span>
        </div>

        <div class="stat-sep mobile-hide"></div>

        <div class="stat-item mobile-hide">
          <span class="stat-lbl">24h High</span>
          <span class="stat-val font-mono">{{ formatCleanPrice(high24h) }}</span>
        </div>
        <div class="stat-item mobile-hide">
          <span class="stat-lbl">24h Low</span>
          <span class="stat-val font-mono">{{ formatCleanPrice(low24h) }}</span>
        </div>
        <div class="stat-item mobile-hide">
          <span class="stat-lbl">24h Volume</span>
          <span class="stat-val font-mono">{{ formatBaseQty(volume24h) }} {{ baseSymbol }}</span>
        </div>
      </div>

      <!-- Center Brand Badge (Desktop) -->
      <div class="header-brand-badge mobile-hide">
        <img
          src="@/assets/img/sirius-dex-horizontal.svg"
          class="header-brand-pill"
          width="168"
          height="36"
          alt="Sirius DEX — Native Sirius L1"
        />
      </div>

      <div class="header-right">
        <!-- Active Wallet Balances (Desktop) -->
        <div class="wallet-balance-area font-mono mobile-hide" v-if="activeAccount">
          <template v-if="isOnChainFetched">
            <span class="bal-val text-slate-200" title="Available XPX balance">{{ totalAvailableXpx.toLocaleString(undefined, { maximumFractionDigits: 0 }) }} XPX</span>
            <span class="bal-sep">•</span>
            <span v-if="isBnbPair || isTwoHopPair" class="bal-val text-slate-200" title="Available BNB balance">{{ totalAvailableBnb.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) }} BNB</span>
            <span v-if="isTwoHopPair" class="bal-sep">•</span>
            <span v-if="!isBnbPair" class="bal-val text-slate-200" title="Available USDT balance">${{ totalAvailableUsdt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }} USDT</span>
          </template>
          <span v-else class="bal-val text-slate-400">Syncing balance...</span>
        </div>

        <!-- BSC Bridge (Deposit / Withdraw USDT & BNB) -->
        <button
          v-if="isClobEndpointReady"
          type="button"
          class="mobile-faucet-btn"
          @click="showBridgeModal = true"
          title="Deposit or withdraw USDT & BNB between BSC and Sirius"
        >
          <span class="faucet-txt">Bridge</span>
        </button>

        <!-- Connection Status Dot -->
        <div class="conn-dot-container flex-shrink-0" :title="isConnected ? 'Connected' : 'Reconnecting...'">
          <span class="conn-dot" :class="isConnected ? 'online' : 'offline'"></span>
        </div>
      </div>
    </header>

    <!-- Mainnet Endpoint Notice -->
    <div
      v-if="!isClobEndpointReady"
      class="mx-1 mt-1 mb-1 px-4 py-2.5 rounded-lg border border-amber-400/40 bg-amber-500/10 text-amber-200 text-xs flex items-center justify-between gap-3"
    >
      <div>
        <strong class="text-amber-300">Mainnet trading is not enabled yet.</strong>
        Your mainnet wallet is protected and will never connect to testnet.
      </div>
    </div>

    <!-- Main Trading Grid (Desktop 3-Column Workstation) -->
    <main class="clob-grid" v-if="!isMobile">
      <!-- Center-Left Column: Chart + Compact Bottom Panel -->
      <section class="chart-and-orders-col">
        <!-- Candlestick Chart Panel (TradingView Lightweight Charts) -->
        <div class="panel chart-panel">
          <div class="panel-header">
            <div class="chart-header-left">
              <span class="font-bold text-slate-200">{{ selectedPair }}</span>
              <div class="ohlc-bar font-mono" v-if="hoverCandle || latestCandle">
                <span class="lbl">O</span><span class="ohlc-val" :class="(hoverCandle || latestCandle)!.c >= (hoverCandle || latestCandle)!.o ? 'up' : 'down'">{{ formatCleanPrice((hoverCandle || latestCandle)!.o) }}</span>
                <span class="lbl">H</span><span class="ohlc-val">{{ formatCleanPrice((hoverCandle || latestCandle)!.h) }}</span>
                <span class="lbl">L</span><span class="ohlc-val">{{ formatCleanPrice((hoverCandle || latestCandle)!.l) }}</span>
                <span class="lbl">C</span><span class="ohlc-val" :class="(hoverCandle || latestCandle)!.c >= (hoverCandle || latestCandle)!.o ? 'up' : 'down'">{{ formatCleanPrice((hoverCandle || latestCandle)!.c) }}</span>
                <span class="lbl ml-2">{{ activeInterval }} Vol</span><span class="ohlc-val text-slate-300">{{ ((hoverCandle || latestCandle)!.v || 0).toLocaleString() }}</span>
              </div>
            </div>
            <div class="chart-actions">
              <button 
                v-for="tf in (['1m', '5m', '15m', '1h'] as const)" 
                :key="tf"
                class="chart-btn"
                :class="{ active: activeInterval === tf }"
                @click="changeInterval(tf)"
              >
                {{ tf }}
              </button>
            </div>
          </div>
          <div class="tv-chart-container" ref="chartContainerRef"></div>
        </div>

        <!-- Compact Bottom Panel: Open Orders & My Trades -->
        <div class="panel orders-tabs-panel compact-panel">
          <div class="panel-header tab-header">
            <div class="tabs">
              <button 
                class="tab-btn" 
                :class="{ active: activeTab === 'orders' }" 
                @click="activeTab = 'orders'"
              >
                Open Orders ({{ displayedOpenOrders.length }})
                <span
                  role="button"
                  tabindex="0"
                  class="open-orders-info-btn"
                  :class="{ active: showOpenOrdersInfo }"
                  :title="L1_SINGLE_OFFER_TOOLTIP"
                  :aria-expanded="showOpenOrdersInfo"
                  aria-label="How Sirius L1 limit orders work"
                  @click.stop="toggleOpenOrdersInfo"
                  @keydown.enter.stop.prevent="toggleOpenOrdersInfo"
                  @keydown.space.stop.prevent="toggleOpenOrdersInfo"
                >i</span>
              </button>
              <button 
                class="tab-btn" 
                :class="{ active: activeTab === 'myTrades' }" 
                @click="activeTab = 'myTrades'"
              >
                My Trades ({{ displayedMyTrades.length }})
              </button>
            </div>
            <button 
              v-if="activeTab === 'orders' && myOpenOrders.length > 0" 
              class="cancel-all-btn" 
              :disabled="cancellingAllOrders"
              @click="cancelAllOrders" 
              title="Cancel all open orders"
            >
              {{ cancellingAllOrders ? 'Cancelling...' : 'Cancel All' }}
            </button>
          </div>

          <div class="tab-content">
            <!-- Clickable Sirius L1 Order Rule Info Box -->
            <div v-if="showOpenOrdersInfo" class="open-orders-info-banner">
              <div class="flex items-start justify-between gap-3">
                <p class="text-[11px] text-slate-200 leading-relaxed m-0">
                  <strong class="text-emerald-300">Sirius L1 Order Rule:</strong>
                  Each wallet can hold <strong>1 active Buy</strong> and <strong>1 active Sell</strong> limit order per pair on-chain (<strong>0% maker fee</strong> on fills). Placing a new limit order on the same side automatically replaces your current open order.
                  <span class="text-slate-400">Want multiple price levels? Use a second account in your wallet.</span>
                </p>
                <button
                  type="button"
                  class="text-slate-400 hover:text-white text-sm leading-none px-1 shrink-0"
                  aria-label="Close order rule info"
                  @click="showOpenOrdersInfo = false"
                >×</button>
              </div>
            </div>
            <!-- Open Orders Table -->
            <div v-if="activeTab === 'orders'" class="table-container">
              <table class="clob-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Type</th>
                    <th>Side</th>
                    <th>Price ({{ quoteSymbol }})</th>
                    <th>Amount ({{ baseSymbol }})</th>
                    <th>Filled</th>
                    <th>Status</th>
                    <th class="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  <!-- Pending + Confirmed Open Orders -->
                  <tr
                    v-for="order in displayedOpenOrders"
                    :key="order.id"
                    :class="{ 'l1-pending-row': Boolean(order.pendingTx && order.pendingTx.stage !== 'confirmed' && order.pendingTx.stage !== 'failed') }"
                  >
                    <td class="font-mono text-slate-400">
                      <a
                        v-if="order.txHash"
                        :href="`${explorerBaseUrl}/${order.txHash}`"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-sky-400 hover:text-sky-300 underline"
                        title="View transaction in explorer"
                      >
                        {{ shortTxHash(order.txHash) }} ↗
                      </a>
                      <span v-else>{{ order.id }}</span>
                    </td>
                    <td>{{ order.type || 'Limit' }}</td>
                    <td :class="order.side === 'Buy' ? 'text-emerald-400' : 'text-rose-400'" class="font-bold">
                      {{ order.side }}
                    </td>
                    <td class="font-mono">{{ formatCleanPrice(order.price) }}</td>
                    <td class="font-mono">{{ formatBaseQty(order.amount) }}</td>
                    <td class="font-mono">{{ order.filled || '0%' }}</td>
                    <td>
                      <!-- Pending Limit Order -->
                      <span
                        v-if="order.pendingTx"
                        class="l1-status-pill"
                        :class="order.pendingTx.stage === 'confirmed' ? 'pill-confirmed' : (order.pendingTx.stage === 'failed' ? 'pill-failed' : 'pill-unconfirmed')"
                        :title="formatTxTooltip(order.pendingTx)"
                      >
                        <span v-if="order.pendingTx.stage !== 'confirmed' && order.pendingTx.stage !== 'failed'" class="l1-pulse-dot"></span>
                        <span>{{ formatTxCountdown(order.pendingTx) }}</span>
                      </span>
                      <!-- Active Cancel in Flight -->
                      <span
                        v-else-if="order.cancelTx"
                        class="l1-status-pill pill-unconfirmed"
                        :title="formatTxTooltip(order.cancelTx)"
                      >
                        <span class="l1-pulse-dot"></span>
                        <span>{{ formatTxCountdown(order.cancelTx) }}</span>
                      </span>
                      <!-- Open Order -->
                      <span
                        v-else
                        class="l1-status-pill pill-confirmed"
                        :title="order.blocksRemaining ? `Expires in ${formatOfferExpiry(order.blocksRemaining)} (${order.blocksRemaining.toLocaleString()} blocks)` : (order.status || 'Open order')"
                      >
                        <span>Open</span>
                        <span
                          v-if="order.blocksRemaining && order.blocksRemaining > 0"
                          class="ml-1 opacity-80 font-mono text-[10px]"
                          :class="order.blocksRemaining < 5760 ? 'text-amber-300' : ''"
                        >
                          · {{ formatOfferExpiry(order.blocksRemaining) }}
                        </span>
                      </span>
                    </td>
                    <td class="text-right">
                      <template v-if="order.pendingTx">
                        <button
                          v-if="order.pendingTx.stage === 'failed'"
                          type="button"
                          class="cancel-btn"
                          @click="dismissPendingL1Tx(order.pendingTx.txHash)"
                        >
                          Dismiss
                        </button>
                        <span v-else class="text-[11px] text-amber-300/80 font-mono">Confirming…</span>
                      </template>
                      <template v-else-if="order.cancelTx">
                        <span class="text-[11px] text-amber-300/80 font-mono">Cancelling…</span>
                      </template>
                      <template v-else>
                        <button
                          v-if="order.blocksRemaining && order.blocksRemaining > 0"
                          type="button"
                          class="cancel-btn mr-1.5"
                          style="border-color: rgba(56, 189, 248, 0.4); color: #7dd3fc;"
                          @click="renewL1Order(order)"
                          title="Renew offer for a fresh 10 days at the same price & amount"
                        >
                          Renew
                        </button>
                        <button
                          type="button"
                          class="cancel-btn mr-1.5"
                          style="border-color: rgba(148, 163, 184, 0.35); color: #cbd5e1;"
                          @click="prefillEditL1Order(order)"
                          title="Edit order price or amount"
                        >
                          Edit
                        </button>
                        <button class="cancel-btn" @click="cancelOrder(order.id, order.pair)">Cancel</button>
                      </template>
                    </td>
                  </tr>
                  <tr v-if="displayedOpenOrders.length === 0">
                    <td colspan="8" class="empty-state">No open orders</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- My Trades Table -->
            <div v-if="activeTab === 'myTrades'" class="table-container">
              <table class="clob-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Side</th>
                    <th>Price ({{ quoteSymbol }})</th>
                    <th>Amount ({{ baseSymbol }})</th>
                    <th class="text-right">Total ({{ quoteSymbol }})</th>
                    <th class="text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(trade, idx) in displayedMyTrades.slice(0, 15)"
                    :key="trade.txHash || `${trade.time}-${trade.side}-${trade.price}-${trade.amount}-${idx}`"
                    :class="{ 'l1-pending-row': Boolean(trade.pendingTx && trade.pendingTx.stage !== 'confirmed' && trade.pendingTx.stage !== 'failed') }"
                  >
                    <td class="text-slate-400 font-mono">{{ trade.time }}</td>
                    <td :class="trade.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'" class="font-bold uppercase">
                      {{ trade.side }}
                    </td>
                    <td class="font-mono">{{ formatCleanPrice(trade.price) }}</td>
                    <td class="font-mono">{{ formatBaseQty(trade.amount) }}</td>
                    <td class="font-mono text-right">{{ formatCleanTotal(trade.price * trade.amount) }}</td>
                    <td class="text-right">
                      <span
                        v-if="trade.pendingTx"
                        class="l1-status-pill"
                        :class="trade.pendingTx.stage === 'confirmed' ? 'pill-confirmed' : (trade.pendingTx.stage === 'failed' ? 'pill-failed' : 'pill-unconfirmed')"
                        :title="formatTxTooltip(trade.pendingTx)"
                      >
                        <span v-if="trade.pendingTx.stage !== 'confirmed' && trade.pendingTx.stage !== 'failed'" class="l1-pulse-dot"></span>
                        <span>{{ formatTxCountdown(trade.pendingTx) }}</span>
                      </span>
                      <a
                        v-else-if="trade.txHash"
                        :href="`${explorerBaseUrl}/${trade.txHash}`"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="l1-status-pill pill-confirmed hover:underline"
                        :title="`View transaction${trade.blockHeight ? ` (Block #${trade.blockHeight.toLocaleString()})` : ''} in explorer`"
                      >
                        <span>Confirmed ↗</span>
                      </a>
                      <span v-else class="l1-status-pill pill-confirmed">
                        <span>Confirmed</span>
                      </span>
                      <button
                        v-if="trade.pendingTx && trade.pendingTx.stage === 'failed'"
                        type="button"
                        class="ml-1.5 text-[11px] text-slate-400 hover:text-slate-200"
                        @click="dismissPendingL1Tx(trade.pendingTx.txHash)"
                        title="Dismiss"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                  <tr v-if="displayedMyTrades.length === 0">
                    <td colspan="6" class="empty-state">No trades yet</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <!-- Center-Right Column: Order Book & Market Trades Tabs -->
      <section class="orderbook-col">
        <div class="panel ob-panel">
          <div class="panel-header ob-header-tabs">
            <div class="tabs">
              <button 
                type="button"
                class="tab-btn" 
                :class="{ active: obTab === 'book' }" 
                @click="obTab = 'book'"
              >
                Order Book
              </button>
              <button 
                type="button"
                class="tab-btn" 
                :class="{ active: obTab === 'trades' }" 
                @click="obTab = 'trades'"
              >
                Market Trades
              </button>
            </div>
            <select
              v-model.number="tickGroupMultiplier"
              class="ob-tick-select"
              :style="{ visibility: obTab === 'book' ? 'visible' : 'hidden', pointerEvents: obTab === 'book' ? 'auto' : 'none' }"
              :tabindex="obTab === 'book' ? 0 : -1"
              title="Group Order Book price ticks"
              aria-label="Order book tick grouping"
            >
              <option v-for="opt in tickGroupOptions" :key="opt.mult" :value="opt.mult">
                {{ opt.label }}
              </option>
            </select>
          </div>

          <!-- Order Book View -->
          <div v-if="obTab === 'book'" class="ob-view-container">
            <div class="ob-table-header">
              <span>Price ({{ quoteSymbol }})</span>
              <span class="text-right">Size (XPX)</span>
              <span class="text-right">Total ({{ quoteSymbol }})</span>
            </div>

            <!-- Asks (Red / Sell Orders) - Rows nearest the spread -->
            <div class="ob-list asks-list">
              <div 
                v-for="ask in displayedAsks" 
                :key="ask.orderId" 
                class="ob-row ask"
                :class="{ 'row-flash': flashingAskPrices.has(ask.price.toFixed(priceDecimals)) }"
                role="button"
                tabindex="0"
                @click="setOrderPrice(ask.price)"
                @keydown.enter.prevent="setOrderPrice(ask.price)"
                @keydown.space.prevent="setOrderPrice(ask.price)"
              >
                <div class="ob-depth-bar" :style="{ width: calcDepth(ask.amount, maxAskDepth) + '%' }"></div>
                <span class="ob-cell font-mono">{{ formatCleanPrice(ask.price) }}</span>
                <span class="ob-cell font-mono text-right">{{ formatBaseQty(ask.amount) }}</span>
                <span class="ob-cell font-mono text-right">{{ formatCleanTotal(ask.total) }}</span>
              </div>
              <div v-if="displayedAsks.length === 0" class="empty-state py-4 text-xs">No asks available</div>
            </div>

            <!-- Mid Spread Divider -->
            <div class="ob-mid-spread">
              <div class="flex items-center gap-2">
                <span class="mid-price font-mono" :class="lastTradeSide === 'buy' ? 'text-emerald-400' : 'text-rose-400'">
                  {{ formatCleanPrice(orderBookMidPrice) }}
                </span>
                <span class="text-xs font-bold" :class="lastTradeSide === 'buy' ? 'text-emerald-400' : 'text-rose-400'">
                  {{ lastTradeSide === 'buy' ? '↑' : '↓' }}
                </span>
              </div>
              <span
                v-if="isBookCrossed"
                class="text-xs font-mono font-semibold text-amber-300"
                title="Best Bid is at or above Best Ask (overlapping Sirius L1 resting offers awaiting sweep)"
              >
                Crossed
              </span>
              <span v-else-if="hasTwoSidedBook" class="text-xs font-mono text-slate-400">Spread: {{ spreadPct }}%</span>
              <span v-else class="text-xs font-mono text-slate-400">Spread: —</span>
            </div>

            <!-- Bids (Green / Buy Orders) - Rows nearest the spread -->
            <div class="ob-list bids-list">
              <div 
                v-for="bid in displayedBids" 
                :key="bid.orderId" 
                class="ob-row bid"
                :class="{ 'row-flash': flashingBidPrices.has(bid.price.toFixed(priceDecimals)) }"
                role="button"
                tabindex="0"
                @click="setOrderPrice(bid.price)"
                @keydown.enter.prevent="setOrderPrice(bid.price)"
                @keydown.space.prevent="setOrderPrice(bid.price)"
              >
                <div class="ob-depth-bar" :style="{ width: calcDepth(bid.amount, maxBidDepth) + '%' }"></div>
                <span class="ob-cell font-mono">{{ formatCleanPrice(bid.price) }}</span>
                <span class="ob-cell font-mono text-right">{{ formatBaseQty(bid.amount) }}</span>
                <span class="ob-cell font-mono text-right">{{ formatCleanTotal(bid.total) }}</span>
              </div>
              <div v-if="displayedBids.length === 0" class="empty-state py-4 text-xs">No bids available</div>
            </div>

            <!-- Dribbble-Style Bid / Ask Ratio Pills -->
            <div class="ob-ratio-footer">
              <template v-if="hasAnyBookLiquidity">
                <div class="ratio-pill ratio-bid" :style="{ flex: `${bidRatioPercent} 1 0%` }">
                  <span>{{ bidRatioPercent.toFixed(1) }}%</span>
                </div>
                <div class="ratio-pill ratio-ask" :style="{ flex: `${askRatioPercent} 1 0%` }">
                  <span>{{ askRatioPercent.toFixed(1) }}%</span>
                </div>
              </template>
              <div v-else class="ratio-pill ratio-empty">
                <span>No liquidity</span>
              </div>
            </div>
          </div>

          <!-- Market Trades Beside Order Book View -->
          <div v-else class="market-trades-container">
            <div class="ob-table-header">
              <span>Price ({{ quoteSymbol }})</span>
              <span class="text-right">Size ({{ baseSymbol }})</span>
              <span class="text-right">Time</span>
            </div>
            <div class="market-trades-list">
              <div 
                v-for="(trade, idx) in trades.slice(0, 100)" 
                :key="idx" 
                class="trade-row"
              >
                <span class="font-mono font-medium" :class="trade.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'">
                  {{ formatCleanPrice(trade.price) }}
                </span>
                <span class="font-mono text-right text-slate-200">{{ formatBaseQty(trade.amount) }}</span>
                <span class="font-mono text-right text-slate-400 text-xs">{{ trade.time }}</span>
              </div>
              <div v-if="trades.length === 0" class="empty-state py-8">No recent market trades</div>
            </div>
          </div>
        </div>
      </section>

      <!-- Far-Right Column: Spot Order Entry Form (Ticket) -->
      <section class="order-entry-col">
        <div class="panel entry-panel">
          <div class="panel-header border-none pb-1 flex justify-between items-center">
            <span class="font-bold">Spot</span>
            <button 
              v-if="getActiveNetworkId() === 184 && isTradingSessionUnlocked" 
              type="button" 
              @click="lockTradingSession" 
              class="lock-session-pill"
              title="Lock trading session"
            >
              Lock
            </button>
          </div>

          <!-- Buy / Sell Toggle -->
          <div class="side-toggle">
            <button 
              class="side-btn" 
              :class="{ 'active-buy': orderSide === 'buy' }" 
              @click="orderSide = 'buy'"
            >
              Buy
            </button>
            <button 
              class="side-btn" 
              :class="{ 'active-sell': orderSide === 'sell' }" 
              @click="orderSide = 'sell'"
            >
              Sell
            </button>
          </div>

          <!-- Order Type Select -->
          <div class="type-toggle">
            <button 
              v-for="t in (['Limit', 'Market'] as const)" 
              :key="t"
              class="type-btn"
              :class="{ active: orderType === t }"
              @click="selectOrderType(t)"
            >
              {{ t }}
            </button>
          </div>

          <!-- Price Input (Visible for Limit, Instant Best Fill for Market) -->
          <div class="form-group" v-if="orderType === 'Limit'">
            <div class="flex justify-between items-center mb-1 form-label-row">
              <label class="text-xs text-slate-300">
                {{ isTwoHopPair ? (orderSide === 'buy' ? 'Max Price (Instant)' : 'Min Price (Instant)') : 'Price' }}
              </label>
              <button type="button" class="mid-btn-pill" @click="useMidPrice">
                {{ isTwoHopPair ? (orderSide === 'buy' ? 'Best Ask' : 'Best Bid') : 'Mid' }}
              </button>
            </div>
            <div class="input-box">
              <input 
                type="number" 
                v-model.number="orderPrice" 
                :step="priceStep" 
                :min="priceMin" 
                class="form-input font-mono"
                @input="userEditedLimitPrice = true"
              />
              <span class="unit">{{ quoteSymbol }}</span>
            </div>
          </div>
          <div class="form-group" v-else>
            <div class="flex justify-between items-center mb-1 form-label-row">
              <label class="text-xs text-slate-300">Price</label>
              <span class="mid-btn-pill opacity-75 cursor-default select-none">Market</span>
            </div>
            <div class="input-box">
              <input 
                type="text" 
                readonly 
                :value="formatCleanPrice(orderSide === 'buy' ? bestAskPrice : bestBidPrice) || 'Market Price'" 
                class="form-input font-mono cursor-default select-none text-slate-300"
              />
              <span class="unit">{{ quoteSymbol }}</span>
            </div>
          </div>

          <!-- Amount Input with Spending Asset Avail & Placeholder -->
          <div class="form-group">
            <div class="flex justify-between items-center mb-1 text-xs font-mono form-label-row">
              <label class="text-slate-300">Amount</label>
              <span class="text-emerald-400 font-semibold" title="Available Main Wallet Balance">
                Available: {{ (!activeAccount || isOnChainFetched) ? (orderSide === 'buy' ? (isBnbPair ? totalAvailableBnb.toFixed(4) + ' BNB' : '$' + totalAvailableUsdt.toFixed(2) + ' USDT') : (isTwoHopPair ? totalAvailableBnb.toFixed(4) + ' BNB' : totalAvailableXpx.toLocaleString() + ' XPX')) : '...' }}
              </span>
            </div>
            <div class="input-box">
              <input 
                type="number" 
                v-model="orderAmount" 
                :step="isTwoHopPair ? 'any' : '1'" 
                :min="isTwoHopPair ? 0.0001 : 1" 
                placeholder="0" 
                class="form-input font-mono"
                @blur="normalizeOrderAmountInput"
              />
              <span class="unit">{{ baseSymbol }}</span>
            </div>

            <!-- Percentage Quick Selectors -->
            <div class="pct-grid">
              <button v-for="pct in [25, 50, 75, 100]" :key="pct" class="pct-btn" @click="setAmountPct(pct)">
                {{ pct }}%
              </button>
            </div>
          </div>

          <!-- Gas-Free First Trade Notice -->
          <div v-if="isGaslessEligible" class="mb-2 px-2.5 py-1.5 rounded bg-slate-800/70 border border-slate-700 text-[11px] text-slate-200">
            No XPX needed for gas — a 1 XPX network fee will be covered from this trade.
          </div>

          <!-- Inline Price Warning -->
          <div
            v-if="fatFingerCheck.isFatFinger"
            class="mb-2 px-2.5 py-1.5 rounded text-[11px] font-medium"
            :class="fatFingerCheck.severity === 'block' ? 'bg-rose-950/60 border border-rose-500/40 text-rose-200' : 'bg-amber-950/50 border border-amber-500/35 text-amber-200'"
          >
            <strong>Price Warning:</strong> Your price is <strong>{{ fatFingerCheck.worsePct }}%</strong> {{ orderSide === 'buy' ? 'above' : 'below' }} {{ fatFingerCheck.referenceLabel.toLowerCase() }} ({{ formatCleanPrice(fatFingerCheck.fairPrice) }}).
          </div>

          <!-- Order Summary -->
          <div class="summary-box mb-3">
            <div class="summary-row">
              <span class="text-slate-400">Order Value</span>
              <span class="font-mono text-slate-200">{{ formatCleanTotal(effectiveOrderPrice * (Number(orderAmount) || 0)) }} {{ quoteSymbol }}</span>
            </div>
            <div class="summary-row">
              <span class="text-slate-400">Est. Fee</span>
              <span class="font-mono text-slate-200">{{ estimatedFeeDisplay }}</span>
            </div>
          </div>

          <!-- Submit Order Button / Unlock To Trade -->
          <button 
            v-if="!activeAccount"
            type="button"
            class="submit-trade-btn btn-unlock"
            @click="router.push({ name: 'Home' })"
          >
            Connect Wallet
          </button>
          <button 
            v-else-if="getActiveNetworkId() === 184 && !isTradingSessionUnlocked"
            type="button"
            class="submit-trade-btn btn-unlock"
            @click="pendingAction = 'order'; showPasswordModal = true; passwordError = ''"
          >
            Unlock to Trade
          </button>
          <button 
            v-else
            class="submit-trade-btn" 
            :class="[
              orderSide === 'buy' ? 'btn-buy' : 'btn-sell',
              { 'btn-disabled': isInsufficientTotalBalance || !orderAmount || Number(orderAmount) <= 0 }
            ]"
            :disabled="isSubmitting"
            @click="handleTradeButtonClick"
          >
            <span v-if="isSubmitting" class="flex items-center justify-center gap-2">
              <span class="inline-block w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
              <span>{{ existingSameSideLimitOrder ? 'Updating Order...' : 'Placing Order...' }}</span>
            </span>
            <span v-else-if="!orderAmount || Number(orderAmount) <= 0">
              Enter Amount
            </span>
            <span v-else-if="isInsufficientTotalBalance">
              {{ orderSide === 'buy' ? `Insufficient ${quoteSymbol}` : `Insufficient ${baseSymbol}` }}
            </span>
            <span v-else-if="existingSameSideLimitOrder">
              {{ orderSide === 'buy' ? 'Replace Buy Order' : 'Replace Sell Order' }}
            </span>
            <span v-else>{{ orderSide === 'buy' ? `Buy ${baseSymbol}` : `Sell ${baseSymbol}` }}</span>
          </button>
        </div>
      </section>
    </main>

    <!-- Mobile Trading Layout (iPhone / Android) -->
    <main class="clob-mobile-main" v-else>
      <!-- 1. LIVE CANDLESTICK CHART (ALWAYS VISIBLE & MOUNTED) -->
      <div class="mobile-chart-section" :class="{ 'chart-expanded': isChartExpanded }">
        <div class="panel chart-panel mobile-chart-panel">
          <div class="panel-header">
            <div class="chart-header-left">
              <div class="flex items-center gap-2">
                <span class="font-bold text-slate-100 text-xs">{{ selectedPair }}</span>
                <span class="font-mono text-xs font-bold" :class="lastTradeSide === 'buy' ? 'text-emerald-400' : 'text-rose-400'">
                  {{ formatCleanPrice(currentPrice) }}
                </span>
              </div>
              <!-- Mini OHLC Values on Hover/Live -->
              <div class="ohlc-bar font-mono text-[9px]" v-if="hoverCandle || latestCandle">
                <span class="lbl">O</span><span class="ohlc-val">{{ formatCleanPrice((hoverCandle || latestCandle)!.o) }}</span>
                <span class="lbl">H</span><span class="ohlc-val">{{ formatCleanPrice((hoverCandle || latestCandle)!.h) }}</span>
                <span class="lbl">L</span><span class="ohlc-val">{{ formatCleanPrice((hoverCandle || latestCandle)!.l) }}</span>
                <span class="lbl">C</span><span class="ohlc-val" :class="(hoverCandle || latestCandle)!.c >= (hoverCandle || latestCandle)!.o ? 'up' : 'down'">{{ formatCleanPrice((hoverCandle || latestCandle)!.c) }}</span>
              </div>
            </div>
            <div class="chart-actions flex items-center gap-1">
              <button 
                v-for="tf in (['1m', '5m', '15m', '1h'] as const)" 
                :key="tf"
                type="button"
                class="chart-btn text-[11px] px-2 py-0.5"
                :class="{ active: activeInterval === tf }"
                @click="changeInterval(tf)"
              >
                {{ tf }}
              </button>
              <button 
                type="button" 
                class="chart-btn text-[11px] px-2 py-0.5 ml-1" 
                :class="{ active: isChartExpanded }"
                @click="toggleExpandChart" 
                :title="isChartExpanded ? 'Collapse Chart' : 'Expand Chart'"
              >
                {{ isChartExpanded ? '⤡' : '⤢' }}
              </button>
            </div>
          </div>
          <div class="mobile-market-stats font-mono" v-show="!isChartExpanded">
            <span><span class="text-slate-500">24h H</span> {{ formatCleanPrice(high24h) }}</span>
            <span class="text-slate-700">•</span>
            <span><span class="text-slate-500">L</span> {{ formatCleanPrice(low24h) }}</span>
            <span class="text-slate-700">•</span>
            <span><span class="text-slate-500">Vol</span> {{ formatBaseQty(volume24h) }} {{ baseSymbol }}</span>
          </div>
          <div class="tv-chart-container mobile-tv-chart" ref="chartContainerMobileRef"></div>
        </div>
      </div>

      <!-- 2. MOBILE TABS: [ Trade ] | [ Order Book ] | [ Orders ] -->
      <nav class="mobile-segmented-bar" v-show="!isChartExpanded">
        <button 
          type="button" 
          class="mobile-segment-btn" 
          :class="{ active: mobileTradeTab === 'trade' }" 
          @click="mobileTradeTab = 'trade'"
        >
          <span>Trade</span>
        </button>
        <button 
          type="button" 
          class="mobile-segment-btn" 
          :class="{ active: mobileTradeTab === 'book' }" 
          @click="mobileTradeTab = 'book'"
        >
          <span>Order Book</span>
        </button>
        <button 
          type="button" 
          class="mobile-segment-btn" 
          :class="{ active: mobileTradeTab === 'orders' }" 
          @click="mobileTradeTab = 'orders'"
        >
          <span>Orders</span>
          <span v-if="myOpenOrders.length > 0" class="mobile-order-badge">{{ myOpenOrders.length }}</span>
        </button>
      </nav>

      <!-- 3. TAB A: TRADE TICKET (Full-width, clean, spacious) -->
      <div v-show="mobileTradeTab === 'trade' && !isChartExpanded" class="mobile-trade-view">
        <!-- Available Wallet Balances Card -->
        <div class="mobile-bal-card">
          <div class="flex justify-between items-center gap-2 text-xs">
            <div v-if="activeAccount" class="flex items-center gap-1.5 min-w-0 truncate">
              <span class="text-slate-400">Balance:</span>
              <template v-if="isOnChainFetched">
                <span class="text-slate-200 font-mono font-semibold">{{ totalAvailableXpx.toLocaleString(undefined, { maximumFractionDigits: 0 }) }} XPX</span>
                <span class="text-slate-600">•</span>
                <span v-if="isBnbPair || isTwoHopPair" class="text-slate-200 font-mono font-semibold">{{ totalAvailableBnb.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) }} BNB</span>
                <span v-if="isTwoHopPair" class="text-slate-600">•</span>
                <span v-if="!isBnbPair" class="text-slate-200 font-mono font-semibold">${{ totalAvailableUsdt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }} USDT</span>
              </template>
              <span v-else class="text-slate-400 font-mono">Syncing...</span>
            </div>
            <div v-else class="text-slate-400 text-[11px]">
              Connect your wallet to start trading
            </div>
            <button
              v-if="activeAccount && getActiveNetworkId() === 184 && isTradingSessionUnlocked"
              type="button"
              @click="lockTradingSession"
              class="lock-session-pill flex-shrink-0"
              title="Lock trading session"
            >
              Lock
            </button>
          </div>

          <div v-if="activeAccount && bftOracle && bftOracle.markPrice > 0" class="mobile-action-pills">
            <span class="text-[11px] font-mono text-slate-400">
              Index: <span class="text-slate-200">{{ formatCleanPrice(bftOracle.markPrice) }}</span>
            </span>
          </div>
        </div>

        <!-- The Full-Width Order Ticket Card -->
        <div class="mobile-ticket-card">
          <!-- Buy / Sell Mode Toggle -->
          <div class="side-toggle mb-2.5">
            <button 
              type="button"
              class="side-btn" 
              :class="{ 'active-buy': orderSide === 'buy' }" 
              @click="orderSide = 'buy'"
            >
              Buy {{ baseSymbol }}
            </button>
            <button 
              type="button"
              class="side-btn" 
              :class="{ 'active-sell': orderSide === 'sell' }" 
              @click="orderSide = 'sell'"
            >
              Sell {{ baseSymbol }}
            </button>
          </div>

          <!-- Limit / Market Pill Toggle -->
          <div class="type-toggle mb-2.5">
            <button 
              v-for="t in (['Limit', 'Market'] as const)" 
              :key="t"
              type="button"
              class="type-btn text-xs py-1.5"
              :class="{ active: orderType === t }"
              @click="selectOrderType(t)"
            >
              {{ t }}
            </button>
          </div>

          <!-- Price Input -->
          <div class="form-group mb-2" v-if="orderType === 'Limit'">
            <div class="flex justify-between items-center mb-1 text-xs">
              <label class="text-slate-300 font-medium">
                {{ isTwoHopPair ? (orderSide === 'buy' ? 'Max Price (Instant)' : 'Min Price (Instant)') : `Price (${quoteSymbol})` }}
              </label>
              <div class="flex items-center gap-1.5">
                <button 
                  type="button" 
                  class="quick-fill-pill" 
                  v-if="bestBidPrice" 
                  @click="setOrderPrice(bestBidPrice)"
                  title="Fill with best bid price"
                >
                  Bid: {{ formatCleanPrice(bestBidPrice) }}
                </button>
                <button 
                  type="button" 
                  class="quick-fill-pill" 
                  v-if="bestAskPrice" 
                  @click="setOrderPrice(bestAskPrice)"
                  title="Fill with best ask price"
                >
                  Ask: {{ formatCleanPrice(bestAskPrice) }}
                </button>
              </div>
            </div>
            <div class="mobile-input-stepper-box">
              <button type="button" class="stepper-btn" @click="stepPrice(-1)">−</button>
              <input 
                type="number" 
                v-model="orderPrice" 
                step="any" 
                min="0" 
                class="mobile-clean-input font-mono" 
                placeholder="0.000000"
                @input="userEditedLimitPrice = true"
              />
              <button type="button" class="stepper-btn" @click="stepPrice(1)">+</button>
            </div>
          </div>

          <div class="form-group mb-2" v-else>
            <div class="flex justify-between items-center mb-1 text-xs">
              <label class="text-slate-300 font-medium">Price</label>
              <span class="mid-btn-pill">Best Available Market</span>
            </div>
            <div class="input-box">
              <input 
                type="text" 
                readonly 
                :value="formatCleanPrice(orderSide === 'buy' ? bestAskPrice : bestBidPrice) || 'Market Price'" 
                class="form-input font-mono cursor-default text-slate-300"
              />
              <span class="unit text-xs">{{ quoteSymbol }}</span>
            </div>
          </div>

          <!-- Amount Input -->
          <div class="form-group mb-2">
            <div class="flex justify-between items-center mb-1 text-xs">
              <label class="text-slate-300 font-medium">Amount ({{ baseSymbol }})</label>
              <span class="text-slate-400 font-mono text-[11px]">
                Max: {{ maxOrderAmountDisplay }}
              </span>
            </div>
            <div class="mobile-input-stepper-box">
              <button type="button" class="stepper-btn" @click="stepAmount(isTwoHopPair ? -0.001 : -100)">−</button>
              <input 
                type="number" 
                v-model="orderAmount" 
                :step="isTwoHopPair ? 'any' : '1'" 
                :min="isTwoHopPair ? 0.0001 : 1" 
                placeholder="0" 
                class="mobile-clean-input font-mono"
                @blur="normalizeOrderAmountInput"
              />
              <button type="button" class="stepper-btn" @click="stepAmount(isTwoHopPair ? 0.001 : 100)">+</button>
            </div>

            <!-- 25 / 50 / 75 / 100% Buttons -->
            <div class="pct-grid mt-2">
              <button v-for="pct in [25, 50, 75, 100]" :key="pct" type="button" class="pct-btn text-xs py-1.5" @click="setAmountPct(pct)">
                {{ pct }}%
              </button>
            </div>
          </div>

          <div v-if="isGaslessEligible" class="mb-2 px-2.5 py-1.5 rounded bg-slate-800/70 border border-slate-700 text-[11px] text-slate-200">
            No XPX needed for gas — 1 XPX fee covered from this trade.
          </div>
          <div
            v-if="fatFingerCheck.isFatFinger"
            class="mb-2 px-2.5 py-1.5 rounded text-[11px] font-medium"
            :class="fatFingerCheck.severity === 'block' ? 'bg-rose-950/60 border border-rose-500/40 text-rose-200' : 'bg-amber-950/50 border border-amber-500/35 text-amber-200'"
          >
            <strong>Price Warning:</strong> {{ fatFingerCheck.worsePct }}% {{ orderSide === 'buy' ? 'above' : 'below' }} {{ fatFingerCheck.referenceLabel.toLowerCase() }} ({{ formatCleanPrice(fatFingerCheck.fairPrice) }}).
          </div>

          <!-- Order Total / Fee Details -->
          <div class="summary-box my-2 py-1.5 px-3 text-xs">
            <div class="summary-row flex justify-between">
              <span class="text-slate-400">Order Value</span>
              <span class="font-mono text-slate-200 font-semibold">{{ formatCleanTotal(effectiveOrderPrice * (Number(orderAmount) || 0)) }} {{ quoteSymbol }}</span>
            </div>
            <div class="summary-row flex justify-between">
              <span class="text-slate-400">Est. Fee</span>
              <span class="font-mono text-slate-200">{{ estimatedFeeDisplay }}</span>
            </div>
          </div>

          <!-- Submit Button -->
          <button 
            v-if="!activeAccount"
            type="button"
            class="submit-trade-btn btn-unlock text-sm py-3"
            @click="router.push({ name: 'Home' })"
          >
            Connect Wallet
          </button>
          <button 
            v-else-if="getActiveNetworkId() === 184 && !isTradingSessionUnlocked"
            type="button"
            class="submit-trade-btn btn-unlock text-sm py-3"
            @click="pendingAction = 'order'; showPasswordModal = true; passwordError = ''"
          >
            Unlock to Trade
          </button>
          <button 
            v-else
            type="button"
            class="submit-trade-btn text-sm py-3 font-extrabold" 
            :class="[
              orderSide === 'buy' ? 'btn-buy' : 'btn-sell',
              { 'btn-disabled': isInsufficientTotalBalance || !orderAmount || Number(orderAmount) <= 0 }
            ]"
            :disabled="isSubmitting"
            @click="handleTradeButtonClick"
          >
            <span v-if="isSubmitting" class="flex items-center justify-center gap-1.5">
              <span class="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
              <span>{{ existingSameSideLimitOrder ? 'Updating Order...' : 'Placing Order...' }}</span>
            </span>
            <span v-else-if="!orderAmount || Number(orderAmount) <= 0">Enter Amount</span>
            <span v-else-if="isInsufficientTotalBalance">Insufficient {{ orderSide === 'buy' ? quoteSymbol : baseSymbol }}</span>
            <span v-else-if="existingSameSideLimitOrder">{{ orderSide === 'buy' ? 'Replace Buy Order' : 'Replace Sell Order' }}</span>
            <span v-else>{{ orderSide === 'buy' ? `Buy ${baseSymbol}` : `Sell ${baseSymbol}` }}</span>
          </button>
        </div>

        <!-- Collapsible Open Orders Drawer at bottom of Trade Tab -->
        <div class="mobile-open-orders-card mt-3">
          <div class="flex justify-between items-center px-3 py-2 border-b border-[#2D3B4D]">
            <span class="text-xs font-bold text-slate-200 inline-flex items-center">
              Open Orders ({{ displayedOpenOrders.length }})
              <button
                type="button"
                class="open-orders-info-btn"
                :class="{ active: showOpenOrdersInfo }"
                :aria-expanded="showOpenOrdersInfo"
                aria-label="How Sirius L1 limit orders work"
                @click="toggleOpenOrdersInfo"
              >i</button>
            </span>
            <button type="button" class="text-xs text-emerald-400 hover:underline" @click="mobileTradeTab = 'orders'; activeTab = 'orders'">
              View All ({{ displayedOpenOrders.length }}) →
            </button>
          </div>
          <div v-if="showOpenOrdersInfo" class="open-orders-info-banner">
            <div class="flex items-start justify-between gap-2">
              <p class="text-[11px] text-slate-200 leading-relaxed m-0">
                <strong class="text-emerald-300">Sirius L1 Order Rule:</strong>
                Each wallet holds <strong>1 active Buy</strong> and <strong>1 active Sell</strong> limit order per pair (<strong>0% maker fee</strong>). A new limit order on the same side replaces your open order.
              </p>
              <button
                type="button"
                class="text-slate-400 hover:text-white text-sm leading-none px-1 shrink-0"
                aria-label="Close order rule info"
                @click="showOpenOrdersInfo = false"
              >×</button>
            </div>
          </div>
          <div v-if="displayedOpenOrders.length > 0" class="divide-y divide-slate-800/40">
            <div v-for="order in displayedOpenOrders.slice(0, 2)" :key="order.id" class="px-3 py-2 flex justify-between items-center text-xs gap-2">
              <div class="min-w-0">
                <div>
                  <span :class="order.side === 'Buy' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'">{{ order.side }}</span>
                  <span class="ml-1 text-slate-200 font-mono">{{ formatBaseQty(order.amount) }} {{ baseSymbol }}</span>
                  <span class="text-slate-400 ml-1 font-mono">@ {{ formatCleanPrice(order.price) }}</span>
                </div>
                <div class="mt-0.5">
                  <span
                    v-if="order.pendingTx"
                    class="l1-status-pill text-[10px]"
                    :class="order.pendingTx.stage === 'confirmed' ? 'pill-confirmed' : (order.pendingTx.stage === 'failed' ? 'pill-failed' : 'pill-unconfirmed')"
                  >
                    <span v-if="order.pendingTx.stage !== 'confirmed' && order.pendingTx.stage !== 'failed'" class="l1-pulse-dot"></span>
                    <span>{{ formatTxCountdown(order.pendingTx) }}</span>
                  </span>
                  <span v-else-if="order.cancelTx" class="l1-status-pill pill-unconfirmed text-[10px]">
                    <span class="l1-pulse-dot"></span>
                    <span>{{ formatTxCountdown(order.cancelTx) }}</span>
                  </span>
                  <span v-else class="l1-status-pill pill-confirmed text-[10px]">Open</span>
                </div>
              </div>
              <button
                v-if="!order.pendingTx && !order.cancelTx"
                type="button"
                class="cancel-btn text-[10px] py-1 px-3"
                @click="cancelOrder(order.id, order.pair)"
              >
                Cancel
              </button>
            </div>
          </div>
          <div v-if="displayedOpenOrders.length === 0" class="text-center py-3 text-xs text-slate-500">
            No open orders
          </div>
        </div>
      </div>

      <!-- 4. TAB B: DEDICATED FULL-WIDTH ORDER BOOK -->
      <div v-show="mobileTradeTab === 'book' && !isChartExpanded" class="mobile-book-full-view">
        <div class="panel book-panel mobile-book-panel">
          <div class="panel-header flex justify-between items-center">
            <span class="font-bold text-slate-200 text-xs">Order Book</span>
            <div class="text-[11px] font-mono text-slate-400">
              <template v-if="hasTwoSidedBook">
                Spread: <span class="text-slate-200">{{ formatCleanPrice(spread) }}</span> ({{ spreadPct }}%)
              </template>
              <template v-else>
                Spread: <span class="text-slate-300">—</span>
              </template>
            </div>
          </div>
          <div class="ob-table-header px-3 py-1.5 text-[11px] text-slate-400 grid grid-cols-3 border-b border-slate-800">
            <span>Price ({{ quoteSymbol }})</span>
            <span class="text-right">Size ({{ baseSymbol }})</span>
            <span class="text-right">Total ({{ quoteSymbol }})</span>
          </div>
          <!-- Full Asks List (best ask nearest to mid spread) -->
          <div class="mobile-full-ob-list">
            <div 
              v-for="ask in asks.slice(0, 10).reverse()" 
              :key="ask.orderId" 
              class="ob-row mobile-ob-full-row ask cursor-pointer"
              @click="setOrderPrice(ask.price); mobileTradeTab = 'trade'"
              title="Tap to fill price"
            >
              <div class="ob-depth-bar" :style="{ width: calcDepth(ask.amount, maxAskDepth) + '%' }"></div>
              <span class="ob-cell font-mono text-rose-400 font-bold text-xs">{{ formatCleanPrice(ask.price) }}</span>
              <span class="ob-cell font-mono text-right text-slate-300 text-xs">{{ formatBaseQty(ask.amount) }}</span>
              <span class="ob-cell font-mono text-right text-slate-400 text-xs">{{ formatCleanTotal(ask.price * ask.amount) }}</span>
            </div>
            <div v-if="asks.length === 0" class="empty-state py-4 text-xs">No asks available</div>
          </div>
          <!-- Mid Market Bar -->
          <div class="mobile-ob-mid px-3 py-2 my-1">
            <span class="font-mono font-bold text-sm" :class="lastTradeSide === 'buy' ? 'text-emerald-400' : 'text-rose-400'">
              {{ formatCleanPrice(orderBookMidPrice) }} {{ quoteSymbol }}
            </span>
            <span
              v-if="isBookCrossed"
              class="text-xs font-mono font-semibold text-amber-300"
              title="Best Bid is at or above Best Ask (overlapping Sirius L1 resting offers awaiting sweep)"
            >
              Crossed
            </span>
            <span v-else-if="hasTwoSidedBook" class="text-xs text-slate-400 font-mono">Spread: {{ spreadPct }}%</span>
            <span v-else class="text-xs text-slate-400 font-mono">Spread: —</span>
          </div>
          <!-- Full Bids List -->
          <div class="mobile-full-ob-list">
            <div 
              v-for="bid in bids.slice(0, 10)" 
              :key="bid.orderId" 
              class="ob-row mobile-ob-full-row bid cursor-pointer"
              @click="setOrderPrice(bid.price); mobileTradeTab = 'trade'"
              title="Tap to fill price"
            >
              <div class="ob-depth-bar" :style="{ width: calcDepth(bid.amount, maxBidDepth) + '%' }"></div>
              <span class="ob-cell font-mono text-emerald-400 font-bold text-xs">{{ formatCleanPrice(bid.price) }}</span>
              <span class="ob-cell font-mono text-right text-slate-300 text-xs">{{ formatBaseQty(bid.amount) }}</span>
              <span class="ob-cell font-mono text-right text-slate-400 text-xs">{{ formatCleanTotal(bid.price * bid.amount) }}</span>
            </div>
            <div v-if="bids.length === 0" class="empty-state py-4 text-xs">No bids available</div>
          </div>
        </div>
      </div>

      <!-- 5. TAB C: OPEN ORDERS & MY TRADES -->
      <div v-show="mobileTradeTab === 'orders' && !isChartExpanded" class="mobile-orders-view">
        <div class="panel orders-tabs-panel mobile-orders-panel">
          <div class="panel-header tab-header">
            <div class="tabs">
              <button 
                type="button"
                class="tab-btn" 
                :class="{ active: activeTab === 'orders' }" 
                @click="activeTab = 'orders'"
              >
                Open Orders ({{ displayedOpenOrders.length }})
                <span
                  role="button"
                  tabindex="0"
                  class="open-orders-info-btn"
                  :class="{ active: showOpenOrdersInfo }"
                  :title="L1_SINGLE_OFFER_TOOLTIP"
                  :aria-expanded="showOpenOrdersInfo"
                  aria-label="How Sirius L1 limit orders work"
                  @click.stop="toggleOpenOrdersInfo"
                  @keydown.enter.stop.prevent="toggleOpenOrdersInfo"
                  @keydown.space.stop.prevent="toggleOpenOrdersInfo"
                >i</span>
              </button>
              <button 
                type="button"
                class="tab-btn" 
                :class="{ active: activeTab === 'myTrades' }" 
                @click="activeTab = 'myTrades'"
              >
                My Trades ({{ displayedMyTrades.length }})
              </button>
            </div>
            <button 
              v-if="activeTab === 'orders' && myOpenOrders.length > 0" 
              type="button"
              class="cancel-all-btn" 
              :disabled="cancellingAllOrders"
              @click="cancelAllOrders" 
              title="Cancel all open orders"
            >
              {{ cancellingAllOrders ? 'Cancelling...' : 'Cancel All' }}
            </button>
          </div>

          <div class="tab-content">
            <!-- Clickable Sirius L1 Order Rule Info Box (Mobile Orders Tab) -->
            <div v-if="showOpenOrdersInfo" class="open-orders-info-banner">
              <div class="flex items-start justify-between gap-2">
                <p class="text-[11px] text-slate-200 leading-relaxed m-0">
                  <strong class="text-emerald-300">Sirius L1 Order Rule:</strong>
                  Each wallet can hold <strong>1 active Buy</strong> and <strong>1 active Sell</strong> limit order per pair on-chain (<strong>0% maker fee</strong> on fills). Placing a new limit order on the same side automatically replaces your current open order.
                  <span class="text-slate-400">Want multiple price levels? Use a second account in your wallet.</span>
                </p>
                <button
                  type="button"
                  class="text-slate-400 hover:text-white text-sm leading-none px-1 shrink-0"
                  aria-label="Close order rule info"
                  @click="showOpenOrdersInfo = false"
                >×</button>
              </div>
            </div>
            <!-- Open Orders Cards -->
            <div v-if="activeTab === 'orders'" class="table-container">
              <div v-if="displayedOpenOrders.length === 0" class="empty-state py-12">
                <p class="text-slate-400">No open orders</p>
              </div>
              <div v-else class="mobile-order-cards">
                <!-- Pending + Confirmed Open Orders Cards -->
                <div v-for="order in displayedOpenOrders" :key="order.id" class="mobile-order-card">
                  <div class="mobile-order-card-header">
                    <span :class="order.side === 'Buy' ? 'text-emerald-400' : 'text-rose-400'" class="font-bold text-sm">
                      {{ order.side }} {{ selectedPair.split('/')[0] }}
                    </span>
                    <span
                      v-if="order.pendingTx"
                      class="l1-status-pill"
                      :class="order.pendingTx.stage === 'confirmed' ? 'pill-confirmed' : (order.pendingTx.stage === 'failed' ? 'pill-failed' : 'pill-unconfirmed')"
                    >
                      <span v-if="order.pendingTx.stage !== 'confirmed' && order.pendingTx.stage !== 'failed'" class="l1-pulse-dot"></span>
                      <span>{{ formatTxCountdown(order.pendingTx) }}</span>
                    </span>
                    <span v-else-if="order.cancelTx" class="l1-status-pill pill-unconfirmed">
                      <span class="l1-pulse-dot"></span>
                      <span>{{ formatTxCountdown(order.cancelTx) }}</span>
                    </span>
                    <span v-else class="l1-status-pill pill-confirmed">Open</span>
                  </div>
                  <div class="mobile-order-card-body">
                    <div class="mobile-order-field">
                      <span class="field-lbl">Price</span>
                      <span class="field-val font-mono">{{ formatCleanPrice(order.price) }}</span>
                    </div>
                    <div class="mobile-order-field">
                      <span class="field-lbl">Amount</span>
                      <span class="field-val font-mono">{{ formatBaseQty(order.amount) }}</span>
                    </div>
                    <div class="mobile-order-field">
                      <span class="field-lbl">Filled</span>
                      <span class="field-val font-mono">{{ order.filled || '0%' }}</span>
                    </div>
                  </div>
                  <div class="mobile-order-card-footer mt-2">
                    <button
                      v-if="order.pendingTx && order.pendingTx.stage === 'failed'"
                      type="button"
                      class="cancel-btn mobile-cancel-btn"
                      @click="dismissPendingL1Tx(order.pendingTx.txHash)"
                    >
                      Dismiss
                    </button>
                    <button
                      v-else-if="!order.pendingTx && !order.cancelTx"
                      type="button"
                      class="cancel-btn mobile-cancel-btn"
                      @click="cancelOrder(order.id, order.pair)"
                    >
                      Cancel Order
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- My Trades Cards -->
            <div v-if="activeTab === 'myTrades'" class="table-container">
              <div v-if="displayedMyTrades.length === 0" class="empty-state py-12">
                <p class="text-slate-400">No trades yet</p>
              </div>
              <div v-else class="mobile-trade-cards">
                <div v-for="(trade, idx) in displayedMyTrades" :key="trade.txHash || `${trade.time}-${trade.side}-${trade.price}-${trade.amount}-${idx}`" class="mobile-trade-card">
                  <div class="flex justify-between items-center text-xs">
                    <span :class="trade.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'" class="font-bold uppercase">
                      {{ trade.side }}
                    </span>
                    <span class="text-slate-400 font-mono">{{ trade.time }}</span>
                  </div>
                  <div class="flex justify-between items-center text-xs mt-1">
                    <span class="text-slate-300 font-mono">{{ formatCleanPrice(trade.price) }} {{ quoteSymbol }}</span>
                    <span class="text-slate-200 font-mono">{{ formatBaseQty(trade.amount) }} {{ baseSymbol }}</span>
                  </div>
                  <div class="flex justify-between items-center text-[11px] mt-1.5">
                    <span
                      v-if="trade.pendingTx"
                      class="l1-status-pill"
                      :class="trade.pendingTx.stage === 'confirmed' ? 'pill-confirmed' : (trade.pendingTx.stage === 'failed' ? 'pill-failed' : 'pill-unconfirmed')"
                    >
                      <span v-if="trade.pendingTx.stage !== 'confirmed' && trade.pendingTx.stage !== 'failed'" class="l1-pulse-dot"></span>
                      <span>{{ formatTxCountdown(trade.pendingTx) }}</span>
                    </span>
                    <span v-else class="l1-status-pill pill-confirmed">
                      Confirmed
                    </span>
                    <span class="text-slate-400 font-mono">
                      Total: {{ formatCleanTotal(trade.price * trade.amount) }} {{ quoteSymbol }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>

    <!-- Password Unlock Modal for Session Trading -->
    <div v-if="showPasswordModal" class="modal-overlay" style="z-index: 10050" @click.self="closePasswordModal">
      <div class="modal-card">
        <div class="modal-header">
          <div class="modal-title">
            <div>
              <h3>Unlock Wallet</h3>
              <p class="modal-subtitle">Locks automatically after 20 minutes of inactivity.</p>
            </div>
          </div>
          <button class="modal-close-btn" @click="closePasswordModal">✕</button>
        </div>

        <div class="modal-body">
          <div class="form-group mb-2">
            <label class="modal-label">Wallet Password</label>
            <div class="input-box">
              <input 
                type="password" 
                v-model="walletPassword" 
                class="form-input font-mono" 
                placeholder="Enter wallet password"
                @keyup.enter="unlockTradingSession"
                autofocus
              />
            </div>
            <p v-if="passwordError" class="text-xs text-rose-400 mt-1.5 font-medium">{{ passwordError }}</p>
          </div>
        </div>

        <div class="modal-footer">
          <button class="btn-cancel" @click="closePasswordModal">Cancel</button>
          <button class="btn-confirm-deposit" @click="unlockTradingSession">
            Unlock
          </button>
        </div>
      </div>
    </div>

    <!-- Price Confirmation Modal -->
    <div v-if="showFatFingerModal" class="modal-overlay" style="z-index: 10050" @click.self="closeFatFingerModal">
      <div class="modal-card">
        <div class="modal-header">
          <div class="modal-title">
            <h3>Confirm Order Price</h3>
          </div>
          <button class="modal-close-btn" @click="closeFatFingerModal">✕</button>
        </div>
        <div class="modal-body">
          <p class="text-sm text-slate-200 mb-3">
            Your <strong>{{ orderSide.toUpperCase() }} {{ selectedPair }}</strong>
            {{ orderType === 'Market' ? 'estimated fill price' : 'limit price' }} of
            <strong class="font-mono text-amber-300">{{ formatCleanPrice(activeFatFingerView.orderPrice) }} {{ quoteSymbol }}</strong>
            is <strong class="text-rose-400">{{ activeFatFingerView.worsePct }}% {{ orderSide === 'buy' ? 'above' : 'below' }}</strong> the
            {{ activeFatFingerView.referenceLabel.toLowerCase() }}:
          </p>
          <div class="summary-box mb-3 text-xs">
            <div v-if="activeFatFingerView.bookMidPrice > 0" class="summary-row flex justify-between">
              <span class="text-slate-400">Order Book Mid</span>
              <span class="font-mono text-slate-200 font-semibold">{{ formatCleanPrice(activeFatFingerView.bookMidPrice) }} {{ quoteSymbol }}</span>
            </div>
            <div v-if="activeFatFingerView.oracleFairPrice > 0" class="summary-row flex justify-between">
              <span class="text-slate-400">Index Price</span>
              <span class="font-mono text-slate-200 font-semibold">{{ formatCleanPrice(activeFatFingerView.oracleFairPrice) }} {{ quoteSymbol }}</span>
            </div>
            <div class="summary-row flex justify-between">
              <span class="text-slate-400">{{ orderType === 'Market' ? 'Estimated Price' : 'Your Limit Price' }}</span>
              <span class="font-mono text-amber-300 font-semibold">{{ formatCleanPrice(activeFatFingerView.orderPrice) }} {{ quoteSymbol }}</span>
            </div>
            <div class="summary-row flex justify-between">
              <span class="text-slate-400">Difference</span>
              <span class="font-mono text-rose-400 font-semibold">{{ activeFatFingerView.worsePct }}%</span>
            </div>
          </div>
          <p class="text-xs text-slate-400">
            Double-check your price before confirming.
          </p>
        </div>
        <div class="modal-footer">
          <button class="btn-cancel" @click="closeFatFingerModal">Edit Price</button>
          <button class="btn-confirm-deposit" style="background: #E9B85A; color: #0B121C;" @click="confirmFatFingerAndSubmit">
            Place Order Anyway
          </button>
        </div>
      </div>
    </div>

    <!-- BSC <-> Sirius Bridge Modal -->
    <BscBridgeModal
      :visible="showBridgeModal"
      :api-base="clobApiBase"
      :sirius-address="activeAccount?.address || ''"
      :usdt-balance="totalAvailableUsdt"
      :bnb-balance="totalAvailableBnb"
      :sign-and-send-sirius-transfer="executeSiriusBridgeTransfer"
      @close="showBridgeModal = false"
      @transfer-submitted="fetchOnChainBalances"
    />

    <!-- Toast Notifications Container -->
    <div class="toast-container" v-if="toasts.length > 0">
      <div 
        v-for="t in toasts" 
        :key="t.id" 
        class="toast-card" 
        :class="t.type"
      >
        <div class="toast-card-header">
          <span class="font-semibold flex items-center gap-2">
            <span class="toast-status-dot" :class="t.type"></span>
            <span>{{ t.title }}</span>
          </span>
          <button class="toast-close" @click="removeToast(t.id)">×</button>
        </div>
        <div class="toast-card-body">
          <div>{{ t.message }}</div>
          <a
            v-if="t.txHash"
            :href="`${explorerBaseUrl}/${t.txHash}`"
            target="_blank"
            rel="noopener noreferrer"
            class="text-xs text-sky-400 underline hover:text-sky-300 mt-1 block font-mono"
          >
            View in Explorer ↗
          </a>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { walletState } from '@/state/walletState';
import { networkState } from '@/state/networkState';
import {
  Account,
  Password,
} from 'tsjs-xpx-chain-sdk';
import { WalletUtils } from '@/util/walletUtils';
import { WalletStateUtils } from '@/state/utils/walletStateUtils';
import {
  createMemoryTradingSession,
  DEFAULT_TRADING_SESSION_TIMEOUT_MS,
} from '../tradingSession';
import {
  getClobApiBase,
  getClobWsBase,
} from '../clobConfig';
import {
  buildAndSignL1TxPlan,
  announceSignedL1Tx,
  cosignGaslessL1Aggregate,
  submitGaslessL1Trade,
  fetchL1TransactionStatus,
  signBridgeWithdrawTransfer,
  type L1ChainTiming,
} from '../nativeL1Exchange';
import BscBridgeModal from '../components/BscBridgeModal.vue';
import {
  createChart,
  ColorType,
  CrosshairMode,
  CandlestickSeries,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type CandlestickData,
  type HistogramData,
  type UTCTimestamp,
  type MouseEventParams,
} from 'lightweight-charts';

// --- Testnet 2 & Mainnet Multi-Chain Relayer Constants (Reactive & Fail-Closed on Mainnet) ---
const clobApiBase = computed(() => getClobApiBase(getActiveNetworkId(), activeAccount.value?.address));
const isClobEndpointReady = computed(() => Boolean(clobApiBase.value));
const clobApiUnavailableReason = computed(() => {
  if (clobApiBase.value) return '';
  if (getActiveNetworkId() === 184) {
    return 'Mainnet trading is not enabled yet.';
  }
  return 'The exchange service is currently unavailable.';
});
const tradingMode = ref<'l1'>('l1');
const isNativeL1Mode = computed(() => true);
const router = useRouter();
const route = useRoute();

// Hoisted Node Sync & WebSocket state (must precede all watchers to prevent TDZ errors)
const tradeTimestampMap = new Map<string, string>();
let pollTimer: any = null;
let pollTickCount = 0;
let syncInFlight = false;
let syncQueued = false;
let syncGeneration = 0;
let balanceFetchSeq = 0;
let candleFetchSeq = 0;
let userEditedLimitPrice = false;
let initialMidSyncedForPair = false;
let lastDepthSig = '';
let lastTradesSig = '';
let lastOpenOrdersSig = '';
const wsConnected = ref<boolean>(false);
let clobWs: WebSocket | null = null;
let wsReconnectTimer: any = null;
let wsReconnectAttempts = 0;
let wsDisposed = false;

const isWalletLoggedIn = computed(() => {
  return Boolean(walletState.isLogin || walletState.currentLoggedInWallet);
});

function handleBackToWallet() {
  if (isWalletLoggedIn.value) {
    router.push({ name: 'ViewDashboard' });
  } else {
    router.push({ name: 'Home' });
  }
}

// Dynamic exchange network parameters (auto-synced with backend /api/clob/config)
const runtimeMosaicsNetworkId = ref<number | null>(null);
const runtimeXpxMosaicId = ref<string>('');
const runtimeUsdtMosaicId = ref<string>('');
const runtimeBnbMosaicId = ref<string>('');

// --- State & Types ---
interface OrderBookEntry {
  price: number;
  amount: number;
  total: number;
  orderId: number;
  owner: string;
}

interface TradeEntry {
  price: number;
  amount: number;
  side: 'buy' | 'sell';
  time: string;
  txHash?: string;
  blockHeight?: number | null;
  maker_pubkey?: string;
  taker_pubkey?: string;
  takerSide?: 'buy' | 'sell';
}

interface PendingL1Tx {
  txHash: string;
  pair: string;
  kind: 'limit' | 'market' | 'hybrid' | 'cancel';
  side: 'buy' | 'sell';
  price: number;
  amount: number;
  filledAmount?: number;
  restingAmount?: number;
  createdAtMs: number;
  confirmedAtMs?: number;
  time: string;
  stage: 'broadcasting' | 'unconfirmed' | 'confirmed' | 'failed';
  statusText: string;
  confirmedHeight: number | null;
  targetBlockHeight: number | null;
  estimatedConfirmAtMs: number;
  avgBlockTimeSec: number;
  overtime: boolean;
}

function pubKeyToHex(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val.replace(/^0x/, '').toUpperCase();
  if (Array.isArray(val)) {
    return val.map((b: number) => (b >>> 0).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  if (val && typeof val === 'object' && Array.isArray(val.data)) {
    return val.data.map((b: number) => (b >>> 0).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  return '';
}

interface OpenOrder {
  id: number | string;
  pair?: string;
  type: string;
  side: 'Buy' | 'Sell';
  price: number;
  amount: number;
  filled: string;
  status: string;
  txHash?: string;
  pendingTx?: PendingL1Tx | null;
  cancelTx?: PendingL1Tx | null;
  confirmedHeight?: number | null;
  blocksRemaining?: number;
}

interface ToastNotification {
  id: number;
  title: string;
  message: string;
  type: 'success' | 'trade' | 'error' | 'warning' | 'info';
  txHash?: string;
}

const toasts = ref<ToastNotification[]>([]);
let toastIdCounter = 0;

function showToast(
  title: string,
  message: string,
  type: ToastNotification['type'] = 'info',
  duration = 4500,
  txHash?: string
) {
  const id = ++toastIdCounter;
  toasts.value.push({ id, title, message, type, txHash });
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }, duration);
}

function removeToast(id: number) {
  toasts.value = toasts.value.filter((t) => t.id !== id);
}

function snapToTick(val: number, tick: number): number {
  if (!Number.isFinite(val) || val <= 0 || !Number.isFinite(tick) || tick <= 0) return 0;
  const decimals = tick >= 0.01 ? 2 : (tick < 0.0000001 ? 10 : 6);
  const steps = Math.max(1, Math.round(val / tick));
  return parseFloat((steps * tick).toFixed(decimals));
}

const showBridgeModal = ref<boolean>(false);

async function executeSiriusBridgeTransfer(
  instruction: {
    recipientAddress: string;
    mosaicId: string;
    amountAtomic: string;
    message: string;
    networkType?: number;
    generationHash?: string;
  },
  expected: {
    token: 'USDT' | 'BNB';
    amountAtomic: string;
    bscRecipient: string;
    recipientAddress?: string;
    mosaicId?: string;
  }
): Promise<{ txHash: string }> {
  let signer = getSignerAccount();
  if (!signer) {
    const unlocked = await new Promise<boolean>((resolve) => {
      if (pendingUnlockResolve) pendingUnlockResolve(false);
      pendingUnlockResolve = resolve;
      passwordError.value = '';
      showPasswordModal.value = true;
    });
    if (!unlocked) {
      throw new Error('Wallet unlock cancelled.');
    }
    signer = getSignerAccount();
    if (!signer) {
      throw new Error('Wallet unlock failed — please try again.');
    }
  }
  const signed = signBridgeWithdrawTransfer(signer, instruction, expected);
  const txHash = String(signed.hash || '').toUpperCase();
  const isBnbMosaic = String(expected.token || '').trim().toUpperCase() === 'BNB';
  const res = await announceSignedL1Tx(clobApiBase.value, signed, isBnbMosaic ? 'xpx_bnb' : 'xpx_usdt');
  if (!res || !res.ok) {
    throw new Error(res?.error || 'Sirius node rejected the bridge withdrawal transaction.');
  }
  showToast('Withdrawal Sent', `Broadcasted on Sirius (${txHash.slice(0, 10)}...)`, 'success', 5500, txHash);
  return { txHash };
}

// Active Market Pair Selection (XPX/USDT, XPX/BNB, and 2-Hop Atomic BNB/USDT)
type MarketPairId = 'XPX/USDT' | 'XPX/BNB' | 'BNB/USDT';
const AVAILABLE_MARKETS: Array<{ id: MarketPairId; base: string; quote: string; tag: string }> = [
  { id: 'XPX/USDT', base: 'XPX', quote: 'USDT', tag: 'L1' },
  { id: 'XPX/BNB', base: 'XPX', quote: 'BNB', tag: 'L1' },
  { id: 'BNB/USDT', base: 'BNB', quote: 'USDT', tag: '2-Hop' },
];
const MARKET_QUOTE_FILTERS = ['All', 'USDT', 'BNB'] as const;
const FAV_MARKETS_STORAGE_KEY = 'sirius_dex_fav_markets';

const selectedPair = ref<MarketPairId>('XPX/USDT');
const marketDropdownOpen = ref<boolean>(false);
const marketSearchQuery = ref<string>('');
const marketQuoteFilter = ref<(typeof MARKET_QUOTE_FILTERS)[number]>('All');
const marketSelectorRef = ref<HTMLElement | null>(null);
const favoriteMarkets = ref<string[]>(
  (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(FAV_MARKETS_STORAGE_KEY) : null;
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch (_) {
      return [];
    }
  })()
);

const filteredMarkets = computed(() => {
  const q = marketSearchQuery.value.trim().toLowerCase();
  const qf = marketQuoteFilter.value;
  return AVAILABLE_MARKETS.filter((m) => {
    if (qf !== 'All' && m.quote !== qf) return false;
    if (!q) return true;
    return m.id.toLowerCase().includes(q) || m.base.toLowerCase().includes(q) || m.quote.toLowerCase().includes(q);
  }).sort((a, b) => {
    const fa = favoriteMarkets.value.includes(a.id) ? 0 : 1;
    const fb = favoriteMarkets.value.includes(b.id) ? 0 : 1;
    return fa - fb;
  });
});

function toggleMarketDropdown() {
  marketDropdownOpen.value = !marketDropdownOpen.value;
  if (!marketDropdownOpen.value) {
    marketSearchQuery.value = '';
  }
}

function selectMarketFromDropdown(pairId: MarketPairId) {
  marketDropdownOpen.value = false;
  marketSearchQuery.value = '';
  switchPair(pairId);
}

function toggleFavoriteMarket(pairId: string) {
  const idx = favoriteMarkets.value.indexOf(pairId);
  if (idx >= 0) {
    favoriteMarkets.value.splice(idx, 1);
  } else {
    favoriteMarkets.value.push(pairId);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FAV_MARKETS_STORAGE_KEY, JSON.stringify(favoriteMarkets.value));
    }
  } catch (_) {}
}

function handleMarketDropdownOutsideClick(evt: MouseEvent) {
  if (!marketDropdownOpen.value) return;
  const el = marketSelectorRef.value;
  if (el && evt.target instanceof Node && !el.contains(evt.target)) {
    marketDropdownOpen.value = false;
    marketSearchQuery.value = '';
  }
}

function handleMarketDropdownKeydown(evt: KeyboardEvent) {
  if (evt.key === 'Escape' && marketDropdownOpen.value) {
    marketDropdownOpen.value = false;
    marketSearchQuery.value = '';
  }
}
const isBnbPair = computed(() => selectedPair.value === 'XPX/BNB');
const isTwoHopPair = computed(() => selectedPair.value === 'BNB/USDT');
const quoteSymbol = computed(() => isBnbPair.value ? 'BNB' : 'USDT');
const baseSymbol = computed(() => isTwoHopPair.value ? 'BNB' : 'XPX');
const priceDecimals = computed(() => isTwoHopPair.value ? 2 : (isBnbPair.value ? 10 : 6));
const priceStep = computed(() => isTwoHopPair.value ? '0.50' : (isBnbPair.value ? '0.0000000010' : '0.00005'));
const priceMin = computed(() => isTwoHopPair.value ? '0.01' : (isBnbPair.value ? '0.0000000001' : '0.000001'));

// Pillar 1: 2-of-3 BFT Cryptographically Signed Fair-Price Oracle & Fat-Finger Protection
const bftOracle = ref<{
  markPrice: number;
  indexPrice: number;
  l1MidPrice?: number | null;
  externalPrice?: number | null;
  quorumCount: number;
  quorumTotal: number;
  source: string;
  prices?: { xpx_usdt?: number; xpx_bnb?: number; bnb_usdt?: number };
} | null>(null);
const showFatFingerModal = ref<boolean>(false);
const gaslessSponsorEnabled = ref<boolean>(false);

const fatFingerCheck = computed(() => {
  const oracleFair = Number(bftOracle.value?.markPrice || 0);
  const liveBookMid = (bids.value.length > 0 && asks.value.length > 0)
    ? (bids.value[0].price + asks.value[0].price) / 2
    : Number(bftOracle.value?.l1MidPrice || 0);
  const lp = Number(orderPrice.value || 0);
  if (orderType.value !== 'Limit' || !(lp > 0) || (!(oracleFair > 0) && !(liveBookMid > 0))) {
    return {
      isFatFinger: false,
      severity: 'none' as 'none' | 'warn' | 'block',
      worsePct: 0,
      fairPrice: liveBookMid || oracleFair,
      referenceLabel: liveBookMid > 0 ? 'Order Book Mid' : 'Index Price',
      bookMidPrice: liveBookMid || 0,
      oracleFairPrice: oracleFair || 0,
    };
  }

  const calcWorse = (refPrice: number) => {
    const rawDiffPct = ((lp - refPrice) / refPrice) * 100;
    return orderSide.value === 'buy' ? rawDiffPct : -rawDiffPct;
  };

  let effectiveWorse = 0;
  let refPrice = oracleFair;
  let refLabel = 'Index Price';

  if (liveBookMid > 0 && oracleFair > 0) {
    const worseVsBook = calcWorse(liveBookMid);
    const worseVsOracle = calcWorse(oracleFair);
    if (worseVsBook <= worseVsOracle) {
      effectiveWorse = worseVsBook;
      refPrice = liveBookMid;
      refLabel = 'Order Book Mid';
    } else {
      effectiveWorse = worseVsOracle;
      refPrice = oracleFair;
      refLabel = 'Index Price';
    }
  } else if (liveBookMid > 0) {
    effectiveWorse = calcWorse(liveBookMid);
    refPrice = liveBookMid;
    refLabel = 'Order Book Mid';
  } else {
    effectiveWorse = calcWorse(oracleFair);
    refPrice = oracleFair;
    refLabel = 'Index Price';
  }

  const rounded = Number(effectiveWorse.toFixed(2));
  if (rounded >= 15) {
    return {
      isFatFinger: true,
      severity: 'block' as const,
      worsePct: rounded,
      fairPrice: refPrice,
      referenceLabel: refLabel,
      bookMidPrice: liveBookMid || 0,
      oracleFairPrice: oracleFair || 0,
    };
  }
  if (rounded >= 5) {
    return {
      isFatFinger: true,
      severity: 'warn' as const,
      worsePct: rounded,
      fairPrice: refPrice,
      referenceLabel: refLabel,
      bookMidPrice: liveBookMid || 0,
      oracleFairPrice: oracleFair || 0,
    };
  }
  return {
    isFatFinger: false,
    severity: 'none' as const,
    worsePct: rounded,
    fairPrice: refPrice,
    referenceLabel: refLabel,
    bookMidPrice: liveBookMid || 0,
    oracleFairPrice: oracleFair || 0,
  };
});

function formatCleanPrice(p: number | string | any): string {
  if (p === undefined || p === null) return '0.00';
  const num = typeof p === 'number' ? p : parseFloat(String(p));
  if (!Number.isFinite(num)) return '0.00';
  if (isTwoHopPair.value) return num.toFixed(2);
  return isBnbPair.value ? num.toFixed(10) : num.toFixed(6);
}

function formatCleanTotal(val: number | string | any): string {
  if (val === undefined || val === null) return '0.00';
  const num = typeof val === 'number' ? val : parseFloat(String(val));
  if (!Number.isFinite(num)) return '0.00';
  return isBnbPair.value ? num.toFixed(6) : num.toFixed(2);
}

// Whole-integer XPX display for XPX/USDT & XPX/BNB; keep decimals only for BNB/USDT (2-hop)
function formatBaseQty(val: number | string | any): string {
  const num = typeof val === 'number' ? val : parseFloat(String(val));
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (isTwoHopPair.value) {
    return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  }
  return Math.round(num).toLocaleString(undefined, { maximumFractionDigits: 0 });
}

function roundUpWholeXpx(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.ceil(val);
}

function normalizeOrderAmountInput() {
  if (isTwoHopPair.value) return;
  const rawStr = String(orderAmount.value ?? '').trim();
  if (!rawStr) return;
  const raw = Number(rawStr);
  // Hunt #11 M-1: Never silently floor sub-1 XPX (e.g. 0.1 -> 1.0 XPX = 10x!) on blur; validate explicitly on submit.
  if (!Number.isFinite(raw) || raw < 1) return;
  const rounded = Math.round(raw);
  if (rounded !== raw) orderAmount.value = rounded;
}


const obTab = ref<'book' | 'trades'>('book');
const activeTab = ref<'orders' | 'myTrades'>('orders');
const orderSide = ref<'buy' | 'sell'>('buy');
const orderType = ref<string>('Limit');
const orderPrice = ref<number>(0.000076);
const orderAmount = ref<number | string>('');
const isSubmitting = ref<boolean>(false);

const currentPrice = ref<number>(0.000076);
const high24h = ref<number>(0.000080);
const low24h = ref<number>(0.000072);
const volume24h = ref<number>(0);
const change24h = ref<number>(0);
const cancellingAllOrders = ref<boolean>(false);
const lastTradeSide = ref<'buy' | 'sell'>('buy');
const isConnected = ref<boolean>(false);

interface PancakeOracleData {
  ok: boolean;
  source: string;
  pairAddress: string;
  baseToken: string;
  quoteToken: string;
  xpxReserve?: number;
  bnbReserve?: number;
  priceBnb: number;
  priceUsdt: number;
  liquidityUsd?: number;
  volume24hUsd?: number;
  priceChange24h?: number;
  timestamp?: number;
}
const pancakeOracle = ref<PancakeOracleData | null>(null);

// Mobile Viewport & Tab Navigation
const isMobile = ref<boolean>(false);
const mobileTradeTab = ref<'trade' | 'book' | 'orders'>('trade');
const isChartExpanded = ref<boolean>(false);

function toggleExpandChart() {
  isChartExpanded.value = !isChartExpanded.value;
  nextTick(() => {
    const container = getActiveChartContainer();
    if (chart && container) {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        chart.applyOptions({ width: rect.width, height: rect.height });
        chart.timeScale().fitContent();
      }
    }
  });
}

function stepPrice(direction: number) {
  const step = Number(priceStep.value) || (isTwoHopPair.value ? 0.01 : (isBnbPair.value ? 0.0000000001 : 0.000001));
  const minP = Number(priceMin.value) || step;
  const current = Number(orderPrice.value) || 0;
  const next = Math.max(minP, current + direction * step);
  userEditedLimitPrice = true;
  orderPrice.value = parseFloat(next.toFixed(priceDecimals.value));
}

function stepAmount(direction: number) {
  const current = Number(orderAmount.value) || 0;
  const rawNext = Math.max(0, current + direction);
  if (rawNext <= 0) {
    orderAmount.value = '';
    return;
  }
  orderAmount.value = isTwoHopPair.value
    ? parseFloat(rawNext.toFixed(6))
    : Math.max(1, Math.round(rawNext));
}

const mobileDisplayedAsks = computed(() => {
  return asks.value.slice(0, 6).reverse();
});

const mobileDisplayedBids = computed(() => {
  return bids.value.slice(0, 6);
});

function checkMobile() {
  if (typeof window !== 'undefined') {
    const wasMobile = isMobile.value;
    const nowMobile = window.innerWidth <= 768;
    if (wasMobile !== nowMobile) {
      isMobile.value = nowMobile;
      nextTick(() => {
        initTradingViewChart();
      });
    }
  }
}

// Selected Wallet Account vs Canonical Main Owner Account
// If the user enters the CLOB while a Trading Account (e.g. Trading (primary)) is selected,
// automatically resolve its linked Main Account in the same wallet so both behave identically.
const discoveredOwnerAddress = ref<string>('');
const discoveredOwnerPublicKey = ref<string>('');

const selectedWalletAccount = computed(() => {
  const wallet = walletState.currentLoggedInWallet;
  if (!wallet) return null;
  if (typeof wallet.selectDefaultAccount === 'function') {
    const def = wallet.selectDefaultAccount();
    if (def) return def;
  }
  return wallet.accounts?.[0] || null;
});

function normalizeAddrStr(addr?: string | null): string {
  return String(addr || '').replace(/[- ]/g, '').toUpperCase();
}

const activeAccount = computed(() => {
  const sel: any = selectedWalletAccount.value;
  if (!sel) return null;
  const wallet = walletState.currentLoggedInWallet;
  const accounts: any[] = wallet?.accounts || [];

  const linkedMain = normalizeAddrStr(sel.linkedMainAddress);
  if (linkedMain) {
    const found = accounts.find((a) => normalizeAddrStr(a?.address) === linkedMain);
    if (found) return found;
  }

  const discAddr = normalizeAddrStr(discoveredOwnerAddress.value);
  const discPub = String(discoveredOwnerPublicKey.value || '').toUpperCase();
  if (discAddr || discPub) {
    const found = accounts.find(
      (a) =>
        (discAddr && normalizeAddrStr(a?.address) === discAddr) ||
        (discPub && String(a?.publicKey || '').toUpperCase() === discPub)
    );
    if (found) return found;
  }

  return sel;
});

watch(
  () => [selectedWalletAccount.value?.publicKey, selectedWalletAccount.value?.address],
  () => {
    discoveredOwnerAddress.value = '';
    discoveredOwnerPublicKey.value = '';
  }
);

// Purge obsolete global localStorage cache from previous revisions
try {
  ['clob_sim_xpx', 'clob_sim_usdt', 'clob_sim_bnb', 'clob_locked_xpx', 'clob_locked_usdt', 'clob_locked_bnb'].forEach(k => localStorage.removeItem(k));
} catch (_) {}

// Live On-chain Main Wallet Balances (100% Non-Custodial Native L1 DEX)
const onChainXpx = ref<number>(0);
const onChainUsdt = ref<number>(0);
const onChainBnb = ref<number>(0);
const isOnChainFetched = ref<boolean>(false);

const totalAvailableXpx = computed(() => {
  return Math.floor(Math.max(0, onChainXpx.value - 1)); // Whole XPX; reserve 1 XPX for L1 network gas
});

const totalAvailableUsdt = computed(() => {
  return Math.floor(Math.max(0, onChainUsdt.value) * 1_000_000) / 1_000_000;
});

const totalAvailableBnb = computed(() => {
  return Math.floor(Math.max(0, onChainBnb.value) * 1_000_000) / 1_000_000;
});

// Pillar 3: Gasless "0-XPX" First-Trade Eligibility (User holds < 1 XPX and is Buying XPX with USDT/BNB when sponsor is active)
const isGaslessEligible = computed(() => {
  return Boolean(
    gaslessSponsorEnabled.value &&
    activeAccount.value &&
    isOnChainFetched.value &&
    !isTwoHopPair.value &&
    orderSide.value === 'buy' &&
    onChainXpx.value < 1
  );
});

// Total tradeable spending check across entire unified balance
const isInsufficientTotalBalance = computed(() => {
  if (!activeAccount.value) return false;
  const amt = Number(orderAmount.value);
  if (!amt || isNaN(amt) || amt <= 0) return false;
  if (orderSide.value === 'buy') {
    const requiredQuote = amt * effectiveOrderPrice.value;
    const availTotalQuote = isBnbPair.value ? totalAvailableBnb.value : totalAvailableUsdt.value;
    return requiredQuote > availTotalQuote;
  } else {
    const availBase = isTwoHopPair.value ? totalAvailableBnb.value : totalAvailableXpx.value;
    return amt > availBase;
  }
});

async function fetchOnChainBalances() {
  if (!activeAccount.value?.address) return;
  const rawAddr = activeAccount.value.address.replace(/[- ]/g, '').toUpperCase();
  const reqId = ++balanceFetchSeq;
  const isStale = () =>
    reqId !== balanceFetchSeq ||
    (activeAccount.value?.address || '').replace(/[- ]/g, '').toUpperCase() !== rawAddr;

  // 1. Primary: High-speed zero-CORS failover endpoint from CLOB gateway
  if (clobApiBase.value) {
    try {
      const res = await fetch(`${clobApiBase.value}/api/clob/account/onchain-balance?address=${rawAddr}`);
      if (isStale()) return;
      if (res.ok) {
        const data = await res.json();
        if (isStale()) return;
        if (data.ok && data.balances) {
          onChainXpx.value = Number(data.balances.xpx || 0);
          onChainUsdt.value = Number(data.balances.usdt || 0);
          onChainBnb.value = Number(data.balances.bnb || 0);
          isOnChainFetched.value = true;
          if (activeAccount.value && onChainXpx.value > 0) {
            (activeAccount.value as any).balance = onChainXpx.value;
          }
          return;
        }
      }
    } catch (_) {}
  }

  // 2. Direct fallback to Sirius Testnet 2 / Mainnet REST Node
  try {
    let nodeEndpoint = networkState.selectedAPIEndpoint || (getActiveNetworkId() === 184 ? 'https://arcturus.xpxsirius.io' : 'api-2.testnet2.xpxsirius.io');
    if (getActiveNetworkId() === 184 && (!networkState.selectedAPIEndpoint || networkState.selectedAPIEndpoint.includes('testnet'))) {
      nodeEndpoint = 'https://betelgeuse.xpxsirius.io';
    }
    if (!nodeEndpoint.startsWith('http://') && !nodeEndpoint.startsWith('https://')) {
      const proto = window.location.protocol === 'https:' ? 'https' : 'http';
      nodeEndpoint = `${proto}://${nodeEndpoint}`;
    }
    nodeEndpoint = nodeEndpoint.replace(/\/+$/, '');
    if (nodeEndpoint.startsWith('https://') && nodeEndpoint.endsWith(':3000')) {
      nodeEndpoint = nodeEndpoint.replace(':3000', '');
    }

    const res = await fetch(`${nodeEndpoint}/account/${rawAddr}`);
    if (isStale()) return;
    if (res.ok) {
      const data = await res.json();
      if (isStale()) return;
      const mosaics = data.account?.mosaics || [];
      const activeNetId = getActiveNetworkId();
      const isMainnet = activeNetId === 184;
      const env = (typeof import.meta !== 'undefined' && (import.meta as any).env) || {};
      const useSynced = runtimeMosaicsNetworkId.value === activeNetId;
      const xpxHex = (useSynced && runtimeXpxMosaicId.value)
        || (isMainnet ? '402B2F579FAEBC59' : '13BFC518E40549D7');
      const usdtHex = (useSynced && runtimeUsdtMosaicId.value)
        || (isMainnet ? String(env.VITE_SIRIUS_MAINNET_USDT_MOSAIC_ID || '').trim().toUpperCase() : '4430AEFEF7E15D0C');
      const bnbHex = (useSynced && runtimeBnbMosaicId.value)
        || (isMainnet ? String(env.VITE_SIRIUS_MAINNET_BNB_MOSAIC_ID || '').trim().toUpperCase() : '3CC1D3CE7447B6F9');

      let foundXpx = 0;
      let foundUsdt = 0;
      let foundBnb = 0;

      for (const m of mosaics) {
        let idHex = '';
        if (Array.isArray(m.id) && m.id.length === 2) {
          const low = (m.id[0] >>> 0).toString(16).padStart(8, '0');
          const high = (m.id[1] >>> 0).toString(16).padStart(8, '0');
          idHex = (high + low).toUpperCase();
        } else if (typeof m.id === 'string') {
          idHex = m.id.toUpperCase().replace(/^0X/, '');
        }

        let amountAtomic = BigInt(0);
        if (Array.isArray(m.amount) && m.amount.length === 2) {
          amountAtomic = (BigInt(m.amount[1] >>> 0) << BigInt(32)) | BigInt(m.amount[0] >>> 0);
        } else if (typeof m.amount === 'string' && /^\d+$/.test(m.amount)) {
          amountAtomic = BigInt(m.amount);
        } else {
          const n = Math.max(0, Math.trunc(Number(m.amount || 0)));
          amountAtomic = Number.isFinite(n) ? BigInt(n) : BigInt(0);
        }

        const amt = Number(amountAtomic) / 1_000_000;
        if (xpxHex && idHex === xpxHex) foundXpx = amt;
        else if (usdtHex && idHex === usdtHex) foundUsdt = amt;
        else if (bnbHex && idHex === bnbHex) foundBnb = amt;
      }

      onChainXpx.value = foundXpx;
      onChainUsdt.value = foundUsdt;
      onChainBnb.value = foundBnb;
      isOnChainFetched.value = true;
      if (activeAccount.value) {
        (activeAccount.value as any).balance = onChainXpx.value;
      }
    }
  } catch (err) {
    console.warn('Failed to fetch on-chain account balances:', err);
  }
}

watch(
  () => [activeAccount.value?.publicKey, activeAccount.value?.address],
  ([newKey, newAddr], prev) => {
    if (newKey || newAddr) {
      isOnChainFetched.value = false;
      if (activeAccount.value?.balance !== undefined && Number((activeAccount.value as any).balance) > 0) {
        onChainXpx.value = Number((activeAccount.value as any).balance);
      } else {
        onChainXpx.value = 0;
      }
      onChainUsdt.value = 0;
      onChainBnb.value = 0;
      // Avoid duplicate initial fetches during setup() — onMounted() executes initial syncFromNode() cleanly
      if (prev !== undefined) {
        loadPendingL1Txs();
        fetchOnChainBalances();
        syncFromNode();
      }
    }
  },
  { immediate: true }
);

function switchPair(pair: 'XPX/USDT' | 'XPX/BNB' | 'BNB/USDT') {
  if (selectedPair.value === pair) return;
  syncGeneration++;
  candleFetchSeq++;
  userEditedLimitPrice = false;
  initialMidSyncedForPair = false;
  selectedPair.value = pair;
  change24h.value = 0;
  bids.value = [];
  asks.value = [];
  trades.value = [];
  myOpenOrders.value = [];
  lastDepthSig = '';
  lastTradesSig = '';
  lastOpenOrdersSig = '';
  if (pair === 'BNB/USDT') {
    const bnbUsdtSpot =
      bftOracle.value?.prices?.bnb_usdt ||
      ((pancakeOracle.value?.priceUsdt && pancakeOracle.value?.priceBnb)
        ? pancakeOracle.value.priceUsdt / pancakeOracle.value.priceBnb
        : 575.0);
    currentPrice.value = bnbUsdtSpot;
    orderPrice.value = parseFloat(bnbUsdtSpot.toFixed(2));
    high24h.value = bnbUsdtSpot * 1.03;
    low24h.value = bnbUsdtSpot * 0.97;
    orderType.value = 'Market';
    candleData['1m'] = createSeedCandles(120, 1, bnbUsdtSpot);
    candleData['5m'] = createSeedCandles(100, 5, bnbUsdtSpot);
    candleData['15m'] = createSeedCandles(96, 15, bnbUsdtSpot);
    candleData['1h'] = createSeedCandles(72, 60, bnbUsdtSpot);
  } else if (pair === 'XPX/BNB') {
    const bnbSpot = pancakeOracle.value?.priceBnb || 0.00000014;
    currentPrice.value = bnbSpot;
    orderPrice.value = bnbSpot;
    high24h.value = bnbSpot * 1.05;
    low24h.value = bnbSpot * 0.95;
    candleData['1m'] = createSeedCandles(120, 1, bnbSpot);
    candleData['5m'] = createSeedCandles(100, 5, bnbSpot);
    candleData['15m'] = createSeedCandles(96, 15, bnbSpot);
    candleData['1h'] = createSeedCandles(72, 60, bnbSpot);
  } else {
    const usdtSpot = pancakeOracle.value?.priceUsdt || 0.000076;
    currentPrice.value = usdtSpot;
    orderPrice.value = usdtSpot;
    high24h.value = usdtSpot * 1.05;
    low24h.value = usdtSpot * 0.95;
    candleData['1m'] = createSeedCandles(120, 1, usdtSpot);
    candleData['5m'] = createSeedCandles(100, 5, usdtSpot);
    candleData['15m'] = createSeedCandles(96, 15, usdtSpot);
    candleData['1h'] = createSeedCandles(72, 60, usdtSpot);
  }
  renderChart();
  syncFromNode();
}

function handleApiError(res: Response, data: any, defaultTitle = 'Request Failed') {
  if (res.status === 429) {
    showToast('Too Many Requests', data?.error || 'Please wait a moment before trying again.', 'warning', 6000);
    return;
  }
  const errMsg = data?.error || 'Something went wrong. Please try again.';
  if (errMsg.includes('Circuit Breaker') || errMsg.includes('CIRCUIT BREAKER')) {
    showToast('Trading Paused', errMsg, 'error', 8000);
    return;
  }
  showToast(defaultTitle, errMsg, 'error', 6000);
}

// Initial Order Book State
const asks = ref<OrderBookEntry[]>([]);
const bids = ref<OrderBookEntry[]>([]);
const trades = ref<TradeEntry[]>([]);
const myOpenOrders = ref<OpenOrder[]>([]);

// Computed Spread
const spread = computed(() => {
  const bestBid = bids.value.length ? bids.value[0].price : 0;
  const bestAsk = asks.value.length ? asks.value[0].price : 0;
  return Math.max(0, bestAsk - bestBid);
});

const spreadPct = computed(() => {
  const bestAsk = asks.value.length ? asks.value[0].price : 0;
  return bestAsk > 0 ? ((spread.value / bestAsk) * 100).toFixed(2) : '0.00';
});


const isBookCrossed = computed(() => {
  return bids.value.length > 0 && asks.value.length > 0 && bids.value[0].price >= asks.value[0].price;
});

const hasTwoSidedBook = computed(() => bids.value.length > 0 && asks.value.length > 0);
const hasAnyBookLiquidity = computed(() => bids.value.length > 0 || asks.value.length > 0);
const hasConfirmedTrades = computed(() => trades.value.length > 0);

const bestBidPrice = computed(() => {
  return bids.value.length ? bids.value[0].price : currentPrice.value;
});

const bestAskPrice = computed(() => {
  return asks.value.length ? asks.value[0].price : currentPrice.value;
});

const orderBookMidPrice = computed(() => {
  if (bids.value.length > 0 && asks.value.length > 0) {
    return (bids.value[0].price + asks.value[0].price) / 2;
  }
  if (bids.value.length > 0) return bids.value[0].price;
  if (asks.value.length > 0) return asks.value[0].price;
  return currentPrice.value;
});

const effectiveOrderPrice = computed(() => {
  const minTick = isTwoHopPair.value ? 0.01 : (isBnbPair.value ? 0.0000000001 : 0.000001);
  if (orderType.value === 'Market') {
    const basePrice = orderSide.value === 'buy' ? bestAskPrice.value : bestBidPrice.value;
    return orderSide.value === 'buy' ? basePrice * 1.05 : Math.max(minTick, basePrice * 0.95);
  }
  const lp = Number(orderPrice.value);
  if (Number.isFinite(lp) && lp > 0) return lp;
  if (isTwoHopPair.value) return bftOracle.value?.markPrice || 575.0;
  return isBnbPair.value ? (pancakeOracle.value?.priceBnb || 0.00000014) : (pancakeOracle.value?.priceUsdt || 0.000076);
});

const tickGroupMultiplier = ref<number>(1);
const tickGroupOptions = computed(() => {
  const baseTick = isTwoHopPair.value ? 0.1 : (isBnbPair.value ? 0.0000000001 : 0.000001);
  const dec = isTwoHopPair.value ? 2 : (isBnbPair.value ? 10 : 6);
  return [1, 5, 10, 50].map((mult) => ({
    mult,
    label: (baseTick * mult).toFixed(dec),
  }));
});

const flashingAskPrices = ref<Set<string>>(new Set());
const flashingBidPrices = ref<Set<string>>(new Set());
let prevAskDepthMap = new Map<string, number>();
let prevBidDepthMap = new Map<string, number>();
let flashClearTimer: any = null;

function triggerDepthFlash(newAsks: OrderBookEntry[], newBids: OrderBookEntry[]) {
  const nextAskFlash = new Set<string>();
  const nextBidFlash = new Set<string>();
  const nextAskMap = new Map<string, number>();
  const nextBidMap = new Map<string, number>();
  const dec = priceDecimals.value;

  for (const a of newAsks) {
    const k = a.price.toFixed(dec);
    nextAskMap.set(k, a.amount);
    if (prevAskDepthMap.size > 0 && prevAskDepthMap.get(k) !== a.amount) {
      nextAskFlash.add(k);
    }
  }
  for (const b of newBids) {
    const k = b.price.toFixed(dec);
    nextBidMap.set(k, b.amount);
    if (prevBidDepthMap.size > 0 && prevBidDepthMap.get(k) !== b.amount) {
      nextBidFlash.add(k);
    }
  }
  prevAskDepthMap = nextAskMap;
  prevBidDepthMap = nextBidMap;

  if (nextAskFlash.size > 0 || nextBidFlash.size > 0) {
    flashingAskPrices.value = nextAskFlash;
    flashingBidPrices.value = nextBidFlash;
    if (flashClearTimer) clearTimeout(flashClearTimer);
    flashClearTimer = setTimeout(() => {
      flashingAskPrices.value = new Set();
      flashingBidPrices.value = new Set();
    }, 450);
  }
}

function groupOrderBookRows(rows: OrderBookEntry[], side: 'ask' | 'bid'): OrderBookEntry[] {
  const mult = tickGroupMultiplier.value;
  if (mult <= 1 || rows.length === 0) return rows;
  const baseTick = isTwoHopPair.value ? 0.1 : (isBnbPair.value ? 0.0000000001 : 0.000001);
  const dec = isTwoHopPair.value ? 2 : (isBnbPair.value ? 10 : 6);
  const step = baseTick * mult;
  const buckets = new Map<string, OrderBookEntry>();
  for (const r of rows) {
    if (!Number.isFinite(r.price) || r.price <= 0) continue;
    const rawBucketIdx = side === 'ask' ? Math.ceil(r.price / step - 1e-12) : Math.floor(r.price / step + 1e-12);
    const bucketIdx = Math.max(1, rawBucketIdx);
    const bucketPrice = Number((bucketIdx * step).toFixed(dec));
    const key = bucketPrice.toFixed(dec);
    const existing = buckets.get(key);
    if (existing) {
      const nextAmt = existing.amount + r.amount;
      buckets.set(key, {
        ...existing,
        amount: nextAmt,
        total: bucketPrice * nextAmt,
      });
    } else {
      buckets.set(key, {
        ...r,
        price: bucketPrice,
        total: bucketPrice * r.amount,
      });
    }
  }
  const list = Array.from(buckets.values());
  list.sort((a, b) => (side === 'ask' ? a.price - b.price : b.price - a.price));
  return list;
}

const maxAskDepth = computed(() => {
  const vals = displayedAsks.value.map(a => Number(a.amount) || 0).filter(v => Number.isFinite(v) && v > 0);
  return vals.length > 0 ? Math.max(...vals, 1) : 1;
});
const maxBidDepth = computed(() => {
  const vals = displayedBids.value.map(b => Number(b.amount) || 0).filter(v => Number.isFinite(v) && v > 0);
  return vals.length > 0 ? Math.max(...vals, 1) : 1;
});

// 14 rows per side; fills the vertical height symmetrically with the right-side order entry panel
const displayedAsks = computed(() => {
  return groupOrderBookRows(asks.value, 'ask').slice(0, 14).reverse();
});

const displayedBids = computed(() => {
  return groupOrderBookRows(bids.value, 'bid').slice(0, 14);
});

// Dynamic Order Book Depth Ratio (Dribbble pill style: 49.1% Bid vs 50.9% Ask)
const bidRatioPercent = computed(() => {
  const bidVol = bids.value.slice(0, 15).reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  const askVol = asks.value.slice(0, 15).reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
  const total = bidVol + askVol;
  if (!total) return 50.0;
  return Math.min(92, Math.max(8, Number(((bidVol / total) * 100).toFixed(1))));
});

const askRatioPercent = computed(() => {
  return Number((100 - bidRatioPercent.value).toFixed(1));
});




// Safe Max Trade Amount Display (Avoids division by zero, NaN, or rounding above available balance)
const maxOrderAmountDisplay = computed(() => {
  if (orderSide.value === 'buy') {
    const effPrice = effectiveOrderPrice.value;
    if (!Number.isFinite(effPrice) || effPrice <= 0) return '0';
    const availQuote = isBnbPair.value ? totalAvailableBnb.value : totalAvailableUsdt.value;
    if (!Number.isFinite(availQuote) || availQuote <= 0) return '0';
    if (isTwoHopPair.value) {
      const floored = Math.floor((availQuote / effPrice) * 10000) / 10000;
      return floored.toFixed(4);
    }
    return Math.floor(availQuote / effPrice).toLocaleString();
  } else {
    if (isTwoHopPair.value) {
      return (Number.isFinite(totalAvailableBnb.value) ? totalAvailableBnb.value : 0).toFixed(4);
    }
    return (Number.isFinite(totalAvailableXpx.value) ? totalAvailableXpx.value : 0).toLocaleString();
  }
});

// Estimated Fee Display (Always rounded UP to whole integer XPX)
const estimatedFeeDisplay = computed(() => {
  if (isGaslessEligible.value) {
    return `~${roundUpWholeXpx(1)} XPX (covered from trade)`;
  }
  return `~${roundUpWholeXpx(isTwoHopPair.value ? 0.45 : 0.28)} XPX network fee`;
});

// User's own executed fills from trade stream
const myTrades = computed(() => {
  if (!activeAccount.value?.publicKey) return [];
  const myKey = activeAccount.value.publicKey.trim().toUpperCase();
  return trades.value
    .filter(t => t.maker_pubkey === myKey || t.taker_pubkey === myKey)
    .map(t => {
      let userSide = t.side;
      if (t.maker_pubkey === myKey && t.taker_pubkey !== myKey) {
        userSide = t.takerSide === 'buy' ? 'sell' : 'buy';
      } else if (t.taker_pubkey === myKey) {
        userSide = t.takerSide || t.side;
      }
      return {
        ...t,
        side: userSide,
      };
    });
});

// ============================================================================
// Live Sirius L1 Blockchain Confirmation Tracker & Real-Time Block Countdown
// ============================================================================
const pendingL1Txs = ref<PendingL1Tx[]>([]);
const countdownNowMs = ref<number>(Date.now());
let countdownTickTimer: any = null;
let pendingTxPollTimer: any = null;
let pendingTxPollInFlight = false;
let pendingTxPollQueued = false;

function getPendingTxStorageKey(): string {
  const rawAddr = (activeAccount.value?.address || '').replace(/[- ]/g, '').toUpperCase();
  return rawAddr ? `_sirius_l1_pending_txs_${rawAddr}` : '';
}

function persistPendingL1Txs() {
  const key = getPendingTxStorageKey();
  if (!key) return;
  try {
    const now = Date.now();
    const pruned = pendingL1Txs.value.filter((tx) => {
      if (tx.stage === 'confirmed' || tx.stage === 'failed') {
        return now - (tx.confirmedAtMs || tx.createdAtMs) < 5 * 60 * 1000;
      }
      return now - tx.createdAtMs < 10 * 60 * 1000;
    });
    sessionStorage.setItem(key, JSON.stringify(pruned.slice(0, 25)));
  } catch (_) {}
}

function loadPendingL1Txs() {
  const key = getPendingTxStorageKey();
  if (!key) {
    pendingL1Txs.value = [];
    stopPendingTxTimers();
    return;
  }
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) {
      pendingL1Txs.value = [];
      stopPendingTxTimers();
      return;
    }
    const parsed = JSON.parse(raw);
    const now = Date.now();
    pendingL1Txs.value = (Array.isArray(parsed) ? parsed : []).filter((tx: any) => {
      if (!tx || !tx.txHash) return false;
      if (tx.stage === 'confirmed' || tx.stage === 'failed') {
        return now - Number(tx.confirmedAtMs || tx.createdAtMs || 0) < 5 * 60 * 1000;
      }
      return now - Number(tx.createdAtMs || 0) < 10 * 60 * 1000;
    });
    ensurePendingTxTimers();
  } catch (_) {
    pendingL1Txs.value = [];
  }
}

function hasActiveUnconfirmedTxs(): boolean {
  return pendingL1Txs.value.some((tx) => tx.stage === 'broadcasting' || tx.stage === 'unconfirmed');
}

function stopPendingTxTimers() {
  if (countdownTickTimer) {
    clearInterval(countdownTickTimer);
    countdownTickTimer = null;
  }
  if (pendingTxPollTimer) {
    clearInterval(pendingTxPollTimer);
    pendingTxPollTimer = null;
  }
}

function ensurePendingTxTimers() {
  if (!hasActiveUnconfirmedTxs()) {
    stopPendingTxTimers();
    return;
  }
  if (!countdownTickTimer) {
    countdownNowMs.value = Date.now();
    countdownTickTimer = setInterval(() => {
      countdownNowMs.value = Date.now();
      if (!hasActiveUnconfirmedTxs()) {
        stopPendingTxTimers();
      }
    }, 1000);
  }
  if (!pendingTxPollTimer) {
    pendingTxPollTimer = setInterval(() => {
      pollPendingL1Txs().catch(() => {});
    }, 2500);
  }
}

function registerPendingL1Tx(params: {
  txHash: string;
  pair: string;
  kind: 'limit' | 'market' | 'hybrid' | 'cancel';
  side: 'buy' | 'sell';
  price: number;
  amount: number;
  filledAmount?: number;
  restingAmount?: number;
  chainTiming?: L1ChainTiming | null;
}) {
  const hash = String(params.txHash || '').trim().toUpperCase();
  if (!hash) return;
  const now = Date.now();
  const timing = params.chainTiming || null;
  const avgSec = timing && Number(timing.avgBlockTimeSec) > 0 ? Number(timing.avgBlockTimeSec) : 15;
  const nextSec = timing && Number(timing.nextBlockInSec) > 0 ? Number(timing.nextBlockInSec) : Math.ceil(avgSec);
  const estAtMs = timing && Number(timing.estimatedConfirmAtMs) > now
    ? Number(timing.estimatedConfirmAtMs)
    : now + nextSec * 1000;
  const entry: PendingL1Tx = {
    txHash: hash,
    pair: String(params.pair || 'xpx_usdt').toLowerCase(),
    kind: params.kind,
    side: params.side,
    price: Number(params.price || 0),
    amount: Number(params.amount || 0),
    filledAmount: params.filledAmount,
    restingAmount: params.restingAmount,
    createdAtMs: now,
    time: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
    stage: 'unconfirmed',
    statusText: 'Unconfirmed',
    confirmedHeight: null,
    targetBlockHeight: timing?.nextBlockHeight || null,
    estimatedConfirmAtMs: estAtMs,
    avgBlockTimeSec: avgSec,
    overtime: Boolean(timing?.overtime),
  };

  pendingL1Txs.value = [entry, ...pendingL1Txs.value.filter((t) => t.txHash !== hash)].slice(0, 25);
  countdownNowMs.value = now;
  persistPendingL1Txs();
  ensurePendingTxTimers();
  setTimeout(() => {
    pollPendingL1Txs().catch(() => {});
  }, 1500);
}

function dismissPendingL1Tx(txHash: string) {
  const clean = String(txHash || '').toUpperCase();
  pendingL1Txs.value = pendingL1Txs.value.filter((t) => t.txHash !== clean);
  persistPendingL1Txs();
  if (!hasActiveUnconfirmedTxs()) stopPendingTxTimers();
}

async function pollPendingL1Txs() {
  if (!clobApiBase.value) return;
  if (pendingTxPollInFlight) {
    pendingTxPollQueued = true;
    return;
  }
  const active = pendingL1Txs.value.filter((t) => t.stage === 'broadcasting' || t.stage === 'unconfirmed');
  if (active.length === 0) {
    if (!hasActiveUnconfirmedTxs()) stopPendingTxTimers();
    return;
  }
  pendingTxPollInFlight = true;
  pendingTxPollQueued = false;
  let anyConfirmed = false;
  try {
    await Promise.all(
      active.map(async (tx) => {
        try {
          const res = await fetchL1TransactionStatus(clobApiBase.value, tx.txHash, tx.pair);
          if (!res || !res.ok) return;
          const now = Date.now();
          if (res.stage === 'confirmed') {
            tx.stage = 'confirmed';
            tx.confirmedHeight = res.height;
            tx.confirmedAtMs = now;
            tx.statusText = res.status || 'Confirmed';
            tx.overtime = false;
            anyConfirmed = true;
            const kindLabel =
              tx.kind === 'cancel'
                ? 'Order Cancelled'
                : tx.kind === 'limit'
                  ? 'Limit Order Confirmed'
                  : 'Trade Confirmed';
            const blkTag = res.height ? ` (Block #${res.height.toLocaleString()})` : '';
            showToast(kindLabel, `Confirmed on-chain${blkTag}.`, 'success', 6000, tx.txHash);
          } else if (res.stage === 'failed') {
            tx.stage = 'failed';
            tx.confirmedAtMs = now;
            tx.statusText = res.status || 'Failed';
            tx.overtime = false;
            showToast('Transaction Failed', `${res.status || 'The transaction was rejected.'}`, 'error', 7000, tx.txHash);
          } else {
            tx.stage = res.stage || 'unconfirmed';
            tx.statusText = res.status || 'Unconfirmed';
            if (res.avgBlockTimeSec && res.avgBlockTimeSec > 0) {
              tx.avgBlockTimeSec = res.avgBlockTimeSec;
            }
            const prevTarget = tx.targetBlockHeight;
            if (res.targetBlockHeight) {
              tx.targetBlockHeight = res.targetBlockHeight;
            }
            tx.overtime = Boolean(res.overtime);
            const serverSec = Number(res.estimatedSecondsRemaining || 0);
            if (serverSec > 0) {
              const serverEstAt = now + serverSec * 1000;
              const driftMs = Math.abs(serverEstAt - tx.estimatedConfirmAtMs);
              // Re-anchor cleanly whenever a new block starts or local countdown drifts >= 2s
              if (prevTarget !== tx.targetBlockHeight || driftMs >= 2000 || tx.estimatedConfirmAtMs <= now) {
                tx.estimatedConfirmAtMs = serverEstAt;
              }
            }
          }
        } catch (_) {}
      })
    );
    persistPendingL1Txs();
    if (anyConfirmed) {
      syncFromNode().catch(() => {});
      setTimeout(() => {
        syncFromNode().catch(() => {});
      }, 1500);
    }
    if (!hasActiveUnconfirmedTxs()) {
      stopPendingTxTimers();
    }
  } finally {
    pendingTxPollInFlight = false;
    if (pendingTxPollQueued && hasActiveUnconfirmedTxs()) {
      pendingTxPollQueued = false;
      pollPendingL1Txs().catch(() => {});
    }
  }
}

function getTxRemainingSec(tx: PendingL1Tx): number {
  if (tx.stage === 'confirmed' || tx.stage === 'failed') return 0;
  return Math.max(0, Math.ceil((tx.estimatedConfirmAtMs - countdownNowMs.value) / 1000));
}

function formatTxCountdown(tx: PendingL1Tx): string {
  if (tx.stage === 'confirmed') {
    return 'Confirmed';
  }
  if (tx.stage === 'failed') {
    return 'Failed';
  }
  const sec = getTxRemainingSec(tx);
  const prefix = tx.kind === 'cancel' ? 'Cancelling' : 'Confirming';
  if (sec > 0 && !tx.overtime) {
    return `${prefix} · ~${sec}s`;
  }
  const elapsedSec = Math.max(1, Math.floor((countdownNowMs.value - (tx.createdAtMs || countdownNowMs.value)) / 1000));
  return `${prefix} · ${elapsedSec}s`;
}

function formatTxTooltip(tx: PendingL1Tx): string {
  const shortHash = tx.txHash ? `${tx.txHash.slice(0, 8)}…${tx.txHash.slice(-6)}` : '';
  if (tx.stage === 'confirmed') {
    return `Confirmed${tx.confirmedHeight ? ` in Block #${tx.confirmedHeight.toLocaleString()}` : ''} • ${shortHash}`;
  }
  if (tx.stage === 'failed') {
    return `Failed: ${tx.statusText} • ${shortHash}`;
  }
  return `Estimated confirmation ~${tx.avgBlockTimeSec || 15}s • ${shortHash}`;
}

function shortTxHash(hash?: string | null): string {
  if (!hash) return '';
  return `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}

// Unified Open Orders list: live unconfirmed/confirming limit orders + confirmed resting L1 orders (zero duplication)
const displayedOpenOrders = computed<OpenOrder[]>(() => {
  const activePairParam = (selectedPair.value || 'XPX/USDT').toLowerCase().replace('/', '_');
  const now = countdownNowMs.value;

  const activeCancelsBySide = new Map<'Buy' | 'Sell', PendingL1Tx>();
  for (const tx of pendingL1Txs.value) {
    if (tx.pair === activePairParam && tx.kind === 'cancel' && (tx.stage === 'broadcasting' || tx.stage === 'unconfirmed')) {
      const sideKey: 'Buy' | 'Sell' = tx.side === 'sell' ? 'Sell' : 'Buy';
      if (!activeCancelsBySide.has(sideKey)) activeCancelsBySide.set(sideKey, tx);
    }
  }

  const confirmedOrders: OpenOrder[] = myOpenOrders.value.map((ord) => {
    const cancelTx = activeCancelsBySide.get(ord.side) || null;
    // Match most recent confirmed limit tx on this side to surface its block height badge
    const recentConfirm = pendingL1Txs.value.find(
      (tx) =>
        tx.pair === activePairParam &&
        (tx.kind === 'limit' || tx.kind === 'hybrid') &&
        tx.stage === 'confirmed' &&
        (tx.side === 'sell' ? 'Sell' : 'Buy') === ord.side
    );
    return {
      ...ord,
      cancelTx,
      txHash: recentConfirm?.txHash || ord.txHash,
      confirmedHeight: recentConfirm?.confirmedHeight || null,
    };
  });

  const confirmedSides = new Set(confirmedOrders.map((o) => o.side));
  const pendingRows: OpenOrder[] = [];

  for (const tx of pendingL1Txs.value) {
    if (tx.pair !== activePairParam) continue;
    if (tx.kind !== 'limit' && tx.kind !== 'hybrid') continue;
    const restingAmt = tx.kind === 'hybrid' ? Number(tx.restingAmount || 0) : Number(tx.amount || 0);
    if (!(restingAmt > 0)) continue;
    const sideLabel: 'Buy' | 'Sell' = tx.side === 'sell' ? 'Sell' : 'Buy';

    if (tx.stage === 'confirmed') {
      // Once the confirmed resting order appears in myOpenOrders (or >12s elapsed), hand off seamlessly
      if (confirmedSides.has(sideLabel)) continue;
      if (now - Number(tx.confirmedAtMs || tx.createdAtMs) > 12000) continue;
    }

    pendingRows.push({
      id: `tx-${tx.txHash.slice(0, 8)}`,
      pair: activePairParam,
      type: 'Limit',
      side: sideLabel,
      price: tx.price,
      amount: restingAmt,
      filled: tx.kind === 'hybrid' && tx.filledAmount && tx.amount
        ? `${Math.min(99, Math.round((tx.filledAmount / tx.amount) * 100))}%`
        : '0%',
      status: formatTxCountdown(tx),
      txHash: tx.txHash,
      pendingTx: tx,
      confirmedHeight: tx.confirmedHeight,
    });
  }

  return [...pendingRows, ...confirmedOrders];
});

const L1_SINGLE_OFFER_TOOLTIP =
  'Sirius L1 supports 1 active Buy and 1 active Sell limit order per pair per wallet (0% maker fee). Submitting a new limit order on the same side updates your open order. Need multiple price levels? Use a second account in your wallet.';

const showOpenOrdersInfo = ref(false);
function toggleOpenOrdersInfo() {
  showOpenOrdersInfo.value = !showOpenOrdersInfo.value;
  if (showOpenOrdersInfo.value) {
    activeTab.value = 'orders';
  }
}

const existingSameSideLimitOrder = computed<OpenOrder | null>(() => {
  if (orderType.value !== 'Limit' || isTwoHopPair.value || !activeAccount.value) return null;
  const activePairParam = (selectedPair.value || 'XPX/USDT').toLowerCase().replace('/', '_');
  const targetSide: 'Buy' | 'Sell' = orderSide.value === 'sell' ? 'Sell' : 'Buy';
  return (
    displayedOpenOrders.value.find(
      (o) =>
        String(o.pair || activePairParam).toLowerCase() === activePairParam &&
        o.side === targetSide &&
        !String(o.status || '').toLowerCase().includes('cancel')
    ) || null
  );
});

interface DisplayedMyTrade extends TradeEntry {
  pendingTx?: PendingL1Tx | null;
}

// Unified My Trades list: immediate unconfirmed Market/Crossing trades with live countdown + confirmed L1 trades (deduplicated by txHash)
const displayedMyTrades = computed<DisplayedMyTrade[]>(() => {
  const activePairParam = (selectedPair.value || 'XPX/USDT').toLowerCase().replace('/', '_');
  const confirmedHashes = new Set<string>();
  const confirmedRows: DisplayedMyTrade[] = myTrades.value.map((t) => {
    const h = String(t.txHash || '').toUpperCase();
    if (h) confirmedHashes.add(h);
    return {
      ...t,
      pendingTx: null,
    };
  });

  const pendingRows: DisplayedMyTrade[] = [];
  for (const tx of pendingL1Txs.value) {
    if (tx.pair !== activePairParam) continue;
    if (tx.kind !== 'market' && tx.kind !== 'hybrid') continue;
    const tradeAmt = tx.kind === 'hybrid' ? Number(tx.filledAmount || 0) : Number(tx.amount || 0);
    if (!(tradeAmt > 0)) continue;
    // Once indexed on-chain trade with the exact same txHash arrives, deduplicate seamlessly!
    if (confirmedHashes.has(tx.txHash.toUpperCase())) continue;

    pendingRows.push({
      price: tx.price,
      amount: tradeAmt,
      side: tx.side,
      time: tx.time,
      txHash: tx.txHash,
      blockHeight: tx.confirmedHeight,
      pendingTx: tx,
    });
  }

  return [...pendingRows, ...confirmedRows];
});

function calcDepth(amount: number, maxDepth: number) {
  return Math.min(100, Math.round((amount / maxDepth) * 100));
}

function selectOrderType(t: 'Limit' | 'Market') {
  orderType.value = t;
  if (t === 'Limit') {
    userEditedLimitPrice = false;
    useMidPrice();
  }
}

function setOrderPrice(p: number | string | any) {
  const num = typeof p === 'number' ? p : parseFloat(String(p));
  if (Number.isFinite(num) && num > 0) {
    userEditedLimitPrice = true;
    orderPrice.value = parseFloat(num.toFixed(priceDecimals.value));
  }
}

function useMidPrice() {
  const spot = isTwoHopPair.value
    ? (bftOracle.value?.markPrice || currentPrice.value || 575.0)
    : (isBnbPair.value ? (pancakeOracle.value?.priceBnb || currentPrice.value || 0.00000014) : (pancakeOracle.value?.priceUsdt || currentPrice.value || 0.000076));
  const hasBid = bids.value.length > 0 && Number(bids.value[0].price) > 0;
  const hasAsk = asks.value.length > 0 && Number(asks.value[0].price) > 0;
  let target: number;
  if (isTwoHopPair.value) {
    // 2-hop BNB/USDT Limit is an instant price-capped swap (IOC), not a resting book order:
    // pre-fill Best Ask for Buy (Max Price) and Best Bid for Sell (Min Price) so it executes cleanly.
    if (orderSide.value === 'buy') {
      target = hasAsk ? Number(asks.value[0].price) : (hasBid ? Number(bids.value[0].price) : spot);
    } else {
      target = hasBid ? Number(bids.value[0].price) : (hasAsk ? Number(asks.value[0].price) : spot);
    }
  } else {
    target = hasBid && hasAsk
      ? (Number(bids.value[0].price) + Number(asks.value[0].price)) / 2
      : hasBid
        ? Number(bids.value[0].price)
        : hasAsk
          ? Number(asks.value[0].price)
          : spot;
  }
  if (Number.isFinite(target) && target > 0) {
    orderPrice.value = parseFloat(target.toFixed(priceDecimals.value));
  }
}

watch(orderSide, () => {
  if (isTwoHopPair.value && orderType.value === 'Limit') {
    userEditedLimitPrice = false;
    useMidPrice();
  }
});

function setAmountPct(pct: number) {
  const effectivePrice = effectiveOrderPrice.value || (isTwoHopPair.value ? (bftOracle.value?.markPrice || 575.0) : (isBnbPair.value ? (pancakeOracle.value?.priceBnb || 0.00000014) : (pancakeOracle.value?.priceUsdt || 0.000076)));
  if (!Number.isFinite(effectivePrice) || effectivePrice <= 0) return;
  if (orderSide.value === 'buy') {
    const availQuote = isBnbPair.value ? totalAvailableBnb.value : totalAvailableUsdt.value;
    if (!Number.isFinite(availQuote) || availQuote <= 0) {
      orderAmount.value = '';
      return;
    }
    const targetQuote = availQuote * (pct / 100);
    if (isTwoHopPair.value) {
      const flooredBnb = Math.floor((targetQuote / effectivePrice) * 1_000_000) / 1_000_000;
      orderAmount.value = flooredBnb >= 0.0001 ? flooredBnb : '';
    } else {
      const flooredXpx = Math.floor(targetQuote / effectivePrice);
      orderAmount.value = flooredXpx >= 1 ? flooredXpx : '';
    }
  } else {
    if (isTwoHopPair.value) {
      const availBnb = totalAvailableBnb.value;
      if (!Number.isFinite(availBnb) || availBnb <= 0) {
        orderAmount.value = '';
        return;
      }
      const flooredBnb = Math.floor((availBnb * (pct / 100)) * 1_000_000) / 1_000_000;
      orderAmount.value = flooredBnb >= 0.0001 ? flooredBnb : '';
    } else {
      const availXpx = totalAvailableXpx.value;
      if (!Number.isFinite(availXpx) || availXpx <= 0) {
        orderAmount.value = '';
        return;
      }
      const flooredXpx = Math.floor(availXpx * (pct / 100));
      orderAmount.value = flooredXpx >= 1 ? flooredXpx : '';
    }
  }
}

// Single in-memory holder (`memoryTradingSession`); reactive ref stores boolean unlock state only (zero key duplication)
const isTradingSessionUnlocked = ref<boolean>(false);
const walletPassword = ref<string>('');
const passwordError = ref<string>('');
const showPasswordModal = ref<boolean>(false);
const pendingAction = ref<string | null>(null);
const pendingOrderId = ref<number | string | null>(null);
let pendingUnlockResolve: ((unlocked: boolean) => void) | null = null;

// 20-minute Inactivity Session Timeout (1,200,000 ms) across all networks — kept strictly in memory (never in sessionStorage/localStorage)
const PASSWORD_EXPIRY_MS = DEFAULT_TRADING_SESSION_TIMEOUT_MS;
const memoryTradingSession = createMemoryTradingSession(PASSWORD_EXPIRY_MS);

function setTradingSessionKey(priv: string) {
  memoryTradingSession.setKey(priv, () => {
    lockTradingSession();
    showToast('Session Locked', 'Trading session locked after 20 minutes of inactivity.', 'info', 4000);
  });
  isTradingSessionUnlocked.value = true;
}

function closePasswordModal() {
  showPasswordModal.value = false;
  walletPassword.value = '';
  passwordError.value = '';
  pendingAction.value = null;
  pendingOrderId.value = null;
  if (pendingUnlockResolve) {
    const resolve = pendingUnlockResolve;
    pendingUnlockResolve = null;
    resolve(false);
  }
}

function lockTradingSession() {
  memoryTradingSession.clear();
  isTradingSessionUnlocked.value = false;
}

function getActiveNetworkId(): number {
  const addr = activeAccount.value?.address || '';
  if (addr.startsWith('X')) return 184; // Sirius Mainnet (0xB8)
  if (addr.startsWith('V')) return 168; // Sirius Testnet 2 (0xA8)
  const walletNet = (walletState.currentLoggedInWallet as any)?.network;
  if (walletNet === 184 || walletNet === 168) return walletNet;
  const profileNet = networkState.currentNetworkProfile?.network?.type;
  if (profileNet === 184 || profileNet === 168) return profileNet;
  if (String(networkState.chainNetworkName || '').toLowerCase().includes('mainnet')) return 184;
  return 168;
}

const explorerBaseUrl = computed(() => {
  return getActiveNetworkId() === 184
    ? 'https://explorer.xpxsirius.io/#/tx'
    : 'https://proximax-foundry.github.io/web-explorer-vuejs/#/tx';
});

function getSignerAccount(): any {
  if (!activeAccount.value) {
    // Strictly refuse to sign when no active account is loaded
    return null;
  }

  const netId = getActiveNetworkId();

  const inMemoryPriv = memoryTradingSession.getKey();
  if (inMemoryPriv) {
    try {
      const acc = Account.createFromPrivateKey(inMemoryPriv, netId, 1);
      if (acc.publicKey.toLowerCase() === activeAccount.value.publicKey.toLowerCase()) {
        return acc;
      }
      // Stale session key belonging to a different account: invalidate
      lockTradingSession();
    } catch (_) {
      lockTradingSession();
    }
  }

  // Try inline password if entered
  if (walletPassword.value) {
    try {
      const pwd = new Password(walletPassword.value);
      const priv = WalletUtils.decryptPrivateKey(pwd, activeAccount.value.encrypted, activeAccount.value.iv);
      if (priv && priv.length === 64) {
        const acc = Account.createFromPrivateKey(priv, netId, 1);
        if (acc.publicKey.toLowerCase() === activeAccount.value.publicKey.toLowerCase()) {
          setTradingSessionKey(priv);
          walletPassword.value = '';
          passwordError.value = '';
          return acc;
        }
      }
    } catch (_) {}
  }

  return null;
}

function unlockTradingSession() {
  passwordError.value = '';
  if (!walletPassword.value) {
    passwordError.value = 'Wallet password is required';
    return;
  }
  if (!activeAccount.value) {
    showPasswordModal.value = false;
    return;
  }

  try {
    const pwd = new Password(walletPassword.value);
    const priv = WalletUtils.decryptPrivateKey(pwd, activeAccount.value.encrypted, activeAccount.value.iv);
    if (!priv || priv.length !== 64) {
      throw new Error('Invalid private key decrypted');
    }
    setTradingSessionKey(priv);
    walletPassword.value = '';
    passwordError.value = '';
    showPasswordModal.value = false;
    showToast('Unlocked', 'Unlocked for 20 minutes of inactivity.', 'success', 3500);

    if (pendingUnlockResolve) {
      const resolve = pendingUnlockResolve;
      pendingUnlockResolve = null;
      resolve(true);
      return;
    }

    if (pendingAction.value === 'order') {
      pendingAction.value = null;
      // F-12: Route back through handleTradeButtonClick so balance & Fat-Finger Guard checks are never skipped!
      handleTradeButtonClick();
    } else if (pendingAction.value === 'cancel' && pendingOrderId.value !== null) {
      const id = pendingOrderId.value;
      pendingAction.value = null;
      pendingOrderId.value = null;
      cancelOrder(id);
    } else if (pendingAction.value === 'cancelAll') {
      pendingAction.value = null;
      cancelAllOrders();
    }
  } catch (err: any) {
    passwordError.value = 'Incorrect wallet password. Please verify your password.';
    showToast('Authorization Failed', 'Incorrect wallet password. Please try again.', 'error', 4500);
  }
}

const fatFingerPendingSnapshot = ref<{
  pair: string;
  side: string;
  orderType: string;
  price: number;
  execPrice: number;
  amount: string | number;
} | null>(null);
const serverFatFingerBlock = ref<{
  worsePct: number;
  bookMidPrice: number;
  oracleFairPrice: number;
  referenceLabel: string;
  orderPrice: number;
} | null>(null);
const activeFatFingerView = computed(() => {
  if (serverFatFingerBlock.value) return serverFatFingerBlock.value;
  return {
    worsePct: fatFingerCheck.value.worsePct,
    bookMidPrice: fatFingerCheck.value.bookMidPrice,
    oracleFairPrice: fatFingerCheck.value.oracleFairPrice,
    referenceLabel: fatFingerCheck.value.referenceLabel,
    orderPrice: Number(orderPrice.value || 0),
  };
});
function closeFatFingerModal() {
  showFatFingerModal.value = false;
  fatFingerPendingSnapshot.value = null;
  serverFatFingerBlock.value = null;
}
const cancellingOrderIds = new Set<string>();

async function handleTradeButtonClick() {
  if (isSubmitting.value) return;
  if (!activeAccount.value) {
    showToast("Log In Required", "Please select or log into your Sirius wallet account before trading.", "warning");
    router.push("/wallets");
    return;
  }
  // Only require session password unlock on Mainnet (validate active account signer, never accept stale session key!)
  if (getActiveNetworkId() === 184 && !getSignerAccount()) {
    pendingAction.value = "order";
    showPasswordModal.value = true;
    passwordError.value = "";
    return;
  }
  if (!orderAmount.value || Number(orderAmount.value) <= 0) {
    showToast("Enter Amount", "Please enter an order amount to trade.", "warning");
    const inputEl = document.querySelector('.input-box input[type="number"]') as HTMLElement | null;
    if (inputEl) inputEl.focus();
    return;
  }

  // Check Wallet Balance
  if (isInsufficientTotalBalance.value) {
    const asset = orderSide.value === "buy" ? quoteSymbol.value : baseSymbol.value;
    showToast(
      "Insufficient Balance",
      `You do not have enough ${asset} in your wallet to place this order.`,
      "warning",
      5000
    );
    return;
  }

  // Pillar 1: 2-of-3 BFT Fair-Price Fat-Finger Guard Confirmation Modal (>5% worse than BFT Fair Price)
  if (fatFingerCheck.value.isFatFinger) {
    serverFatFingerBlock.value = null;
    fatFingerPendingSnapshot.value = {
      pair: selectedPair.value,
      side: orderSide.value,
      orderType: orderType.value,
      price: Number(orderPrice.value),
      execPrice: Number(orderPrice.value),
      amount: orderAmount.value,
    };
    showFatFingerModal.value = true;
    return;
  }

  await submitOrder(false);
}

async function confirmFatFingerAndSubmit() {
  showFatFingerModal.value = false;
  const snap = fatFingerPendingSnapshot.value;
  fatFingerPendingSnapshot.value = null;
  serverFatFingerBlock.value = null;
  if (
    !snap ||
    snap.pair !== selectedPair.value ||
    snap.side !== orderSide.value ||
    snap.orderType !== orderType.value ||
    (snap.orderType === 'Limit' && snap.price !== Number(orderPrice.value)) ||
    String(snap.amount) !== String(orderAmount.value)
  ) {
    showToast('Order Changed', 'Order parameters changed while confirming. Please review and submit again.', 'warning', 4500);
    return;
  }
  // For Market orders, fail closed if the live book moved >5% worse while the modal was open
  if (snap.orderType === 'Market' && snap.execPrice > 0) {
    const liveRef = snap.side === 'buy' ? Number(bestAskPrice.value || 0) : Number(bestBidPrice.value || 0);
    if (liveRef > 0) {
      const movedWorse = snap.side === 'buy' ? liveRef > snap.execPrice * 1.05 : liveRef < snap.execPrice * 0.95;
      if (movedWorse) {
        showToast('Market Moved', 'Live order book price moved worse while confirming. Please review and submit again.', 'warning', 5000);
        return;
      }
    }
  }
  if (isSubmitting.value || isInsufficientTotalBalance.value) return;
  await submitOrder(true);
}

// Live Order Submission to Sirius Native L1 Exchange (with 2-Hop Atomic & Pillar 3 Gasless 0-XPX Auto-Routing)
async function submitOrder(confirmFatFinger = false) {
  if (isSubmitting.value) return;
  const tick = isTwoHopPair.value ? 0.01 : (isBnbPair.value ? 0.0000000001 : 0.000001);
  const fallbackMid = currentPrice.value || (isTwoHopPair.value ? (bftOracle.value?.markPrice || 575.0) : (isBnbPair.value ? (pancakeOracle.value?.priceBnb || 0.00000014) : (pancakeOracle.value?.priceUsdt || 0.000076)));
  const rawAsk = Number(bestAskPrice.value) || Number(fallbackMid) || tick;
  const rawBid = Number(bestBidPrice.value) || Number(fallbackMid) || tick;
  const marketBuySweep = Math.max(tick, snapToTick(rawAsk * 1.05, tick));
  const marketSellSweep = Math.max(tick, snapToTick(Math.max(tick, rawBid * 0.95), tick));
  const currentExecPrice = orderType.value === 'Market'
    ? (orderSide.value === 'buy' ? marketBuySweep : marketSellSweep)
    : snapToTick(orderPrice.value, tick);

  if (orderType.value === 'Limit') {
    orderPrice.value = currentExecPrice;
  }
  const rawInputAmount = Number(orderAmount.value);
  if (!Number.isFinite(rawInputAmount) || rawInputAmount <= 0) {
    showToast('Invalid Amount', 'Please enter a valid amount greater than zero.', 'warning');
    return;
  }
  if (!isTwoHopPair.value) {
    if (rawInputAmount < 1) {
      showToast('Minimum Order Size', 'Minimum order size on XPX pairs is 1 whole XPX.', 'warning');
      return;
    }
    if (Math.abs(rawInputAmount - Math.round(rawInputAmount)) > 1e-9) {
      showToast('Whole XPX Required', 'XPX pairs trade in whole integer XPX units (e.g. 1, 10, 100 XPX).', 'warning');
      return;
    }
  } else if (rawInputAmount < 0.001) {
    showToast('Minimum Swap Size', 'Minimum BNB/USDT swap size is 0.001 BNB.', 'warning');
    return;
  }

  let currentExecAmount = isTwoHopPair.value
    ? parseFloat(rawInputAmount.toFixed(6))
    : Math.round(rawInputAmount);
  if (!isTwoHopPair.value && currentExecAmount > 0 && currentExecAmount !== rawInputAmount) {
    orderAmount.value = currentExecAmount;
  }

  // Protect against slippage rounding exceeding available quote balance on Market Buy
  if (orderType.value === 'Market' && orderSide.value === 'buy') {
    const availQuote = isBnbPair.value ? totalAvailableBnb.value : totalAvailableUsdt.value;
    if (currentExecPrice * currentExecAmount > availQuote && availQuote > 0) {
      if (isTwoHopPair.value) {
        const affordableBnb = parseFloat((availQuote / currentExecPrice).toFixed(6));
        if (affordableBnb < 0.001) {
          showToast('Insufficient Balance', 'Available balance is below the 0.001 BNB minimum swap size.', 'warning');
          return;
        }
        currentExecAmount = affordableBnb;
      } else {
        const affordableXpx = Math.floor(availQuote / currentExecPrice);
        if (affordableXpx < 1) {
          showToast('Insufficient Balance', 'Available balance is below the 1 XPX minimum order size.', 'warning');
          return;
        }
        currentExecAmount = affordableXpx;
      }
      orderAmount.value = currentExecAmount;
    }
  }

  if (!currentExecAmount || currentExecAmount <= 0) {
    showToast('Invalid Amount', 'Please enter a valid amount greater than zero.', 'warning');
    return;
  }
  if (!currentExecPrice || currentExecPrice <= 0) {
    showToast('Invalid Price', 'Unable to determine a valid execution or slippage bound price.', 'warning');
    return;
  }

  if (!activeAccount.value) {
    showToast('No Active Account', 'Signing refused: Please select or connect an active wallet account before placing orders.', 'error');
    return;
  }

  const signer = getSignerAccount();
  if (!signer) {
    pendingAction.value = 'order';
    showPasswordModal.value = true;
    passwordError.value = '';
    return;
  }

  isSubmitting.value = true;
  if (!clobApiBase.value) {
    showToast('Mainnet Not Configured', 'Mainnet CLOB Gateway URL is not configured yet.', 'warning', 5000);
    isSubmitting.value = false;
    return;
  }

  // Unified Sirius Native L1 Exchange Execution (Direct Main Wallet + Pillar 3 Gasless 0-XPX + 2-Hop Atomic)
  if (isNativeL1Mode.value) {
    try {
      const pairParam = (selectedPair.value || 'XPX/USDT').toLowerCase().replace('/', '_');
      const l1Side = orderSide.value === 'sell' ? 'SELL' : 'BUY';
      const l1OrderType = orderType.value === 'Market' ? 'MARKET' : 'LIMIT';

      // rc-13 (Astra M-07): Floor to exact atomic units (NEVER round user quantity UP above explicit intent!)
      const requestedBaseAtomicStr = isTwoHopPair.value
        ? BigInt(Math.floor(currentExecAmount * 1_000_000 + 1e-9)).toString()
        : BigInt(Math.floor(currentExecAmount * 1_000_000 + 1e-9)).toString();

      // Pillar 3: Automatic Gasless "0-XPX" First-Trade Sponsor path when user holds < 0.25 XPX and BUYS XPX!
      if (isGaslessEligible.value && l1Side === 'BUY') {
        const gRes = await fetch(`${clobApiBase.value}/api/l1-exchange/gasless/quote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pair: pairParam,
            side: 'BUY',
            orderType: l1OrderType,
            baseAmount: currentExecAmount,
            limitPrice: l1OrderType === 'MARKET' ? null : currentExecPrice,
            takerPublicKey: signer.publicKey,
          }),
        });
        const gQuote = await gRes.json();
        if (!gQuote.ok || !gQuote.aggregatePayloadToCosign) {
          showToast('Gas-Free Trade Unavailable', gQuote.error || 'Could not prepare a gas-free trade right now.', 'warning', 7000);
          return;
        }
        const activeNetId = getActiveNetworkId();
        if (
          !activeAccount.value ||
          activeAccount.value.publicKey.toLowerCase() !== signer.publicKey.toLowerCase() ||
          activeNetId !== signer.address.networkType
        ) {
          showToast('Account Changed', 'Active wallet or network changed during quote — please submit again.', 'warning', 5000);
          return;
        }
        const userCosig = cosignGaslessL1Aggregate(
          signer,
          gQuote.aggregatePayloadToCosign,
          gQuote.generationHash,
          gQuote.sponsorAddress,
          {
            pair: pairParam,
            maxPrice: currentExecPrice,
            requestedBaseAtomic: requestedBaseAtomicStr,
          }
        );
        const subRes = await submitGaslessL1Trade(
          clobApiBase.value,
          gQuote.aggregateHash,
          gQuote.aggregatePayloadToCosign,
          userCosig
        );
        if (subRes.ok) {
          const estSec = subRes.chainTiming?.nextBlockInSec;
          const etaTag = estSec ? ` (~${estSec}s)` : '';
          const filledQty = Math.round(Number(gQuote.netReceivedXpxFloat || currentExecAmount || 0));
          if (subRes.hash) {
            registerPendingL1Tx({
              txHash: subRes.hash,
              pair: pairParam,
              kind: 'market',
              side: 'buy',
              price: Number(gQuote.summary?.averageFillPrice || currentExecPrice),
              amount: filledQty,
              chainTiming: subRes.chainTiming || null,
            });
            activeTab.value = 'myTrades';
          }
          showToast(
            'Order Placed',
            `Buying ~${filledQty.toLocaleString()} XPX (1 XPX fee covered from trade). Confirming${etaTag}.`,
            'success',
            7000,
            subRes.hash
          );
          orderAmount.value = 0;
          syncFromNode().catch(() => {});
        } else {
          showToast('Order Failed', subRes.error || 'Could not submit order.', 'error', 7000);
        }
        return;
      }

      const quoteRes = await fetch(`${clobApiBase.value}/api/l1-exchange/quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pair: pairParam,
          side: l1Side,
          orderType: l1OrderType,
          baseAmount: currentExecAmount,
          limitPrice: l1OrderType === 'MARKET' ? null : currentExecPrice,
          takerPublicKey: signer.publicKey,
          replaceExisting: true,
          confirmFatFinger: Boolean(confirmFatFinger),
        }),
      });
      const quote = await quoteRes.json();
      if (!quote.ok && quote.code === 'FAT_FINGER_BLOCKED' && !confirmFatFinger) {
        const ff = quote.fatFinger || {};
        const oracleFair = Number(quote.bftOracle?.markPrice || ff.fairPrice || bftOracle.value?.markPrice || 0);
        const liveMid = (bids.value.length > 0 && asks.value.length > 0)
          ? (bids.value[0].price + asks.value[0].price) / 2
          : Number(bftOracle.value?.l1MidPrice || 0);
        const serverWorsePct = Number(
          Math.abs(Number(ff.worsePct ?? ff.deviationPct ?? ff.diffPct ?? 0)).toFixed(2)
        );
        const checkedPrice = Number(quote.checkedPrice || ff.limitPrice || currentExecPrice);
        serverFatFingerBlock.value = {
          worsePct: serverWorsePct,
          bookMidPrice: liveMid,
          oracleFairPrice: oracleFair,
          referenceLabel: String(ff.referenceLabel || 'Index Price (BFT Oracle)'),
          orderPrice: checkedPrice,
        };
        fatFingerPendingSnapshot.value = {
          pair: selectedPair.value,
          side: orderSide.value,
          orderType: orderType.value,
          price: Number(orderPrice.value),
          execPrice: checkedPrice,
          amount: orderAmount.value,
        };
        showFatFingerModal.value = true;
        return;
      }
      if (!quote.ok || !quote.txPlan || !Array.isArray(quote.txPlan.transactions) || quote.txPlan.transactions.length === 0) {
        const msg = quote.error || (Array.isArray(quote.warnings) && quote.warnings[0]) || 'Could not prepare order.';
        showToast('Order Rejected', msg, 'warning', 7000);
        return;
      }

      if (
        !activeAccount.value ||
        activeAccount.value.publicKey.toLowerCase() !== signer.publicKey.toLowerCase() ||
        getActiveNetworkId() !== signer.address.networkType
      ) {
        showToast('Account Changed', 'Active wallet or network changed during quote — please submit again.', 'warning', 5000);
        return;
      }

      // Hunt #7 H-2: Derive is2Hop strictly from user-selected pair state (NEVER trust quote.is2Hop from server!)
      const expectedIs2Hop = Boolean(isTwoHopPair.value || pairParam === 'bnb_usdt');
      if (Boolean(quote.is2Hop) !== expectedIs2Hop) {
        showToast(
          'Security Refusal',
          `Server quote routing mismatch (expected ${expectedIs2Hop ? '2-hop BNB/USDT' : 'direct pair'}).`,
          'error',
          7000
        );
        return;
      }

      const signedTx = buildAndSignL1TxPlan(signer, quote.txPlan, {
        intent: 'TRADE',
        pair: pairParam,
        side: l1Side as 'BUY' | 'SELL',
        orderType: l1OrderType as 'LIMIT' | 'MARKET',
        limitPrice: currentExecPrice,
        requestedBaseAtomic: requestedBaseAtomicStr,
        is2Hop: expectedIs2Hop,
        allowReplace: l1OrderType !== 'MARKET' && !expectedIs2Hop,
        expectedUiFeeAtomic: String(quote.uiFee?.amountAtomic ?? '0'),
        summary: quote.summary || null,
      });
      const annRes = await announceSignedL1Tx(clobApiBase.value, signedTx, pairParam);
      if (annRes.ok) {
        const legsCount = quote.summary?.makerCount || 0;
        const willPost = Boolean(quote.summary?.willPostRemainder);
        const willReplace = Boolean(quote.summary?.willReplaceExisting);
        const estSec = annRes.chainTiming?.nextBlockInSec;
        const etaTag = estSec ? ` (~${estSec}s)` : '';

        const filledBase = Number(quote.summary?.sweepBaseFloat ?? (legsCount > 0 ? currentExecAmount : 0));
        const restingBase = Number(quote.summary?.remainderBaseFloat ?? (willPost ? currentExecAmount : 0));
        const fillPrice = Number(quote.summary?.averageFillPrice || currentExecPrice);
        const txKind: 'limit' | 'market' | 'hybrid' =
          legsCount > 0 && willPost && restingBase > 0 && filledBase > 0
            ? 'hybrid'
            : legsCount > 0 || quote.is2Hop || l1OrderType === 'MARKET'
              ? 'market'
              : 'limit';

        registerPendingL1Tx({
          txHash: signedTx.hash,
          pair: pairParam,
          kind: txKind,
          side: orderSide.value,
          price: txKind === 'market' ? fillPrice : currentExecPrice,
          amount: currentExecAmount,
          filledAmount: txKind === 'hybrid' ? filledBase : (txKind === 'market' ? filledBase : 0),
          restingAmount: txKind === 'hybrid' ? restingBase : (txKind === 'limit' ? (restingBase || currentExecAmount) : 0),
          chainTiming: annRes.chainTiming || null,
        });

        // Surface the live countdown immediately in the right tab
        if (txKind === 'market') {
          activeTab.value = 'myTrades';
        } else {
          activeTab.value = 'orders';
        }

        const filledQuote = Number(quote.summary?.sweepQuoteFloat || 0);
        const isPartial2Hop = quote.is2Hop && Number(quote.summary?.remainderBaseFloat || 0) > 0;
        const partialNote = isPartial2Hop
          ? ` (partial fill of ${currentExecAmount} BNB based on available liquidity)`
          : '';
        const desc = quote.is2Hop
          ? `${l1Side === 'BUY' ? 'Buying' : 'Selling'} ${filledBase.toFixed(6)} BNB for $${filledQuote.toFixed(2)} USDT${partialNote}. Confirming${etaTag}.`
          : willReplace
            ? `Updating your open ${l1Side.toLowerCase()} order. Confirming${etaTag}.`
            : legsCount > 0 && willPost
              ? `Partially filled; remaining order placed on the book. Confirming${etaTag}.`
              : legsCount > 0
                ? `${l1Side === 'BUY' ? 'Buy' : 'Sell'} order matched. Confirming${etaTag}.`
                : `Limit ${l1Side.toLowerCase()} order placed on the book. Confirming${etaTag}.`;
        showToast(willReplace ? 'Order Updated' : 'Order Placed', desc, 'success', 6500, signedTx.hash);
        orderAmount.value = 0;
        syncFromNode().catch(() => {});
      } else {
        showToast('Order Failed', annRes.error || 'Could not submit order.', 'error', 7000);
      }
    } catch (err: any) {
      showToast('Order Error', err?.message || 'Could not submit order.', 'error', 7000);
    } finally {
      isSubmitting.value = false;
    }
    return;
  }
  isSubmitting.value = false;
}

function formatOfferExpiry(blocksRemaining?: number): string {
  const blocks = Number(blocksRemaining || 0);
  if (!Number.isFinite(blocks) || blocks <= 0) return '';
  const totalSec = Math.max(0, Math.round(blocks * 15));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  if (mins > 0) return `${mins}m left`;
  return '<1m left';
}

function renewL1Order(order: any) {
  if (!order) return;
  orderSide.value = String(order.side || '').toLowerCase() === 'sell' ? 'sell' : 'buy';
  orderType.value = 'Limit';
  userEditedLimitPrice = true;
  orderPrice.value = Number(order.price) || orderPrice.value;
  orderAmount.value = isTwoHopPair.value
    ? (Number(order.amount) || orderAmount.value)
    : Math.max(1, Math.round(Number(order.amount) || Number(orderAmount.value) || 1));
  // Route through handleTradeButtonClick so balance & Fat-Finger Guard checks are never bypassed
  handleTradeButtonClick();
}

function prefillEditL1Order(order: any) {
  if (!order) return;
  orderSide.value = String(order.side || '').toLowerCase() === 'sell' ? 'sell' : 'buy';
  orderType.value = 'Limit';
  userEditedLimitPrice = true;
  orderPrice.value = Number(order.price) || orderPrice.value;
  orderAmount.value = isTwoHopPair.value
    ? (Number(order.amount) || orderAmount.value)
    : Math.max(1, Math.round(Number(order.amount) || Number(orderAmount.value) || 1));
  showToast(
    'Edit Order',
    `Adjust the price or amount and click ${orderSide.value === 'buy' ? 'Buy' : 'Sell'} to update your open order.`,
    'info',
    4500
  );
}

async function cancelOrder(
  id: number | string,
  explicitPair?: string,
  options: { silent?: boolean } = {}
): Promise<boolean> {
  if (!clobApiBase.value) {
    if (!options.silent) showToast('Exchange Unavailable', clobApiUnavailableReason.value || 'The exchange service is currently unavailable.', 'error');
    return false;
  }
  if (!activeAccount.value) {
    if (!options.silent) showToast('Wallet Required', 'Connect your wallet before cancelling orders.', 'error');
    return false;
  }

  const signer = getSignerAccount();
  if (!signer) {
    pendingAction.value = 'cancel';
    pendingOrderId.value = id;
    showPasswordModal.value = true;
    passwordError.value = '';
    return false;
  }

  if (isNativeL1Mode.value) {
    const cancelKey = String(id);
    if (cancellingOrderIds.has(cancelKey)) return false;
    cancellingOrderIds.add(cancelKey);
    try {
      const targetOrd = myOpenOrders.value.find((o) => String(o.id) === cancelKey);
      if (!targetOrd) {
        if (!options.silent) showToast('Order Already Closed', 'This order is no longer open.', 'info');
        return false;
      }
      const sideStr = String(targetOrd.side || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
      const pairParam = (explicitPair || targetOrd.pair || selectedPair.value || 'XPX/USDT').toLowerCase().replace('/', '_');
      const planRes = await fetch(`${clobApiBase.value}/api/l1-exchange/cancel-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account: signer.publicKey,
          pair: pairParam,
          side: sideStr,
        }),
      });
      const plan = await planRes.json();
      if (!plan.ok || !plan.txPlan) {
        if (!options.silent) showToast('Cancel Failed', plan.error || 'Active order not found.', 'warning');
        return false;
      }
      if (
        !activeAccount.value ||
        activeAccount.value.publicKey.toLowerCase() !== signer.publicKey.toLowerCase() ||
        getActiveNetworkId() !== signer.address.networkType
      ) {
        if (!options.silent) showToast('Account Changed', 'Active wallet or network changed — cancellation aborted.', 'warning');
        return false;
      }
      const signedCancel = buildAndSignL1TxPlan(signer, plan.txPlan, {
        intent: 'CANCEL',
        pair: pairParam,
        side: sideStr as 'BUY' | 'SELL',
        expectedOfferType: sideStr === 'SELL' ? 1 : 0,
      });
      const annRes = await announceSignedL1Tx(clobApiBase.value, signedCancel, pairParam);
      if (annRes.ok) {
        const estSec = annRes.chainTiming?.nextBlockInSec || 15;
        registerPendingL1Tx({
          txHash: signedCancel.hash,
          pair: pairParam,
          kind: 'cancel',
          side: sideStr === 'SELL' ? 'sell' : 'buy',
          price: Number(targetOrd.price || 0),
          amount: Number(targetOrd.amount || 0),
          chainTiming: annRes.chainTiming || null,
        });
        if (!options.silent) {
          showToast('Cancelling Order', `Funds will return to your wallet in ~${estSec}s.`, 'info', 6000, signedCancel.hash);
        }
        setTimeout(() => { syncFromNode().catch(() => {}); }, 2500);
        return true;
      } else {
        if (!options.silent) showToast('Cancel Failed', annRes.error || 'Could not submit cancellation.', 'error');
        return false;
      }
    } catch (err: any) {
      if (!options.silent) showToast('Cancel Failed', err?.message || 'Could not cancel order.', 'error');
      return false;
    } finally {
      cancellingOrderIds.delete(cancelKey);
    }
  }
  return false;
}

async function cancelAllOrders() {
  if (cancellingAllOrders.value) return;
  if (!clobApiBase.value) {
    showToast('Exchange Unavailable', clobApiUnavailableReason.value || 'The exchange service is currently unavailable.', 'error');
    return;
  }
  if (!activeAccount.value) {
    showToast('Wallet Required', 'Connect your wallet before cancelling orders.', 'error');
    return;
  }

  const signer = getSignerAccount();
  if (!signer) {
    pendingAction.value = 'cancelAll';
    showPasswordModal.value = true;
    passwordError.value = '';
    return;
  }

  if (isNativeL1Mode.value) {
    const pairAtStart = (selectedPair.value || 'XPX/USDT').toLowerCase().replace('/', '_');
    const snapshot = [...myOpenOrders.value];
    if (snapshot.length === 0) return;
    cancellingAllOrders.value = true;
    let cancelled = 0;
    let failed = 0;
    try {
      for (const ord of snapshot) {
        const stillOpen = myOpenOrders.value.some((o) => String(o.id) === String(ord.id));
        if (!stillOpen) continue;
        try {
          const ok = await cancelOrder(ord.id, ord.pair || pairAtStart, { silent: true });
          if (ok) cancelled += 1;
          else failed += 1;
        } catch (_) {
          failed += 1;
        }
      }
      if (cancelled > 0 && failed === 0) {
        showToast('Cancelling Orders', `Cancelling ${cancelled} open ${cancelled === 1 ? 'order' : 'orders'}. Funds will return shortly.`, 'info', 6000);
      } else if (cancelled > 0 && failed > 0) {
        showToast('Partial Cancellation', `Cancelled ${cancelled} of ${cancelled + failed} orders (${failed} failed).`, 'warning', 6500);
      } else if (failed > 0) {
        showToast('Cancel Failed', 'Could not cancel open orders. Please try again.', 'error', 6000);
      }
    } finally {
      cancellingAllOrders.value = false;
    }
    return;
  }
}

// Candlestick Chart Engine (TradingView Lightweight Charts v5)
interface Candle {
  time: UTCTimestamp;
  timeStr: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

type ChartInterval = '1m' | '5m' | '15m' | '1h';
const activeInterval = ref<ChartInterval>('1m');

function createSeedCandles(count: number, intervalMinutes: number, targetEndPrice: number): Candle[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const intervalSec = intervalMinutes * 60;
  const baseSec = Math.floor(nowSec / intervalSec) * intervalSec;
  const decimals = priceDecimals.value;
  const price = parseFloat(targetEndPrice.toFixed(decimals));
  const temp: Candle[] = [];

  for (let i = 0; i < count; i++) {
    const candleSec = (baseSec - (i * intervalSec)) as UTCTimestamp;
    const d = new Date(candleSec * 1000);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const timeStr = `${hh}:${mm}`;

    temp.push({ time: candleSec, timeStr, o: price, h: price, l: price, c: price, v: 0 });
  }

  temp.reverse();
  return temp;
}

const candleData = reactive<Record<ChartInterval, Candle[]>>({
  '1m': createSeedCandles(120, 1, 0.000076),
  '5m': createSeedCandles(100, 5, 0.000076),
  '15m': createSeedCandles(96, 15, 0.000076),
  '1h': createSeedCandles(72, 60, 0.000076),
});

const latestCandle = computed(() => {
  const arr = candleData[activeInterval.value];
  return arr && arr.length > 0 ? arr[arr.length - 1] : null;
});

const hoverCandle = ref<Candle | null>(null);
const chartContainerRef = ref<HTMLDivElement | null>(null);
const chartContainerMobileRef = ref<HTMLDivElement | null>(null);

function getActiveChartContainer(): HTMLDivElement | null {
  return isMobile.value ? chartContainerMobileRef.value : chartContainerRef.value;
}

let chart: IChartApi | null = null;
let candleSeries: ISeriesApi<'Candlestick'> | null = null;
let volumeSeries: ISeriesApi<'Histogram'> | null = null;
let resizeObserver: ResizeObserver | null = null;

function loadCandlesToChart() {
  if (!candleSeries || !volumeSeries || !chart) return;
  const currentCandles = candleData[activeInterval.value] || [];
  const cData: CandlestickData<UTCTimestamp>[] = currentCandles.map(c => ({
    time: c.time,
    open: c.o,
    high: c.h,
    low: c.l,
    close: c.c,
  }));
  const vData: HistogramData<UTCTimestamp>[] = currentCandles.map(c => ({
    time: c.time,
    value: c.v,
    color: c.c >= c.o ? 'rgba(16, 185, 129, 0.45)' : 'rgba(239, 68, 68, 0.45)',
  }));

  candleSeries.applyOptions({
    priceFormat: {
      type: 'price',
      precision: priceDecimals.value,
      minMove: isTwoHopPair.value ? 0.01 : (isBnbPair.value ? 0.0000000001 : 0.000001),
    },
  });

  candleSeries.setData(cData);
  volumeSeries.setData(vData);
  chart.timeScale().applyOptions({
    rightOffset: 4,
    barSpacing: 8,
  });
  chart.timeScale().scrollToRealTime();
}

async function fetchRealCandles(tf?: ChartInterval) {
  if (!clobApiBase.value) return;
  const targetTf = tf || activeInterval.value;
  const pairAtStart = selectedPair.value;
  const pairParam = pairAtStart.toLowerCase().replace('/', '_');
  const reqSeq = ++candleFetchSeq;
  const endpoint = `${clobApiBase.value}/api/l1-exchange/candles?pair=${pairParam}&interval=${targetTf}&limit=200`;
  try {
    const res = await fetch(endpoint);
    if (selectedPair.value !== pairAtStart || reqSeq !== candleFetchSeq) return;
    if (res.ok) {
      const data = await res.json();
      if (selectedPair.value !== pairAtStart || reqSeq !== candleFetchSeq) return;
      if (data.ok && Array.isArray(data.candles) && data.candles.length > 0) {
        candleData[targetTf] = data.candles.map((c: any) => ({
          time: c.time as UTCTimestamp,
          timeStr: new Date(c.time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          o: c.open,
          h: c.high,
          l: c.low,
          c: c.close,
          v: c.volume || 0
        }));
        if (targetTf === activeInterval.value) {
          loadCandlesToChart();
        }
      }
    }
  } catch (_) {}
}

async function changeInterval(tf: ChartInterval) {
  activeInterval.value = tf;
  hoverCandle.value = null;
  loadCandlesToChart();
  await fetchRealCandles(tf);
}

function updateChartPrice(p: number) {
  if (!p || isNaN(p) || p <= 0) return;
  (['1m', '5m', '15m', '1h'] as ChartInterval[]).forEach(tf => {
    const arr = candleData[tf];
    if (arr && arr.length > 0) {
      const last = arr[arr.length - 1];
      last.c = p;
      if (p > last.h) last.h = p;
      if (p < last.l) last.l = p;

      if (tf === activeInterval.value && candleSeries && volumeSeries) {
        candleSeries.update({
          time: last.time,
          open: last.o,
          high: last.h,
          low: last.l,
          close: last.c,
        });
        volumeSeries.update({
          time: last.time,
          value: last.v,
          color: last.c >= last.o ? 'rgba(16, 185, 129, 0.45)' : 'rgba(239, 68, 68, 0.45)',
        });
      }
    }
  });
}

function initTradingViewChart() {
  const container = getActiveChartContainer();
  if (!container) return;

  if (chart) {
    chartOrderLines = [];
    chart.remove();
    chart = null;
    candleSeries = null;
    volumeSeries = null;
  }

  const rect = container.getBoundingClientRect();
  const width = rect.width > 0 ? rect.width : (typeof window !== 'undefined' ? Math.max(300, window.innerWidth - 24) : 360);
  const height = rect.height > 0 ? rect.height : (isMobile.value ? 230 : (typeof window !== 'undefined' ? Math.max(260, window.innerHeight - 260) : 360));

  chart = createChart(container, {
    width,
    height,
    layout: {
      background: { type: ColorType.Solid, color: '#131C28' },
      textColor: '#CBD5E1',
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: 13,
    },
    grid: {
      vertLines: { color: 'rgba(45, 59, 77, 0.55)', style: 1 },
      horzLines: { color: 'rgba(45, 59, 77, 0.55)', style: 1 },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: {
        color: '#65788D',
        width: 1,
        style: 3,
        labelBackgroundColor: '#1A2634',
      },
      horzLine: {
        color: '#65788D',
        width: 1,
        style: 3,
        labelBackgroundColor: '#1A2634',
      },
    },
    rightPriceScale: {
      borderColor: '#2D3B4D',
      scaleMargins: {
        top: 0.1,
        bottom: 0.22,
      },
    },
    timeScale: {
      borderColor: '#2D3B4D',
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 3,
      barSpacing: 14,
    },
  });

  // Candlestick Series (High-contrast flat emerald/coral aligned with --dex-buy / --dex-sell)
  candleSeries = chart.addSeries(CandlestickSeries, {
    upColor: '#21C58B',
    downColor: '#F4777B',
    borderVisible: true,
    borderUpColor: '#21C58B',
    borderDownColor: '#F4777B',
    wickUpColor: '#21C58B',
    wickDownColor: '#F4777B',
    priceFormat: {
      type: 'price',
      precision: priceDecimals.value,
      minMove: isTwoHopPair.value ? 0.01 : (isBnbPair.value ? 0.0000000001 : 0.000001),
    },
  });

  // Volume Series (Overlayed at bottom 20% height)
  volumeSeries = chart.addSeries(HistogramSeries, {
    priceFormat: {
      type: 'volume',
    },
    priceScaleId: '', // Overlay series
  });

  volumeSeries.priceScale().applyOptions({
    scaleMargins: {
      top: 0.8,
      bottom: 0,
    },
  });

  // Subscribe Crosshair to update top OHLC bar on hover
  chart.subscribeCrosshairMove((param: MouseEventParams) => {
    if (!param || !param.time || !param.seriesData || !candleSeries) {
      hoverCandle.value = null;
      return;
    }
    const cData = param.seriesData.get(candleSeries) as CandlestickData<UTCTimestamp> | undefined;
    const vData = volumeSeries ? (param.seriesData.get(volumeSeries) as HistogramData<UTCTimestamp> | undefined) : undefined;
    if (cData && 'open' in cData) {
      hoverCandle.value = {
        time: cData.time,
        timeStr: new Date(Number(cData.time) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        o: cData.open,
        h: cData.high,
        l: cData.low,
        c: cData.close,
        v: vData && 'value' in vData ? vData.value : 0,
      };
    } else {
      hoverCandle.value = null;
    }
  });

  // Populate data for active interval & draw open limit order lines
  loadCandlesToChart();
  syncChartOrderLines();

  // ResizeObserver for smooth responsive resizing
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = new ResizeObserver(entries => {
    if (!entries || entries.length === 0 || !chart) return;
    const { width: newW, height: newH } = entries[0].contentRect;
    if (newW > 0 && newH > 0) {
      chart.applyOptions({ width: newW, height: newH });
    }
  });
  resizeObserver.observe(container);
}

function renderChart() {
  loadCandlesToChart();
}

let chartOrderLines: any[] = [];

function clearChartOrderLines() {
  if (candleSeries && chartOrderLines.length > 0) {
    for (const line of chartOrderLines) {
      try {
        candleSeries.removePriceLine(line);
      } catch (_) {}
    }
  }
  chartOrderLines = [];
}

function syncChartOrderLines() {
  // Keep the candlestick chart clean without BUY/SELL open-order overlay lines
  clearChartOrderLines();
}

watch(myOpenOrders, () => {
  syncChartOrderLines();
}, { deep: true });

// Real-Time WebSocket Client (/ws/clob) — state vars hoisted above setup watchers
function getClobWsUrl(): string {
  const wsBase = getClobWsBase(getActiveNetworkId(), activeAccount.value?.address);
  if (!wsBase) return '';
  const pairParam = selectedPair.value.toLowerCase().replace('/', '_');
  const pubKey = activeAccount.value?.publicKey || '';
  const modeParam = tradingMode.value === 'l1' ? 'l1' : 'clob';
  const qs = `mode=${modeParam}&pair=${encodeURIComponent(pairParam)}${pubKey ? `&publicKey=${encodeURIComponent(pubKey)}` : ''}`;
  return `${wsBase}/ws/clob?${qs}`;
}

function sendWsSubscribe() {
  if (!clobWs || clobWs.readyState !== WebSocket.OPEN) return;
  const pairParam = selectedPair.value.toLowerCase().replace('/', '_');
  const pubKey = activeAccount.value?.publicKey || '';
  try {
    clobWs.send(JSON.stringify({
      type: 'subscribe',
      mode: tradingMode.value === 'l1' ? 'l1' : 'clob',
      pair: pairParam,
      publicKey: pubKey || undefined,
    }));
  } catch (_) {}
}

function applyDepthPayload(data: any, pairParam: string) {
  isConnected.value = true;
  const tickScale = Number(data?.price_tick_scale) > 0 ? Number(data.price_tick_scale) : 100_000_000;
  const parsedBids = (data?.bids || []).map((b: any, idx: number) => {
    const rawDepth = Number(b.total_depth ?? b.total_amount ?? 0);
    const price = b.price_float !== undefined ? Number(b.price_float) : (Number(b.price) / tickScale);
    const amount = rawDepth / 1_000_000;
    return {
      price,
      amount,
      total: price * amount,
      orderId: 100 + idx,
      owner: Number(b.pending_count || 0) > 0 ? 'Confirming...' : 'On-Chain',
      pending: Number(b.pending_count || 0) > 0,
    };
  });
  const parsedAsks = (data?.asks || []).map((a: any, idx: number) => {
    const rawDepth = Number(a.total_depth ?? a.total_amount ?? 0);
    const price = a.price_float !== undefined ? Number(a.price_float) : (Number(a.price) / tickScale);
    const amount = rawDepth / 1_000_000;
    return {
      price,
      amount,
      total: price * amount,
      orderId: 200 + idx,
      owner: Number(a.pending_count || 0) > 0 ? 'Confirming...' : 'On-Chain',
      pending: Number(a.pending_count || 0) > 0,
    };
  });
  const pendingSig = `${data?.mempool_pending_txs || 0}:${data?.mempool_reserved_offers || 0}`;
  const bidsDigest = parsedBids.map((b: any) => `${b.price.toFixed(10)}:${b.amount.toFixed(6)}:${b.pending ? 1 : 0}`).join('|');
  const asksDigest = parsedAsks.map((a: any) => `${a.price.toFixed(10)}:${a.amount.toFixed(6)}:${a.pending ? 1 : 0}`).join('|');
  const depthSig = `${pairParam}:${pendingSig}:${bidsDigest}#${asksDigest}`;
  if (depthSig !== lastDepthSig) {
    lastDepthSig = depthSig;
    triggerDepthFlash(parsedAsks, parsedBids);
    bids.value = parsedBids;
    asks.value = parsedAsks;
    // Automatically align Limit price to live orderbook mid on first book arrival for the active pair
    if (orderType.value === 'Limit' && !userEditedLimitPrice && !initialMidSyncedForPair && (parsedBids.length > 0 || parsedAsks.length > 0)) {
      initialMidSyncedForPair = true;
      useMidPrice();
    }
  }
}

function applyTradesPayload(tradeData: any[], pairParam: string) {
  if (!Array.isArray(tradeData)) return;
  if (tradeData.length === 0 && trades.value.length > 0) return;
  const orderedNewestFirst = tradeData
    .map((t: any, idx: number) => ({
      t,
      idx,
      height: Number(t.blockHeight) || 0,
      ts: Number(t.timestamp) || 0,
    }))
    .sort((a, b) => {
      if (a.height > 0 && b.height > 0 && b.height !== a.height) return b.height - a.height;
      if (b.ts !== a.ts) return b.ts - a.ts;
      return a.idx - b.idx;
    })
    .slice(0, 100);

  const tradesDigest = orderedNewestFirst
    .map(({ t }) => `${t.txHash || t.maker_order_id || t.id || ''}:${t.price || ''}:${t.base_amount || t.baseAmountAtomic || ''}:${t.timestamp || ''}`)
    .join('|');
  const tradesSig = `${pairParam}:${orderedNewestFirst.length}:${tradesDigest}`;
  if (tradesSig === lastTradesSig) return;
  lastTradesSig = tradesSig;
  const activeKeys = new Set<string>();
  trades.value = orderedNewestFirst.map(({ t }) => {
    const isL1Trade = t.source === 'native_l1_exchange' || t.source === 'native_l1_2hop_exchange';
    const price = isL1Trade ? Number(t.price) : (Number(t.price) / 100_000_000);
    const amount = isL1Trade
      ? Number(t.baseAmount ?? (Number(t.base_amount || 0) / 1_000_000))
      : (Number(t.base_amount || 0) / 1_000_000);
    const side = (t.taker_side === 'Buy' || t.taker_side === 0 || String(t.side || '').toUpperCase() === 'BUY') ? 'buy' : 'sell';
    const tradeKey = t.txHash
      ? `${String(t.txHash).toUpperCase()}_${t.id || ''}`
      : `${t.maker_order_id || t.id || ''}_${t.price}_${t.base_amount || t.baseAmountAtomic || ''}_${t.quote_amount || t.quoteAmountAtomic || ''}_${t.timestamp || ''}`;
    activeKeys.add(tradeKey);
    const rawTs = Number(t.timestamp);
    const hasValidTs = Number.isFinite(rawTs) && rawTs > 0;
    const localTimeFromTs = hasValidTs
      ? new Date(rawTs < 1e12 ? rawTs * 1000 : rawTs).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      : '';
    if (localTimeFromTs && !tradeTimestampMap.has(tradeKey)) {
      tradeTimestampMap.set(tradeKey, localTimeFromTs);
    }
    const time = tradeTimestampMap.get(tradeKey) || localTimeFromTs || '—';
    const makerPub = pubKeyToHex(t.maker_pubkey);
    const takerPub = pubKeyToHex(t.taker_pubkey);
    const txHash = t.txHash ? String(t.txHash).toUpperCase() : undefined;
    const blockHeight = t.blockHeight ? Number(t.blockHeight) : null;
    return {
      price,
      amount,
      side,
      takerSide: side,
      maker_pubkey: makerPub,
      taker_pubkey: takerPub,
      txHash,
      blockHeight,
      time
    };
  });
  if (tradeTimestampMap.size > 150) {
    for (const k of Array.from(tradeTimestampMap.keys())) {
      if (!activeKeys.has(k)) tradeTimestampMap.delete(k);
    }
  }
  const latest = trades.value[0];
  if (latest) {
    currentPrice.value = latest.price;
    lastTradeSide.value = latest.side;
    updateChartPrice(latest.price);
  }
}

function connectClobWs() {
  if (wsDisposed || typeof WebSocket === 'undefined') return;
  const wsUrl = getClobWsUrl();
  if (!wsUrl) {
    wsConnected.value = false;
    return;
  }
  if (clobWs && (clobWs.readyState === WebSocket.OPEN || clobWs.readyState === WebSocket.CONNECTING)) return;
  try {
    const ws = new WebSocket(wsUrl);
    clobWs = ws;
    ws.onopen = () => {
      if (clobWs !== ws) return;
      wsConnected.value = true;
      isConnected.value = true;
      wsReconnectAttempts = 0;
    };
    ws.onmessage = (evt) => {
      if (clobWs !== ws) return;
      try {
        const msg = JSON.parse(String(evt.data || '{}'));
        const activePairParam = selectedPair.value.toLowerCase().replace('/', '_');
        if (msg.market && msg.market !== activePairParam) return;
        if (msg.type === 'l1_snapshot') {
          if (msg.depth) applyDepthPayload(msg.depth, activePairParam);
          if (Array.isArray(msg.trades)) applyTradesPayload(msg.trades, activePairParam);
        } else if (msg.type === 'l1_depth' && msg.data) {
          applyDepthPayload(msg.data, activePairParam);
        } else if (msg.type === 'l1_trades' && Array.isArray(msg.data)) {
          applyTradesPayload(msg.data, activePairParam);
        } else if (msg.type === 'user_event') {
          syncFromNode().catch(() => {});
        }
      } catch (_) {}
    };
    ws.onclose = () => {
      if (clobWs !== ws) return;
      wsConnected.value = false;
      clobWs = null;
      if (!wsDisposed) {
        const delayMs = Math.min(15000, 1000 * Math.pow(2, wsReconnectAttempts));
        wsReconnectAttempts = Math.min(wsReconnectAttempts + 1, 5);
        if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
        wsReconnectTimer = setTimeout(connectClobWs, delayMs);
      }
    };
    ws.onerror = () => {
      if (clobWs !== ws) return;
      try { ws.close(); } catch (_) {}
    };
  } catch (_) {}
}

function disconnectClobWs() {
  wsDisposed = true;
  wsConnected.value = false;
  if (wsReconnectTimer) {
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
  if (clobWs) {
    try { clobWs.close(); } catch (_) {}
    clobWs = null;
  }
}

watch(selectedPair, () => {
  tickGroupMultiplier.value = 1;
  prevAskDepthMap.clear();
  prevBidDepthMap.clear();
  lastDepthSig = '';
  lastTradesSig = '';
  sendWsSubscribe();
});

watch(() => activeAccount.value?.publicKey, () => {
  sendWsSubscribe();
});

watch(clobApiBase, () => {
  disconnectClobWs();
  wsDisposed = false;
  lastDepthSig = '';
  lastTradesSig = '';
  lastOpenOrdersSig = '';
  if (clobApiBase.value) {
    fetchClobConfig();
    syncFromNode();
    connectClobWs();
  } else {
    isConnected.value = false;
  }
});

async function syncFromNode() {
  if (!clobApiBase.value) {
    isConnected.value = false;
    return;
  }
  if (syncInFlight) {
    syncQueued = true;
    return;
  }
  syncInFlight = true;
  syncQueued = false;
  const myGen = ++syncGeneration;
  const pairAtStart = selectedPair.value;
  const pairParam = pairAtStart.toLowerCase().replace('/', '_');
  const pubKey = activeAccount.value?.publicKey || '';

  const fetchJsonSafe = async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) return { ok: false, status: res.status, data: null };
    return { ok: true, status: res.status, data: await res.json() };
  };

  try {
    // Unified Sirius Native L1 Exchange Mode sync path (+ Pillar 1 BFT Fair-Price Oracle)
    if (isNativeL1Mode.value) {
      const shouldCheckGasless = pollTickCount % 10 === 0 || !gaslessSponsorEnabled.value;
      const [
        ,
        l1DepthRes,
        l1TradesRes,
        ,
        l1TickerRes,
        l1OffersRes,
        l1OracleRes,
        l1GaslessRes,
      ] = await Promise.allSettled([
        fetchOnChainBalances(),
        fetchJsonSafe(`${clobApiBase.value}/api/l1-exchange/depth?pair=${pairParam}`),
        fetchJsonSafe(`${clobApiBase.value}/api/l1-exchange/trades?pair=${pairParam}&limit=100`),
        fetchRealCandles(activeInterval.value),
        fetchJsonSafe(`${clobApiBase.value}/api/l1-exchange/ticker?pair=${pairParam}`),
        pubKey ? fetchJsonSafe(`${clobApiBase.value}/api/l1-exchange/offers?account=${pubKey}&pair=${pairParam}`) : Promise.resolve({ ok: true, status: 200, data: { offers: [] } }),
        fetchJsonSafe(`${clobApiBase.value}/api/l1-exchange/oracle/verified?pair=${pairParam}`),
        shouldCheckGasless ? fetchJsonSafe(`${clobApiBase.value}/api/l1-exchange/gasless/info`) : Promise.resolve({ ok: false, status: 0, data: null }),
      ]);

      if (selectedPair.value !== pairAtStart || myGen !== syncGeneration || !isNativeL1Mode.value) {
        return;
      }

      if (l1GaslessRes.status === 'fulfilled' && l1GaslessRes.value.ok && l1GaslessRes.value.data) {
        gaslessSponsorEnabled.value = Boolean(l1GaslessRes.value.data.enabled);
      }

      if (l1OracleRes.status === 'fulfilled' && l1OracleRes.value.ok && l1OracleRes.value.data?.ok) {
        const o = l1OracleRes.value.data;
        bftOracle.value = {
          markPrice: Number(o.markPrice || 0),
          indexPrice: Number(o.indexPrice || 0),
          l1MidPrice: o.l1MidPrice != null ? Number(o.l1MidPrice) : null,
          externalPrice: o.externalPrice != null ? Number(o.externalPrice) : null,
          quorumCount: Number(o.quorumCount || 0),
          quorumTotal: Number(o.quorumTotal || 3),
          source: String(o.source || '2-of-3 BFT Oracle'),
          prices: o.prices || undefined,
        };
      }

      if (l1DepthRes.status === 'fulfilled' && l1DepthRes.value.ok && l1DepthRes.value.data) {
        applyDepthPayload(l1DepthRes.value.data, pairParam);
      }
      if (l1TradesRes.status === 'fulfilled' && l1TradesRes.value.ok && Array.isArray(l1TradesRes.value.data?.trades)) {
        applyTradesPayload(l1TradesRes.value.data.trades, pairParam);
      }
      if (l1TickerRes.status === 'fulfilled' && l1TickerRes.value.ok && l1TickerRes.value.data?.ok) {
        const tk = l1TickerRes.value.data;
        if (tk.high24h) high24h.value = Number(tk.high24h);
        if (tk.low24h) low24h.value = Number(tk.low24h);
        if (typeof tk.volumeBase24h === 'number') volume24h.value = isTwoHopPair.value ? Number(tk.volumeBase24h) : Math.round(tk.volumeBase24h);
        if (typeof tk.change24hPct === 'number' && Number.isFinite(tk.change24hPct)) change24h.value = tk.change24hPct;
      }
      if (l1OffersRes.status === 'fulfilled' && l1OffersRes.value.ok && Array.isArray(l1OffersRes.value.data?.offers)) {
        const rawL1 = l1OffersRes.value.data.offers;
        const openSig = `l1:${pairParam}:${pubKey}:${rawL1.length}:${rawL1.map((o: any) => `${o.dexSide}:${o.amountAtomic}:${o.priceQuotePerXpx}`).join(',')}`;
        if (openSig !== lastOpenOrdersSig) {
          lastOpenOrdersSig = openSig;
          myOpenOrders.value = rawL1.map((o: any) => ({
            id: o.catapultType === 0 ? 'BUY' : 'SELL',
            pair: pairParam,
            type: 'Limit',
            side: o.dexSide === 'SELL' ? 'Sell' : 'Buy',
            price: Number(o.priceQuotePerXpx),
            amount: Number(o.remainingXpxFloat),
            filled: `${o.filledPct || 0}%`,
            status: 'Open',
            blocksRemaining: Number(o.blocksRemaining || 0),
          }));
        }
      }
      return;
    }
  } catch (_) {
    isConnected.value = false;
  } finally {
    syncInFlight = false;
    if (syncQueued) {
      syncQueued = false;
      syncFromNode().catch(() => {});
    }
  }
}

async function fetchClobConfig() {
  if (!clobApiBase.value) return;
  try {
    const res = await fetch(`${clobApiBase.value}/api/clob/config`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.ok) {
        const cfgNet = Number(data.networkType || data.network?.networkType || 0);
        if (cfgNet === 168 || cfgNet === 184) {
          runtimeMosaicsNetworkId.value = cfgNet;
          const pairs: any[] = Array.isArray(data.pairs) ? data.pairs : [];
          const usdtPair = pairs.find((p) => String(p.symbol || '').toUpperCase() === 'XPX/USDT');
          const bnbPair = pairs.find((p) => String(p.symbol || '').toUpperCase() === 'XPX/BNB');
          if (usdtPair?.baseMosaicId) runtimeXpxMosaicId.value = String(usdtPair.baseMosaicId).toUpperCase();
          if (usdtPair?.quoteMosaicId) runtimeUsdtMosaicId.value = String(usdtPair.quoteMosaicId).toUpperCase();
          if (bnbPair?.quoteMosaicId) runtimeBnbMosaicId.value = String(bnbPair.quoteMosaicId).toUpperCase();
        }
      }
    }
  } catch (_) {}
}

watch(isChartExpanded, () => {
  nextTick(() => {
    const container = getActiveChartContainer();
    if (chart && container) {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        chart.applyOptions({ width: rect.width, height: rect.height });
        chart.timeScale().fitContent();
      }
    }
  });
});

onMounted(async () => {
  WalletStateUtils.purgeStorageKeys();
  checkMobile();
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', checkMobile);
    document.addEventListener('click', handleMarketDropdownOutsideClick);
    document.addEventListener('keydown', handleMarketDropdownKeydown);
  }

  // Handle deep-link query params
  const qPair = String(route.query.pair || '').toUpperCase();
  if (qPair === 'XPX/BNB' || qPair === 'XPX/USDT' || qPair === 'BNB/USDT') {
    selectedPair.value = qPair as 'XPX/USDT' | 'XPX/BNB' | 'BNB/USDT';
  }
  const qTab = String(route.query.tab || '');
  if (qTab === 'orders') {
    activeTab.value = 'orders';
    mobileTradeTab.value = 'orders';
  }

  nextTick(() => {
    initTradingViewChart();
  });
  loadPendingL1Txs();
  fetchClobConfig();
  await syncFromNode();

  wsDisposed = false;
  connectClobWs();
  pollTimer = setInterval(() => {
    pollTickCount++;
    // When WebSocket is connected, relax fallback REST polling to every 12s (4th tick)
    if (wsConnected.value && pollTickCount % 4 !== 0) return;
    syncFromNode();
  }, 3000);
});

onUnmounted(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('click', handleMarketDropdownOutsideClick);
    document.removeEventListener('keydown', handleMarketDropdownKeydown);
  }
  stopPendingTxTimers();
  disconnectClobWs();
  clearChartOrderLines();
  lockTradingSession();
  if (flashClearTimer) {
    clearTimeout(flashClearTimer);
    flashClearTimer = null;
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', checkMobile);
  }
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (chart) {
    chartOrderLines = [];
    chart.remove();
    chart = null;
    candleSeries = null;
    volumeSeries = null;
  }
  if (pollTimer) clearInterval(pollTimer);
});
</script>

<style scoped>
.clob-wrapper {
  --dex-bg: #0B121C;
  --dex-panel: #131C28;
  --dex-raised: #1A2634;
  --dex-field: #0F1823;
  --dex-divider: #2D3B4D;
  --dex-control: #65788D;
  --dex-text: #F2F5F8;
  --dex-secondary: #B5C0CC;
  --dex-muted: #8F9DAE;
  --dex-accent: #62A8FF;
  --dex-buy: #21C58B;
  --dex-buy-hover: #2BD498;
  --dex-sell: #F4777B;
  --dex-sell-hover: #F78D90;
  --dex-warning: #E9B85A;
  --dex-danger: #B42332;
  --dex-disabled-bg: #273341;
  --dex-disabled-text: #A1AFBD;
  --dex-radius: 6px;
  --dex-panel-radius: 8px;
  --dex-badge-radius: 4px;

  background-color: var(--dex-bg);
  color: var(--dex-text);
  height: 100vh;
  max-height: 100vh;
  padding: 12px 16px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 14px;
  line-height: 1.4;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow: hidden;
}

.clob-wrapper :is(button, input, select, a):focus-visible {
  outline: 2px solid var(--dex-accent);
  outline-offset: 2px;
}

.clob-wrapper :is(.input-box, .mobile-input-stepper-box, .pair-search-box) input:focus,
.clob-wrapper :is(.input-box, .mobile-input-stepper-box, .pair-search-box) input:focus-visible {
  outline: none;
}

.pair-search-box:focus-within {
  border-color: var(--dex-accent);
  box-shadow: 0 0 0 1px var(--dex-accent);
}

/* Back to Wallet Navigation */
.back-wallet-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--dex-raised);
  border: 1px solid var(--dex-divider);
  color: var(--dex-secondary);
  padding: 6px 12px;
  border-radius: var(--dex-radius);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.back-wallet-btn:hover {
  background: #223244;
  border-color: var(--dex-control);
  color: var(--dex-text);
}

.back-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}

/* Header */
.clob-header {
  position: relative;
  z-index: 1000;
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  padding: 10px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: nowrap;
  gap: 12px;
  margin-bottom: 12px;
  overflow: visible;
}

.header-left {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 16px;
  flex-shrink: 0;
}

.header-brand-badge {
  position: absolute;
  left: calc(50% + 305px);
  top: 50%;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  padding: 0;
  background: transparent;
  border: none;
  pointer-events: none;
  user-select: none;
  z-index: 2;
}

.header-brand-pill {
  width: 168px;
  height: 36px;
  display: block;
}

@media (max-width: 1400px) {
  .header-brand-badge {
    display: none;
  }
}

.pair-selector {
  position: relative;
  display: flex;
  align-items: center;
}

.pair-dropdown-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: var(--dex-raised);
  border: 1px solid var(--dex-control);
  color: var(--dex-text);
  padding: 6px 12px;
  border-radius: var(--dex-radius);
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 120ms, background-color 120ms;
  white-space: nowrap;
}

.pair-dropdown-trigger:hover,
.pair-dropdown-trigger.open {
  border-color: var(--dex-accent);
  background: #223244;
}

.pair-chevron {
  width: 16px;
  height: 16px;
  color: var(--dex-secondary);
  transition: transform 120ms;
}

.pair-chevron.rotated {
  transform: rotate(180deg);
  color: var(--dex-accent);
}

.pair-dropdown-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  width: 264px;
  background: var(--dex-panel);
  border: 1px solid var(--dex-control);
  border-radius: var(--dex-panel-radius);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
  z-index: 60;
  overflow: hidden;
}

.pair-search-box {
  padding: 8px;
  border-bottom: 1px solid var(--dex-divider);
}

.pair-search-input {
  width: 100%;
  background: var(--dex-field);
  border: 1px solid var(--dex-control);
  border-radius: var(--dex-radius);
  padding: 6px 10px;
  font-size: 13px;
  color: var(--dex-text);
  outline: none;
}

.pair-search-input:focus {
  border-color: var(--dex-accent);
}

.pair-quote-tabs {
  display: flex;
  gap: 4px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--dex-divider);
}

.pair-quote-tab {
  background: transparent;
  border: 1px solid transparent;
  color: var(--dex-secondary);
  font-size: 12px;
  font-weight: 600;
  padding: 4px 8px;
  border-radius: var(--dex-badge-radius);
  cursor: pointer;
}

.pair-quote-tab.active {
  background: var(--dex-raised);
  border-color: var(--dex-accent);
  color: var(--dex-text);
}

.pair-list {
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
}

.pair-list-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--dex-radius);
  cursor: pointer;
  font-size: 13px;
  color: var(--dex-text);
  transition: background-color 120ms;
}

.pair-list-row:hover {
  background: var(--dex-raised);
}

.pair-list-row.active {
  background: #1B2C42;
}

.pair-fav-btn {
  background: transparent;
  border: none;
  color: var(--dex-muted);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}

.pair-fav-btn.starred {
  color: var(--dex-warning);
}

.pair-row-name {
  flex: 1;
  font-weight: 600;
}

.pair-row-quote {
  color: var(--dex-muted);
  font-weight: 500;
}

.pair-row-tag {
  font-size: 11px;
  font-weight: 600;
  color: var(--dex-secondary);
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  padding: 1px 6px;
  border-radius: var(--dex-badge-radius);
}

.pair-list-empty {
  text-align: center;
  padding: 14px 8px;
  font-size: 12px;
  color: var(--dex-muted);
}

.pair-tab-btn {
  background: transparent;
  border: 1px solid transparent;
  color: var(--dex-secondary);
  padding: 5px 12px;
  border-radius: var(--dex-radius);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, color 120ms, border-color 120ms;
}

.pair-tab-btn:hover {
  color: var(--dex-text);
  background: var(--dex-raised);
}

.pair-tab-btn.active {
  background: var(--dex-raised);
  color: var(--dex-accent);
  border-color: var(--dex-accent);
}

.main-price {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: 8px;
}

.stat-price-white {
  color: var(--dex-text);
  font-size: 18px;
  font-weight: 700;
  font-variant-numeric: tabular-nums lining-nums;
}

.stat-change {
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums lining-nums;
}

.stat-change.up { color: var(--dex-buy); }
.stat-change.down { color: var(--dex-sell); }

.stat-sep {
  width: 1px;
  height: 24px;
  background: var(--dex-divider);
  margin: 0 4px;
}

.stat-item {
  display: flex;
  flex-direction: column;
}

.stat-lbl {
  font-size: 11px;
  color: var(--dex-muted);
  font-weight: 500;
}

.stat-val {
  font-weight: 600;
  font-size: 13px;
  font-variant-numeric: tabular-nums lining-nums;
  color: var(--dex-text);
}

.stat-val.up { color: var(--dex-buy); }
.stat-val.down { color: var(--dex-sell); }

.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* Unified Clean Wallet Balance Area */
.wallet-balance-area {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--dex-raised);
  border: 1px solid #3B4C63;
  padding: 6px 13px;
  border-radius: var(--dex-radius);
  font-size: 13px;
  font-variant-numeric: tabular-nums lining-nums;
  color: var(--dex-secondary);
}

.wallet-balance-area .bal-val {
  color: #F8FAFC;
  font-weight: 700;
}

.wallet-balance-area .bal-sep {
  color: var(--dex-divider);
}

/* Small Connection Dot */
.conn-dot-container {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px;
}

.conn-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.conn-dot.online {
  background: var(--dex-buy);
}

.conn-dot.offline {
  background: var(--dex-sell);
}

/* Chart Header & Light OHLC Line */
.chart-header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.ohlc-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums lining-nums;
}

.ohlc-bar .lbl {
  color: var(--dex-muted);
  margin-right: 2px;
}

.ohlc-bar .ohlc-val {
  color: var(--dex-text);
}

.ohlc-bar .up { color: var(--dex-buy); }
.ohlc-bar .down { color: var(--dex-sell); }

/* Grid Layout - Fluid 3-Column Workstation */
.clob-grid {
  display: grid;
  grid-template-columns: minmax(360px, 1fr) minmax(250px, 320px) minmax(270px, 340px);
  gap: 12px;
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

/* Mobile Faucet Button (Testnet Header) */
.mobile-faucet-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  background: #132236;
  border: 1px solid var(--dex-accent);
  color: var(--dex-accent);
  padding: 5px 10px;
  border-radius: var(--dex-radius);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 120ms, border-color 120ms, color 120ms;
  white-space: nowrap;
}

.mobile-faucet-btn:hover:not(:disabled) {
  background: var(--dex-accent);
  color: var(--dex-bg);
}

.mobile-faucet-btn:disabled {
  background: var(--dex-disabled-bg);
  border-color: var(--dex-divider);
  color: var(--dex-disabled-text);
  opacity: 1;
  cursor: not-allowed;
}

/* Mobile Segmented Control Bar */
.mobile-segmented-bar {
  display: flex;
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  padding: 4px;
  gap: 4px;
  margin-bottom: 8px;
  flex-shrink: 0;
}

.mobile-segment-btn {
  flex: 1;
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  background: transparent;
  border: 1px solid transparent;
  color: var(--dex-secondary);
  padding: 7px 6px;
  border-radius: var(--dex-radius);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
  user-select: none;
}

.mobile-segment-btn.active {
  background: var(--dex-raised);
  color: var(--dex-text);
  border-color: var(--dex-accent);
}

.mobile-order-badge {
  background: var(--dex-accent);
  color: var(--dex-bg);
  font-size: 11px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: var(--dex-badge-radius);
  margin-left: 2px;
}

/* Mobile Main Container */
.clob-mobile-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding-bottom: max(20px, env(safe-area-inset-bottom));
}

/* 1. Mobile Live Candlestick Chart Section */
.mobile-chart-section {
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  overflow: hidden;
  margin-bottom: 8px;
  flex-shrink: 0;
}

.mobile-chart-panel {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.mobile-tv-chart {
  width: 100%;
  height: 230px;
  min-height: 230px;
  background: var(--dex-panel);
}

/* Expanded Full-Screen Chart */
.mobile-chart-section.chart-expanded {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 9999;
  border-radius: 0;
  margin: 0;
  height: 100vh;
  background: var(--dex-panel);
}

.mobile-chart-section.chart-expanded .mobile-tv-chart {
  height: calc(100vh - 60px);
  min-height: calc(100vh - 60px);
}

/* 2. Mobile Trade View (Full Width Ticket + Live Mini Book) */
.mobile-trade-view {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mobile-market-stats {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  font-size: 12px;
  font-variant-numeric: tabular-nums lining-nums;
  color: var(--dex-secondary);
  background: var(--dex-field);
  border-bottom: 1px solid var(--dex-divider);
  overflow-x: auto;
  white-space: nowrap;
}

.mobile-bal-card {
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mobile-action-pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.mobile-action-pills .header-action-pill {
  min-height: 36px;
  padding: 0 12px;
  font-size: 12px;
}

.mobile-pending-banner {
  padding: 8px 10px;
}

.mobile-ticket-card {
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  padding: 12px;
  display: flex;
  flex-direction: column;
}

.mobile-input-stepper-box {
  display: flex;
  align-items: center;
  background: var(--dex-field);
  border: 1px solid var(--dex-control);
  border-radius: var(--dex-radius);
  overflow: hidden;
  height: 44px;
}

.mobile-input-stepper-box:focus-within {
  border-color: var(--dex-accent);
  box-shadow: 0 0 0 1px var(--dex-accent);
}

.stepper-btn {
  background: transparent;
  border: none;
  color: var(--dex-secondary);
  font-size: 18px;
  font-weight: 700;
  width: 44px;
  min-width: 44px;
  height: 100%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  user-select: none;
  transition: background-color 120ms, color 120ms;
}

.stepper-btn:active {
  background: var(--dex-raised);
  color: var(--dex-accent);
}

.mobile-clean-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--dex-text);
  font-size: 16px;
  font-variant-numeric: tabular-nums lining-nums;
  text-align: center;
  font-weight: 600;
}

.quick-fill-pill {
  background: var(--dex-raised);
  border: 1px solid var(--dex-control);
  color: var(--dex-secondary);
  padding: 3px 8px;
  border-radius: var(--dex-badge-radius);
  font-size: 11px;
  font-variant-numeric: tabular-nums lining-nums;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.quick-fill-pill:hover,
.quick-fill-pill:active {
  color: var(--dex-text);
  border-color: var(--dex-accent);
  background: #223244;
}

.mobile-mini-book-card {
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  overflow: hidden;
}

.mobile-open-orders-card {
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  overflow: hidden;
}

/* 3. Mobile Dedicated Full-Width Order Book */
.mobile-book-full-view {
  display: flex;
  flex-direction: column;
}

.mobile-book-panel {
  display: flex;
  flex-direction: column;
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  overflow: hidden;
}

.mobile-full-ob-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.mobile-ob-full-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  padding: 5px 12px;
  font-size: 12px;
  font-variant-numeric: tabular-nums lining-nums;
  position: relative;
  cursor: pointer;
  transition: background-color 100ms;
}

.mobile-ob-full-row:active {
  background: var(--dex-raised);
}

.mobile-ob-mid {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  margin: 2px 0;
  background: var(--dex-raised);
  border-top: 1px solid var(--dex-divider);
  border-bottom: 1px solid var(--dex-divider);
}

/* 4. Mobile Orders View */
.mobile-orders-view {
  display: flex;
  flex-direction: column;
  flex: 1;
}

.mobile-orders-panel {
  flex: 1;
  display: flex;
  flex-direction: column;
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  overflow: hidden;
}

.mobile-order-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
}

.mobile-order-card {
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mobile-order-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.mobile-order-card-body {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 6px 0;
  border-top: 1px solid var(--dex-divider);
  border-bottom: 1px solid var(--dex-divider);
}

.mobile-order-field {
  display: flex;
  flex-direction: column;
}

.mobile-order-field .field-lbl {
  font-size: 11px;
  color: var(--dex-muted);
}

.mobile-order-field .field-val {
  font-size: 12px;
  color: var(--dex-text);
  font-weight: 600;
  font-variant-numeric: tabular-nums lining-nums;
}

.mobile-cancel-btn {
  width: 100%;
  min-height: 40px;
  padding: 8px;
  font-size: 13px;
}

.mobile-trade-cards {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
}

.mobile-trade-card {
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  padding: 8px 10px;
}

/* Screen Breakpoint Rules for Phone & Tablet */
@media (max-width: 768px) {
  .mobile-hide {
    display: none !important;
  }
  .clob-wrapper {
    width: 100%;
    max-width: 100vw;
    box-sizing: border-box;
    padding: 8px;
    height: 100vh;
    height: 100dvh;
    max-height: 100dvh;
    overflow-x: hidden;
    overflow-y: hidden;
  }
  .clob-mobile-main {
    width: 100%;
    max-width: 100%;
    overflow-x: hidden;
  }
  .clob-header {
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    padding: 6px 8px;
    margin-bottom: 8px;
    gap: 6px;
    flex-wrap: wrap;
    overflow-x: visible;
  }
  .header-left {
    gap: 6px;
    min-width: 0;
    flex: 1 1 auto;
    flex-shrink: 1;
  }
  .header-right {
    gap: 6px;
    flex-shrink: 0;
    margin-left: auto;
  }
  .pair-tab-btn {
    padding: 4px 8px;
    font-size: 11px;
    white-space: nowrap;
  }
  .back-wallet-btn {
    padding: 4px 8px;
    font-size: 11px;
  }
  .mobile-faucet-btn {
    padding: 4px 8px;
    font-size: 10.5px;
  }
  .mobile-chart-panel .panel-header {
    flex-wrap: wrap;
    height: auto;
    gap: 6px;
    padding: 7px 10px;
  }
  .mobile-chart-panel .chart-header-left {
    width: 100%;
    min-width: 0;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px 8px;
  }
  .mobile-chart-panel .ohlc-bar {
    flex-wrap: wrap;
    gap: 4px 6px;
    font-size: 10px;
  }
  .mobile-chart-panel .chart-actions {
    width: auto;
    margin-left: auto;
    justify-content: flex-end;
  }
  .mobile-bal-card,
  .mobile-ticket-card,
  .mobile-mini-book-card,
  .mobile-open-orders-card,
  .mobile-book-panel,
  .mobile-orders-panel {
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    min-width: 0;
  }
  input.form-input,
  input.mobile-clean-input,
  input[type="number"],
  input[type="text"],
  input[type="password"] {
    font-size: 16px !important; /* Critical: stops iOS Safari auto-zoom on input tap */
  }
  .modal-card {
    margin: 0;
    max-width: 100%;
    max-height: calc(100vh - 24px);
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }
  .modal-header {
    padding: 13px 15px;
  }
  .modal-body {
    padding: 14px 15px;
  }
  .modal-footer {
    padding: 12px 15px;
    flex-wrap: wrap;
  }
  .pending-settle-banner {
    flex-direction: column;
    align-items: stretch;
  }
  .toast-container {
    left: 12px;
    right: 12px;
    bottom: 14px;
    max-width: none;
  }
}

@media (max-width: 960px) and (min-width: 769px) {
  .clob-wrapper {
    height: auto;
    min-height: 100vh;
    max-height: none;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }
  .clob-grid {
    display: flex;
    flex-direction: column;
    height: auto;
    overflow: visible;
    gap: 16px;
  }
  .chart-and-orders-col {
    min-height: 520px;
  }
  .orderbook-col {
    min-height: 480px;
  }
  .order-entry-col {
    min-height: 480px;
  }
}

.panel {
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  display: flex;
  flex-direction: column;
}

.panel-header {
  padding: 10px 14px;
  border-bottom: 1px solid var(--dex-divider);
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-shrink: 0;
}

.chart-and-orders-col {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

/* Chart */
.chart-panel {
  flex: 1;
  min-height: 320px;
  margin-bottom: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tv-chart-container {
  flex: 1;
  position: relative;
  width: 100%;
  min-height: 0;
  background: var(--dex-panel);
}

.chart-actions {
  display: flex;
  gap: 2px;
  background: var(--dex-field);
  padding: 2px;
  border-radius: var(--dex-radius);
  border: 1px solid var(--dex-divider);
}

.chart-btn {
  background: transparent;
  border: 1px solid transparent;
  color: var(--dex-secondary);
  padding: 4px 9px;
  border-radius: var(--dex-badge-radius);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, color 120ms, border-color 120ms;
}

.chart-btn:hover {
  color: var(--dex-text);
  background: var(--dex-raised);
}

.chart-btn.active {
  background: var(--dex-raised);
  border-color: var(--dex-accent);
  color: var(--dex-text);
}

/* Compact Bottom Panel */
.orders-tabs-panel.compact-panel {
  height: 250px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tab-header {
  padding: 8px 14px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--dex-divider);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.tabs {
  display: inline-flex;
  background: var(--dex-field);
  padding: 2px;
  border-radius: var(--dex-radius);
  border: 1px solid var(--dex-divider);
  gap: 2px;
}

.open-orders-info-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-left: 6px;
  border-radius: 50%;
  background: var(--dex-raised);
  border: 1px solid var(--dex-accent);
  color: var(--dex-accent);
  font-size: 11px;
  font-weight: 700;
  font-style: normal;
  line-height: 1;
  cursor: pointer;
  vertical-align: middle;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.open-orders-info-btn:hover,
.open-orders-info-btn.active {
  background: var(--dex-accent);
  border-color: var(--dex-accent);
  color: var(--dex-bg);
}

.open-orders-info-banner {
  padding: 8px 12px;
  background: #132236;
  border-bottom: 1px solid var(--dex-divider);
}

.tab-btn {
  background: transparent;
  border: 1px solid transparent;
  color: var(--dex-secondary);
  padding: 5px 12px;
  border-radius: var(--dex-badge-radius);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, color 120ms, border-color 120ms;
}

.tab-btn:hover {
  color: var(--dex-text);
  background: var(--dex-raised);
}

.tab-btn.active {
  background: var(--dex-raised);
  color: var(--dex-text);
  border-color: var(--dex-accent);
}

.tab-content {
  flex: 1;
  min-height: 0;
  padding: 10px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.table-container {
  height: 100%;
}

.clob-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-variant-numeric: tabular-nums lining-nums;
}

.clob-table th {
  color: var(--dex-secondary);
  font-size: 12px;
  font-weight: 600;
  padding: 6px 8px;
  border-bottom: 1px solid var(--dex-divider);
}

.clob-table td {
  padding: 8px;
  font-size: 13px;
  color: var(--dex-text);
  border-bottom: 1px solid var(--dex-divider);
}

.empty-state {
  text-align: center;
  color: var(--dex-muted);
  padding: 28px;
}

.cancel-btn {
  background: #2A1419;
  color: var(--dex-sell);
  border: 1px solid var(--dex-sell);
  padding: 4px 10px;
  border-radius: var(--dex-radius);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.cancel-btn:hover {
  background: var(--dex-sell);
  color: var(--dex-bg);
}

.cancel-all-btn {
  background: #2A1419;
  color: var(--dex-sell);
  border: 1px solid var(--dex-sell);
  padding: 4px 12px;
  border-radius: var(--dex-radius);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.cancel-all-btn:hover:not(:disabled) {
  background: var(--dex-sell);
  color: var(--dex-bg);
}

.cancel-all-btn:disabled {
  background: var(--dex-disabled-bg);
  border-color: var(--dex-divider);
  color: var(--dex-disabled-text);
  opacity: 1;
  cursor: not-allowed;
}

/* Center Column: Order Book & Market Trades */
.orderbook-col {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.ob-panel {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ob-header-tabs {
  padding: 8px 14px;
  border-bottom: 1px solid var(--dex-divider);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 48px;
  min-height: 48px;
  box-sizing: border-box;
}

.ob-header-tabs .tabs {
  flex-shrink: 0;
  white-space: nowrap;
}

.ob-table-header {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  padding: 6px 12px;
  color: var(--dex-secondary);
  font-size: 12px;
  font-weight: 600;
  border-bottom: 1px solid var(--dex-divider);
  flex-shrink: 0;
}

.ob-table-header > span:nth-child(2),
.ob-table-header > span:nth-child(3) {
  text-align: right;
}

.ob-view-container {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.ob-list {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.ob-row {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  padding: 3px 12px;
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums lining-nums;
  cursor: pointer;
  align-items: center;
}

.ob-row .ob-cell {
  position: relative;
  z-index: 1;
}

.ob-row .ob-cell:nth-child(2),
.ob-row .ob-cell:nth-child(3) {
  text-align: right;
}

.ob-row:hover {
  background: var(--dex-raised);
}

.ob-row.ask.row-flash {
  animation: obFlashAsk 0.4s ease-out;
}

.ob-row.bid.row-flash {
  animation: obFlashBid 0.4s ease-out;
}

@keyframes obFlashAsk {
  0% { background: rgba(244, 119, 123, 0.24); }
  100% { background: transparent; }
}

@keyframes obFlashBid {
  0% { background: rgba(33, 197, 139, 0.24); }
  100% { background: transparent; }
}

.ob-tick-select {
  background: var(--dex-field);
  border: 1px solid var(--dex-control);
  color: var(--dex-text);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  padding: 3px 6px;
  border-radius: var(--dex-badge-radius);
  cursor: pointer;
  outline: none;
}

.ob-tick-select:hover,
.ob-tick-select:focus {
  border-color: var(--dex-accent);
  color: var(--dex-text);
}

.ob-depth-bar {
  position: absolute;
  top: 0;
  bottom: 0;
  right: 0;
  opacity: 0.16;
  pointer-events: none;
}

.ob-row.ask .ob-depth-bar { background-color: var(--dex-sell); }
.ob-row.ask .ob-cell:first-child { color: var(--dex-sell); font-weight: 600; }

.ob-row.bid .ob-depth-bar { background-color: var(--dex-buy); }
.ob-row.bid .ob-cell:first-child { color: var(--dex-buy); font-weight: 600; }

.ob-mid-spread {
  background: var(--dex-raised);
  padding: 7px 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-top: 1px solid var(--dex-divider);
  border-bottom: 1px solid var(--dex-divider);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums lining-nums;
}

.mid-price {
  font-size: 16px;
  font-weight: 700;
  color: var(--dex-text);
  font-variant-numeric: tabular-nums lining-nums;
}

.market-trades-container {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.market-trades-list {
  overflow-y: auto;
  overscroll-behavior: contain;
  flex: 1;
  min-height: 0;
}

.trade-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  padding: 4px 12px;
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums lining-nums;
  border-bottom: 1px solid rgba(45, 59, 77, 0.45);
}

.trade-row > span:nth-child(2),
.trade-row > span:nth-child(3) {
  text-align: right;
}

/* Far-Right Column: Spot Order Entry Ticket */
.order-entry-col {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.entry-panel {
  padding: 14px;
  gap: 12px;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* Clean Scrollbars for terminal cards */
.ob-list::-webkit-scrollbar,
.market-trades-list::-webkit-scrollbar,
.tab-content::-webkit-scrollbar,
.entry-panel::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

.ob-list::-webkit-scrollbar-track,
.market-trades-list::-webkit-scrollbar-track,
.tab-content::-webkit-scrollbar-track,
.entry-panel::-webkit-scrollbar-track {
  background: var(--dex-field);
}

.ob-list::-webkit-scrollbar-thumb,
.market-trades-list::-webkit-scrollbar-thumb,
.tab-content::-webkit-scrollbar-thumb,
.entry-panel::-webkit-scrollbar-thumb {
  background: var(--dex-divider);
  border-radius: 3px;
}

.ob-list::-webkit-scrollbar-thumb:hover,
.market-trades-list::-webkit-scrollbar-thumb:hover,
.tab-content::-webkit-scrollbar-thumb:hover,
.entry-panel::-webkit-scrollbar-thumb:hover {
  background: var(--dex-control);
}

.ob-list,
.market-trades-list,
.tab-content,
.entry-panel {
  scrollbar-width: thin;
  scrollbar-color: var(--dex-divider) var(--dex-field);
}

.side-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  background: var(--dex-field);
  padding: 3px;
  border-radius: var(--dex-radius);
  gap: 4px;
  border: 1px solid var(--dex-divider);
}

.side-btn {
  padding: 8px 0;
  border-radius: var(--dex-badge-radius);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dex-secondary);
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  text-align: center;
  transition: background-color 120ms, color 120ms, border-color 120ms;
}

.side-btn:hover {
  color: var(--dex-text);
  background: var(--dex-raised);
}

.side-btn.active-buy {
  background: var(--dex-buy);
  color: var(--dex-bg);
  border-color: var(--dex-buy);
}

.side-btn.active-sell {
  background: var(--dex-sell);
  color: var(--dex-bg);
  border-color: var(--dex-sell);
}

.type-toggle {
  display: flex;
  background: var(--dex-field);
  border-radius: var(--dex-radius);
  padding: 3px;
  gap: 4px;
  border: 1px solid var(--dex-divider);
}

.type-btn {
  flex: 1;
  background: transparent;
  border: 1px solid transparent;
  color: var(--dex-secondary);
  padding: 6px 0;
  font-size: 13px;
  border-radius: var(--dex-badge-radius);
  font-weight: 600;
  cursor: pointer;
  text-align: center;
  transition: background-color 120ms, color 120ms, border-color 120ms;
}

.type-btn:hover {
  color: var(--dex-text);
  background: var(--dex-raised);
}

.type-btn.active {
  background: var(--dex-raised);
  color: var(--dex-text);
  border-color: var(--dex-accent);
}

.form-group {
  display: flex;
  flex-direction: column;
}

.form-label-row {
  min-height: 22px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.input-box {
  display: flex;
  align-items: center;
  background: var(--dex-field);
  border: 1px solid var(--dex-control);
  border-radius: var(--dex-radius);
  padding: 0 12px;
  height: 42px;
  min-height: 42px;
  box-sizing: border-box;
  transition: border-color 120ms;
}

.input-box:focus-within {
  border-color: var(--dex-accent);
  box-shadow: 0 0 0 1px var(--dex-accent);
}

.form-input {
  flex: 1;
  background: transparent;
  border: none;
  color: var(--dex-text);
  padding: 0;
  font-size: 14px;
  font-variant-numeric: tabular-nums lining-nums;
  line-height: 40px;
  height: 100%;
  outline: none;
  box-sizing: border-box;
}

.unit {
  color: var(--dex-secondary);
  font-size: 12px;
  font-weight: 600;
}

.mid-btn-pill {
  background: var(--dex-raised);
  color: var(--dex-accent);
  border: 1px solid var(--dex-control);
  border-radius: var(--dex-badge-radius);
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 22px;
  line-height: 18px;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.mid-btn-pill:hover {
  background: #223244;
  color: var(--dex-text);
  border-color: var(--dex-accent);
}

.lock-session-pill {
  background: #241F13;
  color: var(--dex-warning);
  border: 1px solid var(--dex-warning);
  border-radius: var(--dex-badge-radius);
  padding: 3px 9px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.lock-session-pill:hover {
  background: var(--dex-warning);
  color: var(--dex-bg);
}

.pct-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  margin-top: 8px;
}

.pct-btn {
  background: var(--dex-raised);
  border: 1px solid var(--dex-divider);
  color: var(--dex-secondary);
  border-radius: var(--dex-radius);
  padding: 6px 0;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums lining-nums;
  cursor: pointer;
  text-align: center;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.pct-btn:hover {
  background: #223244;
  border-color: var(--dex-accent);
  color: var(--dex-text);
}

.summary-box {
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-radius);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  font-variant-numeric: tabular-nums lining-nums;
}

.summary-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: var(--dex-secondary);
}

.submit-trade-btn {
  width: 100%;
  height: 46px;
  min-height: 44px;
  border-radius: var(--dex-radius);
  border: 1px solid transparent;
  font-weight: 700;
  font-size: 14px;
  color: var(--dex-bg);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: none;
  filter: none;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.btn-buy {
  background: var(--dex-buy);
  color: var(--dex-bg);
}

.btn-buy:hover:not(:disabled):not(.btn-disabled) {
  background: var(--dex-buy-hover);
  box-shadow: none;
  transform: none;
}

.btn-sell {
  background: var(--dex-sell);
  color: var(--dex-bg);
}

.btn-sell:hover:not(:disabled):not(.btn-disabled) {
  background: var(--dex-sell-hover);
  box-shadow: none;
  transform: none;
}

.submit-trade-btn.btn-unlock {
  background: var(--dex-raised);
  color: var(--dex-buy);
  border-color: var(--dex-buy);
  box-shadow: none;
}

.submit-trade-btn.btn-unlock:hover:not(:disabled):not(.btn-disabled) {
  background: #223244;
  border-color: var(--dex-buy-hover);
  color: var(--dex-text);
  box-shadow: none;
  transform: none;
}

.submit-trade-btn:disabled,
.submit-trade-btn.btn-disabled {
  background: var(--dex-disabled-bg);
  color: var(--dex-disabled-text);
  border-color: var(--dex-divider);
  opacity: 1;
  filter: none;
  box-shadow: none;
  transform: none;
  cursor: not-allowed;
}

/* Orderbook Bid/Ask Ratio Footer */
.ob-ratio-footer {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--dex-divider);
  background: var(--dex-field);
  flex-shrink: 0;
}

.ratio-pill {
  height: 32px;
  border-radius: var(--dex-radius);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums lining-nums;
  transition: flex-grow 180ms ease;
}

.ratio-bid {
  background: #102B26;
  border: 1px solid var(--dex-buy);
  color: var(--dex-buy);
}

.ratio-ask {
  background: #2A1419;
  border: 1px solid var(--dex-sell);
  color: var(--dex-sell);
}

.ratio-empty {
  flex: 1 1 100%;
  background: var(--dex-raised);
  border: 1px solid var(--dex-divider);
  color: var(--dex-secondary);
  font-weight: 600;
}

/* Modal Styling */
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(11, 18, 28, 0.82);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  z-index: 9999;
}

.modal-card {
  background: var(--dex-panel);
  border: 1px solid var(--dex-control);
  border-radius: var(--dex-panel-radius);
  width: 100%;
  max-width: 440px;
  max-height: calc(100vh - 24px);
  overflow-y: auto;
  overflow-x: hidden;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 18px;
  background: var(--dex-raised);
  border-bottom: 1px solid var(--dex-divider);
}

.modal-title {
  display: flex;
  align-items: center;
  gap: 10px;
}

.modal-title h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--dex-text);
}

.modal-icon {
  font-size: 20px;
}

.modal-subtitle {
  font-size: 12px;
  color: var(--dex-secondary);
  margin: 2px 0 0 0;
}

.modal-close-btn {
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  color: var(--dex-secondary);
  font-size: 15px;
  cursor: pointer;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dex-radius);
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.modal-close-btn:hover {
  background: #223244;
  border-color: var(--dex-control);
  color: var(--dex-text);
}

.modal-body {
  padding: 18px;
}

.modal-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--dex-secondary);
  display: block;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 18px;
  border-top: 1px solid var(--dex-divider);
  background: var(--dex-field);
}

.btn-cancel {
  background: var(--dex-raised);
  border: 1px solid var(--dex-control);
  color: var(--dex-text);
  padding: 9px 18px;
  border-radius: var(--dex-radius);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.btn-cancel:hover {
  background: #223244;
  border-color: var(--dex-accent);
}

.btn-confirm-deposit,
.btn-confirm-withdraw {
  background: var(--dex-buy);
  border: 1px solid transparent;
  color: var(--dex-bg);
  padding: 9px 20px;
  border-radius: var(--dex-radius);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: none;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}

.btn-confirm-deposit:hover:not(:disabled),
.btn-confirm-withdraw:hover:not(:disabled) {
  background: var(--dex-buy-hover);
  box-shadow: none;
  transform: none;
}

.btn-confirm-deposit:disabled,
.btn-confirm-withdraw:disabled {
  background: var(--dex-disabled-bg);
  color: var(--dex-disabled-text);
  border-color: var(--dex-divider);
  opacity: 1;
  cursor: not-allowed;
  box-shadow: none;
  transform: none;
}

/* Toast Notifications Container */
.toast-container {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 99999;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 380px;
  pointer-events: none;
}

.toast-card {
  pointer-events: auto;
  background: var(--dex-panel);
  border: 1px solid var(--dex-control);
  border-left: 4px solid var(--dex-accent);
  border-radius: var(--dex-panel-radius);
  padding: 12px 14px;
  color: var(--dex-text);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
  animation: slideIn 0.2s ease-out;
}

.toast-card.success { border-left-color: var(--dex-buy); }
.toast-card.error { border-left-color: var(--dex-sell); }
.toast-card.trade { border-left-color: var(--dex-buy); }
.toast-card.warning { border-left-color: var(--dex-warning); }
.toast-card.info { border-left-color: var(--dex-accent); }

.toast-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 4px;
}

.toast-close {
  background: none;
  border: none;
  color: var(--dex-secondary);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.toast-close:hover {
  color: var(--dex-text);
}

.toast-card-body {
  font-size: 12px;
  color: var(--dex-secondary);
  line-height: 1.45;
  white-space: pre-line;
}

@keyframes slideIn {
  from {
    transform: translateX(16px);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

.header-action-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 12px;
  border-radius: var(--dex-radius);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
  border: 1px solid transparent;
}

.pill-activate {
  background: #102B26;
  border-color: var(--dex-buy);
  color: var(--dex-buy);
}

.pill-activate:hover {
  background: var(--dex-buy);
  border-color: var(--dex-buy);
  color: var(--dex-bg);
}

.pill-activated {
  background: var(--dex-raised);
  border-color: var(--dex-divider);
  color: var(--dex-secondary);
  cursor: default;
}

.pill-pending {
  background: #241F13;
  border-color: var(--dex-warning);
  color: var(--dex-warning);
  cursor: wait;
}

.pill-syncing {
  background: var(--dex-raised);
  border-color: var(--dex-divider);
  color: var(--dex-secondary);
  cursor: wait;
}

.pill-topup {
  background: #132236;
  border-color: var(--dex-accent);
  color: var(--dex-accent);
}

.pill-topup:hover {
  background: var(--dex-accent);
  border-color: var(--dex-accent);
  color: var(--dex-bg);
}

.pill-withdraw {
  background: var(--dex-raised);
  border-color: var(--dex-control);
  color: var(--dex-text);
}

.pill-withdraw:hover {
  background: #223244;
  border-color: var(--dex-accent);
  color: var(--dex-text);
}

/* Unified Multi-Mosaic Top-Up / Withdrawal Rows */
.multi-asset-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.multi-asset-row {
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-radius);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.multi-asset-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.asset-tag {
  font-size: 12px;
  font-weight: 700;
  color: var(--dex-text);
}

.asset-avail {
  font-size: 12px;
  font-variant-numeric: tabular-nums lining-nums;
  color: var(--dex-secondary);
}

.multi-asset-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.multi-input-box {
  flex: 1;
  min-width: 0;
  padding: 6px 10px;
}

.row-quick-btn {
  height: 34px;
  padding: 0 10px;
  border-radius: var(--dex-radius);
  background: var(--dex-raised);
  border: 1px solid var(--dex-control);
  color: var(--dex-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
  white-space: nowrap;
}

.row-quick-btn:hover {
  background: #223244;
  border-color: var(--dex-accent);
  color: var(--dex-text);
}

.pending-settle-banner {
  background: #241F13;
  border: 1px solid var(--dex-warning);
  border-radius: var(--dex-radius);
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.settle-now-btn {
  background: var(--dex-warning);
  border: 1px solid transparent;
  color: var(--dex-bg);
  font-size: 12px;
  font-weight: 700;
  padding: 6px 12px;
  border-radius: var(--dex-radius);
  white-space: nowrap;
  cursor: pointer;
}

.settle-now-btn:hover:not(:disabled) {
  background: #F0C671;
}

.settle-now-btn:disabled {
  background: var(--dex-disabled-bg);
  color: var(--dex-disabled-text);
  border-color: var(--dex-divider);
  opacity: 1;
  cursor: not-allowed;
}

/* Live Sirius L1 Blockchain Confirmation Status Pills */
.l1-pending-row {
  background: rgba(233, 184, 90, 0.08);
}

.l1-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: var(--dex-badge-radius);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums lining-nums;
  white-space: nowrap;
  text-decoration: none;
}

.l1-status-pill.pill-unconfirmed {
  background: #241F13;
  border: 1px solid var(--dex-warning);
  color: var(--dex-warning);
}

.l1-status-pill.pill-confirmed {
  background: #102B26;
  border: 1px solid var(--dex-buy);
  color: var(--dex-buy);
}

.l1-status-pill.pill-failed {
  background: #2A1419;
  border: 1px solid var(--dex-sell);
  color: var(--dex-sell);
}

.l1-pulse-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dex-warning);
  animation: l1Pulse 1.4s ease-in-out infinite;
}

.toast-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
  background: var(--dex-accent);
}
.toast-status-dot.success { background: var(--dex-buy); }
.toast-status-dot.error { background: var(--dex-sell); }
.toast-status-dot.warning { background: var(--dex-warning); }
.toast-status-dot.trade { background: var(--dex-buy); }

@keyframes l1Pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}

@media (max-width: 640px) {
  .clob-wrapper :is(input, select) {
    font-size: 16px;
  }
  .clob-wrapper .submit-trade-btn,
  .clob-wrapper .mobile-segment-btn,
  .clob-wrapper .mobile-cancel-btn,
  .clob-wrapper .stepper-btn {
    min-height: 44px;
  }
  .clob-wrapper .modal-close-btn {
    width: 44px;
    height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .clob-wrapper *,
  .clob-wrapper *::before,
  .clob-wrapper *::after {
    animation: none !important;
    transition: none !important;
  }
}
</style>
