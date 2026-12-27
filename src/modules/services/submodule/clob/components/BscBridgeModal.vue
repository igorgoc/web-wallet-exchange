<template>
  <div v-if="visible" class="bridge-overlay" @click.self="emit('close')">
    <div class="bridge-modal" role="dialog" aria-modal="true" aria-label="BSC Bridge">
      <!-- Header -->
      <div class="bridge-header">
        <div>
          <h3 class="bridge-title">BSC Bridge</h3>
          <p class="bridge-sub">
            {{ bridgeInfo?.bsc?.networkName || 'BNB Smart Chain' }} ↔ Sirius
            <span v-if="bridgeInfo?.isMainnet" class="net-pill mainnet">Mainnet</span>
            <span v-else-if="bridgeInfo !== null" class="net-pill testnet">Testnet</span>
          </p>
        </div>
        <button type="button" class="bridge-close" @click="emit('close')" aria-label="Close">×</button>
      </div>

      <!-- Mainnet / Pause Banner -->
      <div v-if="bridgeInfo && bridgeInfo.paused" class="bridge-banner danger">
        Bridge is temporarily paused by the Proof-of-Reserves guard{{ bridgeInfo.pauseReason?.trim() ? `: ${bridgeInfo.pauseReason.trim()}` : '.' }}
      </div>
      <div v-else-if="bridgeInfo && bridgeInfo.isMainnet && !bridgeInfo.ready" class="bridge-banner warn">
        BSC Mainnet bridge is not enabled yet. Your mainnet funds are protected.
      </div>

      <!-- Navigation Tabs -->
      <div class="bridge-tabs">
        <button type="button" :class="{ active: activeTab === 'deposit' }" @click="activeTab = 'deposit'">Deposit</button>
        <button type="button" :class="{ active: activeTab === 'withdraw' }" @click="activeTab = 'withdraw'">Withdraw</button>
        <button type="button" :class="{ active: activeTab === 'reserves' }" @click="openReservesTab">Reserves &amp; History</button>
      </div>

      <!-- TAB 1: DEPOSIT (BSC -> SIRIUS) -->
      <div v-if="activeTab === 'deposit'" class="bridge-body">
        <div class="field-row">
          <label class="field-label">Asset</label>
          <div class="asset-pills">
            <button type="button" :class="{ active: token === 'USDT' }" @click="token = 'USDT'">USDT (BEP-20)</button>
            <button type="button" :class="{ active: token === 'BNB' }" @click="token = 'BNB'">BNB (Native)</button>
          </div>
        </div>

        <div class="mode-toggle">
          <button type="button" :class="{ active: depositMode === 'direct' }" @click="depositMode = 'direct'">
            Direct Address (No MetaMask)
          </button>
          <button type="button" :class="{ active: depositMode === 'metamask' }" @click="depositMode = 'metamask'">
            MetaMask
          </button>
        </div>

        <!-- Mode A: Keyless CREATE2 Personal Deposit Address -->
        <div v-if="depositMode === 'direct'" class="card-box">
          <div class="card-label">Your personal {{ bridgeInfo?.bsc?.networkName || 'BSC' }} deposit address</div>
          <div v-if="personalDeposit?.depositAddress" class="addr-row">
            <code class="addr-code">{{ personalDeposit.depositAddress }}</code>
            <button type="button" class="mini-btn" @click="copyText(personalDeposit.depositAddress)">
              {{ copiedAddr ? 'Copied' : 'Copy' }}
            </button>
          </div>
          <div v-else class="muted-note">
            {{
              !siriusAddress
                ? 'Connect or unlock a Sirius wallet first to generate your personal deposit address.'
                : 'Keyless deposit address will activate as soon as the BSC Vault & Forwarder Factory are deployed for this network.'
            }}
          </div>
          <p class="help-text">
            Send <strong>{{ token }}</strong> on <strong>{{ bridgeInfo?.bsc?.networkName || 'BSC' }}</strong> from Binance, Trust Wallet, or any wallet.
            No memo required. Deposits are free ({{ activeTokenMeta?.minDeposit ?? (token === 'BNB' ? 0.01 : 10) }} {{ token }} minimum) and credit to
            <span class="mono">{{ shortAddr(siriusAddress) }}</span> after {{ bridgeInfo?.bsc?.minConfirmations || 15 }} confirmations.
            <span v-if="(bridgeInfo?.sirius?.welcomeGasXpx ?? 0) > 0">
              New Sirius wallets (&lt; 2 XPX) automatically receive <strong>{{ bridgeInfo.sirius.welcomeGasXpx }} XPX</strong> for network fees with their first deposit.
            </span>
          </p>

          <div class="verify-box">
            <label class="field-label">Already sent? Track by BSC transaction hash</label>
            <div class="verify-row">
              <input
                v-model="manualBscTxHash"
                type="text"
                class="text-input mono"
                placeholder="0x..."
              />
              <button
                type="button"
                class="action-btn secondary"
                :disabled="verifyingDeposit || !manualBscTxHash.trim()"
                @click="verifyManualDeposit"
              >
                {{ verifyingDeposit ? 'Checking...' : 'Verify' }}
              </button>
            </div>
          </div>
        </div>

        <!-- Mode B: MetaMask Direct Contract Call -->
        <div v-else class="card-box">
          <div class="field-row">
            <label class="field-label">Amount ({{ token }})</label>
            <input
              v-model="depositAmount"
              type="number"
              min="0"
              step="any"
              class="text-input mono"
              :placeholder="token === 'BNB' ? '0.05' : '50'"
            />
          </div>
          <div class="summary-grid">
            <div class="summary-row">
              <span>Destination (Sirius)</span>
              <span class="mono">{{ shortAddr(siriusAddress) || '—' }}</span>
            </div>
            <div class="summary-row">
              <span>Bridge Deposit Fee</span>
              <span class="text-green">Free (0%)</span>
            </div>
            <div v-if="activeTokenMeta?.maxTotalDeposit > 0" class="summary-row">
              <span>Vault Total Deposit Cap (TVL)</span>
              <span class="mono">{{ activeTokenMeta.maxTotalDeposit }} {{ token }}</span>
            </div>
            <div class="summary-row">
              <span>BSC Vault Contract</span>
              <span class="mono">{{ shortAddr(bridgeInfo?.bsc?.vaultAddress) || 'Not deployed yet' }}</span>
            </div>
          </div>
          <button
            type="button"
            class="action-btn primary full"
            :disabled="depositingMetaMask || !bridgeInfo?.contractsDeployed || bridgeInfo?.paused"
            @click="depositViaMetaMask"
          >
            {{ depositingMetaMask ? 'Confirming in MetaMask...' : `Deposit ${depositAmount || '0'} ${token} via MetaMask` }}
          </button>
        </div>

        <div v-if="statusNotice" class="status-msg" :class="statusNoticeType">{{ statusNotice }}</div>
      </div>

      <!-- TAB 2: WITHDRAW (SIRIUS -> BSC) -->
      <div v-if="activeTab === 'withdraw'" class="bridge-body">
        <div class="field-row">
          <label class="field-label">Asset</label>
          <div class="asset-pills">
            <button type="button" :class="{ active: token === 'USDT' }" @click="selectWithdrawToken('USDT')">
              wUSDT ({{ Number(usdtBalance ?? 0).toFixed(2) }})
            </button>
            <button type="button" :class="{ active: token === 'BNB' }" @click="selectWithdrawToken('BNB')">
              wBNB ({{ Number(bnbBalance ?? 0).toFixed(4) }})
            </button>
          </div>
        </div>

        <div class="field-row">
          <div class="label-split">
            <label class="field-label">Amount ({{ token }})</label>
            <div class="pct-btns">
              <button type="button" @click="setWithdrawPct(0.25)">25%</button>
              <button type="button" @click="setWithdrawPct(0.5)">50%</button>
              <button type="button" @click="setWithdrawPct(1)">Max</button>
            </div>
          </div>
          <input
            v-model="withdrawAmount"
            type="number"
            min="0"
            step="any"
            class="text-input mono"
            :placeholder="token === 'BNB' ? '0.05' : '25'"
            @input="debouncedQuoteWithdraw"
          />
        </div>

        <div class="field-row">
          <label class="field-label">Destination {{ bridgeInfo?.bsc?.networkName || 'BSC' }} Address</label>
          <input
            v-model="bscRecipient"
            type="text"
            class="text-input mono"
            placeholder="0x..."
            @input="debouncedQuoteWithdraw"
          />
        </div>

        <!-- Always-visible Fee Breakdown (updates live as user types; preserves real submitted amounts while tracking) -->
        <div class="summary-grid">
          <div class="summary-row">
            <span>You send on Sirius</span>
            <span class="mono">{{ displayWithdrawSummary ? `${displayWithdrawSummary.grossFloat} ${displayWithdrawSummary.token}` : `0 ${token}` }}</span>
          </div>
          <div class="summary-row">
            <span>
              Bridge fee ({{ displayWithdrawSummary ? (Number(displayWithdrawSummary.feeBps ?? 0) / 100).toFixed(2) : (Number(activeTokenMeta?.feeBps ?? 15) / 100).toFixed(2) }}%, min {{ displayWithdrawSummary ? Number(displayWithdrawSummary.minFeeFloat ?? 0) : (activeTokenMeta?.minFee ?? (token === 'BNB' ? 0.002 : 1)) }} {{ displayWithdrawSummary?.token || token }})
            </span>
            <span class="mono">{{ displayWithdrawSummary ? `${Number(displayWithdrawSummary.feeFloat ?? 0)} ${displayWithdrawSummary.token}` : `0 ${token}` }}</span>
          </div>
          <div class="summary-row total">
            <span>You receive on BSC</span>
            <span v-if="withdrawQuote && !withdrawQuote.ok && withdrawQuote.error" class="mono error-text" style="font-size: 11px;">
              {{ withdrawQuote.error }}
            </span>
            <span v-else class="mono text-green">{{ displayWithdrawSummary ? `${displayWithdrawSummary.netFloat} ${displayWithdrawSummary.token}` : `0 ${token}` }}</span>
          </div>
        </div>

        <button
          type="button"
          class="action-btn primary full"
          :disabled="submittingWithdraw || !withdrawQuote?.ok || !bscRecipient.trim() || bridgeInfo?.paused"
          @click="submitSiriusWithdraw"
        >
          {{ submittingWithdraw ? 'Sending...' : `Withdraw ${withdrawAmount || '0'} ${token} to BSC` }}
        </button>

        <!-- Always-visible Live Withdrawal Status (updates in place with zero layout shift) -->
        <div class="card-box withdraw-progress-box">
          <div class="label-split" style="margin-bottom: 10px;">
            <span class="card-label" style="margin: 0;">
              {{ withdrawTracker ? `Withdrawal Status · ${withdrawTracker.amountText} ${withdrawTracker.token}` : 'Withdrawal Status' }}
            </span>
            <span class="mono" style="font-size: 11px; color: #94a3b8;">
              <template v-if="withdrawTracker">{{ withdrawTracker.bscConfirmed ? 'Done' : `${withdrawTrackerElapsedSec}s` }}</template>
              <template v-else>Ready</template>
            </span>
          </div>

          <div class="wp-steps">
            <div class="wp-step" :class="withdrawTracker ? (withdrawTracker.siriusConfirmed ? 'done' : 'active') : 'waiting'">
              <span class="wp-dot">{{ withdrawTracker?.siriusConfirmed ? '✓' : '' }}</span>
              <div class="wp-text">
                <div class="wp-title">
                  <template v-if="!withdrawTracker">Sirius chain · Waiting for withdrawal</template>
                  <template v-else-if="withdrawTracker.siriusConfirmed">Confirmed on Sirius chain</template>
                  <template v-else>Confirming on Sirius chain… ({{ withdrawTrackerElapsedSec }}s)</template>
                </div>
                <div v-if="withdrawTracker?.siriusConfirmed" class="wp-sub mono">
                  <a
                    :href="`${siriusExplorerTxBase}/${withdrawTracker.siriusTxHash}`"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="wp-link"
                  >
                    View on Sirius Explorer ({{ shortAddr(withdrawTracker.siriusTxHash) }}) ↗
                  </a>
                </div>
                <div v-else-if="withdrawTracker" class="wp-sub mono">{{ shortAddr(withdrawTracker.siriusTxHash) }}</div>
                <div v-else class="wp-sub">Enter amount &amp; BSC address above to start</div>
              </div>
            </div>

            <div class="wp-step" :class="withdrawTracker ? (withdrawTracker.bscConfirmed ? 'done' : (withdrawTracker.siriusConfirmed ? 'active' : 'waiting')) : 'waiting'">
              <span class="wp-dot">{{ withdrawTracker?.bscConfirmed ? '✓' : '' }}</span>
              <div class="wp-text">
                <div class="wp-title">
                  <template v-if="!withdrawTracker">BSC chain · Waiting for Sirius confirmation</template>
                  <template v-else-if="withdrawTracker.bscConfirmed">Confirmed on BSC chain</template>
                  <template v-else-if="withdrawTracker.bscTxHash">Confirming on BSC chain…</template>
                  <template v-else-if="withdrawTracker.siriusConfirmed">Sending {{ withdrawTracker.amountText }} {{ withdrawTracker.token }} to BSC…</template>
                  <template v-else>Waiting for Sirius confirmation</template>
                </div>
                <div v-if="withdrawTracker?.bscTxHash" class="wp-sub mono">
                  <a
                    :href="`${bscExplorerBase}/tx/${withdrawTracker.bscTxHash}`"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="wp-link"
                  >
                    View on BscScan ({{ shortAddr(withdrawTracker.bscTxHash) }}) ↗
                  </a>
                </div>
                <div v-else-if="withdrawTracker?.error" class="wp-sub error-text">
                  {{ withdrawTracker.error }}
                </div>
                <div v-else class="wp-sub mono">
                  {{ bscRecipient.trim() ? `Destination: ${shortAddr(bscRecipient.trim())}` : 'Delivered automatically to your BSC address' }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Self-Claim Escape Hatch if Proof is Ready -->
        <div v-if="latestWithdrawProof?.proof?.ok" class="card-box claim-box">
          <div class="card-label">
            {{ (bridgeInfo?.quorum?.threshold || 1) > 1 ? 'Validator Proof Ready' : 'Withdrawal Proof Ready' }}
          </div>
          <p class="help-text">
            {{
              (bridgeInfo?.quorum?.threshold || 1) > 1
                ? `Your Sirius withdrawal is verified by ${latestWithdrawProof.proof.quorumCount} validators.`
                : 'Your Sirius withdrawal is verified and signed.'
            }}
            You can wait for automatic delivery or claim directly on BSC via MetaMask right now.
          </p>
          <button
            type="button"
            class="action-btn secondary full"
            :disabled="claimingOnBsc"
            @click="claimWithdrawOnBsc(latestWithdrawProof.proof)"
          >
            {{ claimingOnBsc ? 'Claiming on BSC...' : 'Claim on BSC via MetaMask' }}
          </button>
        </div>

        <div v-if="statusNotice" class="status-msg" :class="statusNoticeType">{{ statusNotice }}</div>
      </div>

      <!-- TAB 3: PROOF OF RESERVES & TRANSFER HISTORY -->
      <div v-if="activeTab === 'reserves'" class="bridge-body">
        <div class="card-box">
          <div class="label-split" style="margin-bottom: 10px;">
            <span class="card-label" style="margin: 0;">Live 1:1 Proof of Reserves</span>
            <button type="button" class="mini-btn" @click="fetchReserves(true)" :disabled="loadingReserves">
              {{ loadingReserves ? 'Checking...' : 'Refresh' }}
            </button>
          </div>
          <div v-if="reservesReport" class="reserves-list">
            <div v-for="sym in ['USDT', 'BNB']" :key="sym" class="reserve-item">
              <div class="reserve-head">
                <strong>{{ sym }}</strong>
                <span
                  class="status-pill"
                  :class="reservesReport.assets?.[sym]?.solvent === true ? 'ok' : (reservesReport.assets?.[sym]?.solvent === false ? 'bad' : 'pending')"
                >
                  {{
                    reservesReport.assets?.[sym]?.solvent === true
                      ? `${reservesReport.assets?.[sym]?.coveragePct ?? 0}% Backed`
                      : reservesReport.assets?.[sym]?.solvent === false
                        ? 'Deficit Guard Active'
                        : 'Pending Vault Deploy'
                  }}
                </span>
              </div>
              <div class="reserve-nums mono">
                <span>BSC Vault: {{ reservesReport.assets?.[sym]?.bscReserveFloat ?? '—' }} {{ sym }}</span>
                <span>Sirius Supply: {{ reservesReport.assets?.[sym]?.siriusCirculatingFloat ?? '—' }} w{{ sym }}</span>
              </div>
            </div>
            <div class="explorer-links">
              <a v-if="safeReserveBscExplorerUrl" :href="safeReserveBscExplorerUrl" target="_blank" rel="noopener noreferrer">
                Verify BSC Vault ↗
              </a>
              <a v-if="safeReserveSiriusExplorerUrl" :href="safeReserveSiriusExplorerUrl" target="_blank" rel="noopener noreferrer">
                Verify Sirius Issuer ↗
              </a>
            </div>
          </div>
          <div v-else class="muted-note">Loading reserve snapshot...</div>
        </div>

        <div class="card-box">
          <div class="card-label">Recent Bridge Transfers</div>
          <div v-if="transfers.length === 0" class="muted-note">No bridge transfers recorded for this wallet yet.</div>
          <div v-else class="transfers-list">
            <div v-for="tr in transfers" :key="tr.transfer_id" class="transfer-row">
              <div class="transfer-main">
                <span class="dir-tag" :class="tr.direction === 'BSC_TO_SIRIUS' ? 'in' : 'out'">
                  {{ tr.direction === 'BSC_TO_SIRIUS' ? 'Deposit' : 'Withdraw' }}
                </span>
                <span class="mono">{{ ((Number.isFinite(Number(tr.amount_atomic)) ? Number(tr.amount_atomic) : 0) / 1e6).toFixed(tr.token === 'BNB' ? 4 : 2) }} {{ tr.token }}</span>
                <span class="status-tag">{{ tr.status }}</span>
              </div>
              <div class="transfer-meta mono">
                <span>Src: {{ shortAddr(tr.source_tx_hash) }}</span>
                <button
                  v-if="tr.direction === 'SIRIUS_TO_BSC' && tr.status === 'QUORUM_SIGNED' && tr.proof_json"
                  type="button"
                  class="mini-btn"
                  @click="claimWithdrawFromRow(tr)"
                >
                  Claim on BSC
                </button>
              </div>
            </div>
          </div>
        </div>

        <div v-if="statusNotice" class="status-msg" :class="statusNoticeType">{{ statusNotice }}</div>

        <!-- Environment-aware Sirius DEX Architecture Badge (presentation-only inline SVG) -->
        <div class="bridge-badge-wrap">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="180"
            height="220"
            viewBox="0 0 180 220"
            role="img"
            :aria-label="
              !bridgeInfo || typeof bridgeInfo.isMainnet !== 'boolean'
                ? 'Sirius DEX — Native Sirius L1, non-custodial, bridge network unknown or verifying'
                : bridgeInfo.isMainnet && bridgeInfo.ready
                  ? 'Sirius DEX — Native Sirius L1, non-custodial, capped beta; configured bridge architecture uses 48-hour admin timelock'
                  : bridgeInfo.isMainnet
                    ? 'Sirius DEX — Native Sirius L1, non-custodial, Mainnet pre-launch'
                    : 'Sirius DEX — Native Sirius L1, non-custodial, Testnet 2'
            "
          >
            <title>Sirius DEX — Native Sirius L1</title>
            <desc>Non-custodial native Sirius L1 DEX. Bridge network status reflects verified bridge configuration; Mainnet bridge architecture is configured with a 48-hour admin timelock.</desc>
            <rect x=".5" y=".5" width="179" height="219" rx="14" fill="#0B1220" stroke="#294253" />
            <g transform="translate(46 22) scale(1.375)">
              <path d="M32 5 41 25 34 29 26 21Z M59 32 39 41 35 34 43 26Z" fill="#38BDF8" />
              <path d="M32 59 23 39 30 35 38 43Z M5 32 25 23 29 30 21 38Z" fill="#22D3EE" />
            </g>
            <g font-family="system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" text-anchor="middle">
              <text x="90" y="127" font-size="22" font-weight="700" letter-spacing=".8" fill="#F2F5F8">SIRIUS DEX</text>
              <text x="90" y="144" font-size="11" font-weight="600" letter-spacing=".65" fill="#22D3EE">NATIVE SIRIUS L1</text>
              <path d="M16 156H164" stroke="#294253" />
              <text x="90" y="173" font-size="10.5" font-weight="600" fill="#D6E4ED">NON-CUSTODIAL</text>
              <text x="90" y="189" font-size="11" font-weight="700" letter-spacing=".6" fill="#38BDF8">
                {{
                  !bridgeInfo || typeof bridgeInfo.isMainnet !== 'boolean'
                    ? 'NETWORK UNKNOWN'
                    : bridgeInfo.isMainnet && bridgeInfo.ready
                      ? 'CAPPED BETA'
                      : bridgeInfo.isMainnet
                        ? 'MAINNET PRE-LAUNCH'
                        : 'TESTNET 2'
                }}
              </text>
              <text
                v-if="!bridgeInfo || typeof bridgeInfo.isMainnet !== 'boolean'"
                x="90"
                y="206"
                font-size="8.5"
                font-weight="600"
                fill="#B5C0CC"
              >
                VERIFYING BRIDGE CONFIG
              </text>
              <text
                v-else-if="bridgeInfo.isMainnet && bridgeInfo.ready"
                x="90"
                y="206"
                font-size="8.5"
                font-weight="600"
                fill="#B5C0CC"
              >
                48h TIMELOCK ARCHITECTURE
              </text>
            </g>
          </svg>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue';
// Native fetch JSON helper (eliminates undeclared phantom axios dependency — Review H-2)
async function bridgeFetchJson(
  method: 'GET' | 'POST',
  url: string,
  options: { params?: Record<string, any>; body?: any; timeout?: number } = {}
): Promise<{ data: any; status: number }> {
  let finalUrl = url;
  if (options.params && Object.keys(options.params).length > 0) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(options.params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    const qsStr = qs.toString();
    if (qsStr) finalUrl += (finalUrl.includes('?') ? '&' : '?') + qsStr;
  }
  const controller = new AbortController();
  const timeoutMs = Number(options.timeout || 10000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(finalUrl, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
      signal: controller.signal,
    });
    let data: any = null;
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      const err: any = new Error(data?.error || `HTTP ${res.status}`);
      err.response = { status: res.status, data };
      throw err;
    }
    return { data, status: res.status };
  } finally {
    clearTimeout(timer);
  }
}
import { ethers } from 'ethers';
import { validateSiriusDepositAddress } from '../siriusAddressValidation';
import {
  PINNED_VAULT_ABI,
  computeCanonicalPersonalDepositAddress,
  inferSiriusNetTypeFromAddress,
  resolveCanonicalBridgePins,
  sanitizeExplorerUrl,
  verifyBridgeInfoAgainstPins,
} from '../canonicalBridgePins';

const props = defineProps<{
  visible: boolean;
  apiBase: string;
  siriusAddress: string;
  usdtBalance: number;
  bnbBalance: number;
  signAndSendSiriusTransfer: (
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
  ) => Promise<{ txHash: string }>;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'transfer-submitted'): void;
}>();

const activeTab = ref<'deposit' | 'withdraw' | 'reserves'>('deposit');
const token = ref<'USDT' | 'BNB'>('USDT');
const depositMode = ref<'direct' | 'metamask'>('direct');

const bridgeInfo = ref<any>(null);
const personalDeposit = ref<any>(null);
const reservesReport = ref<any>(null);
const transfers = ref<any[]>([]);

const depositAmount = ref<string>('50');
const manualBscTxHash = ref<string>('');
const withdrawAmount = ref<string>('');
const bscRecipient = ref<string>('');
const withdrawQuote = ref<any>(null);
const latestWithdrawProof = ref<any>(null);

const copiedAddr = ref<boolean>(false);
const verifyingDeposit = ref<boolean>(false);
const depositingMetaMask = ref<boolean>(false);
const submittingWithdraw = ref<boolean>(false);
const claimingOnBsc = ref<boolean>(false);
const loadingReserves = ref<boolean>(false);

const statusNotice = ref<string>('');
const statusNoticeType = ref<'info' | 'success' | 'error'>('info');
const withdrawTracker = ref<{
  siriusTxHash: string;
  amountText: string;
  token: string;
  recipient: string;
  grossFloat: number;
  feeFloat: number;
  netFloat: number;
  feeBps: number;
  minFeeFloat: number;
  startedAtMs: number;
  siriusConfirmed: boolean;
  bscTxHash: string | null;
  bscConfirmed: boolean;
  error: string | null;
} | null>(null);

const displayWithdrawSummary = computed(() => {
  if (withdrawQuote.value?.ok) {
    return {
      token: withdrawQuote.value.token || token.value,
      grossFloat: withdrawQuote.value.grossFloat,
      feeFloat: withdrawQuote.value.feeFloat,
      netFloat: withdrawQuote.value.netFloat,
      feeBps: withdrawQuote.value.feeBps,
      minFeeFloat: withdrawQuote.value.minFeeFloat,
    };
  }
  if (!String(withdrawAmount.value || '').trim() && withdrawTracker.value && withdrawTracker.value.token === token.value) {
    return {
      token: withdrawTracker.value.token,
      grossFloat: withdrawTracker.value.grossFloat,
      feeFloat: withdrawTracker.value.feeFloat,
      netFloat: withdrawTracker.value.netFloat,
      feeBps: withdrawTracker.value.feeBps,
      minFeeFloat: withdrawTracker.value.minFeeFloat,
    };
  }
  return null;
});
const withdrawTrackerNowMs = ref<number>(Date.now());
let withdrawClockTimer: any = null;
let quoteTimer: any = null;
let withdrawPollTimer: any = null;
let copyResetTimer: any = null;
let quoteReqSeq = 0;
let withdrawPollSeq = 0;
let isBridgeModalAlive = true;

const withdrawTrackerElapsedSec = computed(() => {
  if (!withdrawTracker.value) return 0;
  return Math.max(1, Math.floor((withdrawTrackerNowMs.value - withdrawTracker.value.startedAtMs) / 1000));
});

const bscExplorerBase = computed(() => {
  const fromCfg = sanitizeExplorerUrl(bridgeInfo.value?.bsc?.explorerUrl, 'bsc').replace(/\/$/, '');
  if (fromCfg) return fromCfg;
  return Number(bridgeInfo.value?.bsc?.chainId) === 56 ? 'https://bscscan.com' : 'https://testnet.bscscan.com';
});

const safeReserveBscExplorerUrl = computed(() => sanitizeExplorerUrl(reservesReport.value?.bscExplorerUrl, 'bsc'));
const safeReserveSiriusExplorerUrl = computed(() => sanitizeExplorerUrl(reservesReport.value?.siriusExplorerUrl, 'sirius'));

const siriusExplorerTxBase = computed(() => {
  return Number(bridgeInfo.value?.sirius?.networkType) === 184
    ? 'https://explorer.xpxsirius.io/#/tx'
    : 'https://proximax-foundry.github.io/web-explorer-vuejs/#/tx';
});

function stopWithdrawClock() {
  if (withdrawClockTimer) {
    clearInterval(withdrawClockTimer);
    withdrawClockTimer = null;
  }
}

function startWithdrawClock() {
  stopWithdrawClock();
  withdrawTrackerNowMs.value = Date.now();
  withdrawClockTimer = setInterval(() => {
    withdrawTrackerNowMs.value = Date.now();
    if (!withdrawTracker.value || withdrawTracker.value.bscConfirmed) {
      stopWithdrawClock();
    }
  }, 1000);
}

/**
 * Pure string -> BigInt quantization to 6 decimals (exact 1e12 wei multiples), avoiding IEEE-754 float drift.
 * Accepts leading-dot decimals (".5") and refuses > 6 fractional digits instead of silently truncating.
 */
function parseQuantizedWei(rawInput: string): bigint {
  let s = String(rawInput ?? '').trim();
  if (s.startsWith('.')) s = '0' + s;
  if (!/^\d+(?:\.\d+)?$/.test(s)) return BigInt(0);
  const [intPart, fracPart = ''] = s.split('.');
  if (fracPart.length > 6) {
    throw new Error('Bridge amounts support up to 6 decimal places (e.g. 0.123456).');
  }
  const paddedFrac = (fracPart + '000000').slice(0, 6);
  return ethers.parseEther(`${intPart}.${paddedFrac}`);
}

onUnmounted(() => {
  isBridgeModalAlive = false;
  stopWithdrawClock();
  if (quoteTimer) clearTimeout(quoteTimer);
  if (withdrawPollTimer) clearTimeout(withdrawPollTimer);
  if (copyResetTimer) clearTimeout(copyResetTimer);
});

const activeTokenMeta = computed(() => {
  return (bridgeInfo.value?.tokens || []).find((t: any) => t.symbol === token.value) || null;
});

function setNotice(msg: string, type: 'info' | 'success' | 'error' = 'info') {
  statusNotice.value = msg;
  statusNoticeType.value = type;
}

function shortAddr(val?: string | null): string {
  if (!val) return '';
  if (val.length <= 14) return val;
  return `${val.slice(0, 8)}...${val.slice(-6)}`;
}

async function copyText(val: string) {
  try {
    await navigator.clipboard.writeText(val);
    if (!isBridgeModalAlive) return;
    copiedAddr.value = true;
    if (copyResetTimer) clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      copiedAddr.value = false;
      copyResetTimer = null;
    }, 1800);
  } catch (_) {}
}

let bridgeLoadSeq = 0;
let transfersReqSeq = 0;

async function loadBridgeData() {
  if (!props.apiBase) return;
  const reqSeq = ++bridgeLoadSeq;
  const reqApiBase = props.apiBase;
  const reqSiriusAddr = props.siriusAddress;
  statusNotice.value = '';
  let expectedNetType: 168 | 184 = 168;
  try {
    if (reqSiriusAddr) {
      expectedNetType = inferSiriusNetTypeFromAddress(reqSiriusAddr);
    }
  } catch (e: any) {
    bridgeInfo.value = null;
    personalDeposit.value = null;
    setNotice(e?.message || 'Invalid active Sirius wallet address.', 'error');
    return;
  }

  try {
    const infoRes = await bridgeFetchJson('GET', `${reqApiBase}/api/bridge/info`, { timeout: 6000 });
    if (!isBridgeModalAlive || reqSeq !== bridgeLoadSeq || props.apiBase !== reqApiBase) return;
    if (!reqSiriusAddr && Number(infoRes.data?.sirius?.networkType) === 184) {
      expectedNetType = 184;
    }
    // Hunt #11 C-1: Cross-verify /api/bridge/info against client-pinned bridge contracts & mosaics!
    if (expectedNetType !== 184 || infoRes.data?.ready) {
      verifyBridgeInfoAgainstPins(infoRes.data, expectedNetType);
    }
    bridgeInfo.value = infoRes.data;
  } catch (err: any) {
    if (!isBridgeModalAlive || reqSeq !== bridgeLoadSeq) return;
    bridgeInfo.value = null;
    personalDeposit.value = null;
    setNotice(err?.response?.data?.error || err?.message || 'Could not load or verify bridge configuration.', 'error');
    return;
  }

  if (reqSiriusAddr) {
    const addrCheck = validateSiriusDepositAddress(reqSiriusAddr, expectedNetType);
    if (!addrCheck.valid || !addrCheck.address) {
      personalDeposit.value = null;
      setNotice(addrCheck.error || 'Invalid Sirius deposit address checksum.', 'error');
      return;
    }
    if (expectedNetType === 184 && !bridgeInfo.value?.ready) {
      personalDeposit.value = null;
      fetchTransfers();
      return;
    }
    let pinnedCreate2DepositAddr = '';
    try {
      pinnedCreate2DepositAddr = computeCanonicalPersonalDepositAddress(addrCheck.address, expectedNetType);
    } catch (pinErr: any) {
      personalDeposit.value = null;
      setNotice(pinErr?.message || 'Unable to verify canonical bridge deposit address locally.', 'error');
      return;
    }
    try {
      const depRes = await bridgeFetchJson('GET', `${reqApiBase}/api/bridge/deposit-address`, {
        params: { siriusAddress: addrCheck.address },
        timeout: 6000,
      });
      if (!isBridgeModalAlive || reqSeq !== bridgeLoadSeq || props.siriusAddress !== reqSiriusAddr) return;
      const srvDepositAddr = String(depRes.data?.depositAddress || '').trim();
      if (!srvDepositAddr || srvDepositAddr.toLowerCase() !== pinnedCreate2DepositAddr.toLowerCase()) {
        personalDeposit.value = null;
        setNotice(
          'Security refusal: server personal deposit address did not match locally derived CREATE2 forwarder address.',
          'error'
        );
        return;
      }
      personalDeposit.value = {
        ...depRes.data,
        depositAddress: pinnedCreate2DepositAddr,
      };
    } catch (_) {
      if (!isBridgeModalAlive || reqSeq !== bridgeLoadSeq || props.siriusAddress !== reqSiriusAddr) return;
      personalDeposit.value = null;
    }
    fetchTransfers();
  } else {
    personalDeposit.value = null;
  }
}

async function fetchReserves(force = false) {
  if (!props.apiBase) return;
  loadingReserves.value = true;
  try {
    const res = await bridgeFetchJson('GET', `${props.apiBase}/api/bridge/reserves`, {
      params: force ? { refresh: '1' } : {},
      timeout: 8000,
    });
    if (!isBridgeModalAlive) return;
    reservesReport.value = res.data;
  } catch (_) {} finally {
    loadingReserves.value = false;
  }
}

async function fetchTransfers() {
  if (!props.apiBase || !props.siriusAddress) return;
  const reqSeq = ++transfersReqSeq;
  const reqAddr = props.siriusAddress;
  try {
    const res = await bridgeFetchJson('GET', `${props.apiBase}/api/bridge/transfers`, {
      params: { address: reqAddr, limit: 20 },
      timeout: 6000,
    });
    if (!isBridgeModalAlive || reqSeq !== transfersReqSeq || props.siriusAddress !== reqAddr) return;
    transfers.value = Array.isArray(res.data?.transfers) ? res.data.transfers : [];
  } catch (_) {}
}

function openReservesTab() {
  activeTab.value = 'reserves';
  fetchReserves(false);
  fetchTransfers();
}

function selectWithdrawToken(sym: 'USDT' | 'BNB') {
  token.value = sym;
  withdrawQuote.value = null;
  if (withdrawAmount.value) debouncedQuoteWithdraw();
}

function setWithdrawPct(pct: number) {
  const bal = token.value === 'BNB' ? props.bnbBalance : props.usdtBalance;
  const val = Math.floor(bal * pct * 1_000_000) / 1_000_000;
  withdrawAmount.value = val > 0 ? String(val) : '';
  debouncedQuoteWithdraw();
}

function debouncedQuoteWithdraw() {
  if (quoteTimer) clearTimeout(quoteTimer);
  quoteTimer = setTimeout(fetchWithdrawQuote, 250);
}

async function fetchWithdrawQuote() {
  if (!props.apiBase) return;
  const reqSeq = ++quoteReqSeq;
  const reqToken = token.value;
  const reqAmount = String(withdrawAmount.value);
  const amt = Number(reqAmount);
  if (!Number.isFinite(amt) || amt <= 0) {
    withdrawQuote.value = null;
    return;
  }
  try {
    const res = await bridgeFetchJson('POST', `${props.apiBase}/api/bridge/withdraw/quote`, {
      body: {
        token: reqToken,
        amount: reqAmount,
      },
    });
    if (reqSeq !== quoteReqSeq || !isBridgeModalAlive) return;
    withdrawQuote.value = res.data;
  } catch (err: any) {
    if (reqSeq !== quoteReqSeq || !isBridgeModalAlive) return;
    withdrawQuote.value = err?.response?.data || { ok: false, error: 'Invalid withdrawal amount' };
  }
}

async function verifyManualDeposit() {
  if (!props.apiBase || !manualBscTxHash.value.trim()) return;
  verifyingDeposit.value = true;
  setNotice('');
  try {
    const res = await bridgeFetchJson('POST', `${props.apiBase}/api/bridge/deposit/verify`, {
      body: {
        bscTxHash: manualBscTxHash.value.trim(),
      },
    });
    const d = res.data;
    setNotice(
      d.finalConfirmed
        ? `Deposit confirmed (${d.confirmations}/${d.requiredConfirmations} blocks) and queued for Sirius settlement.`
        : `Deposit detected (${d.confirmations}/${d.requiredConfirmations} BSC confirmations).`,
      'success'
    );
    fetchTransfers();
  } catch (err: any) {
    setNotice(err?.response?.data?.error || err.message || 'Verification failed', 'error');
  } finally {
    verifyingDeposit.value = false;
  }
}

async function ensureMetaMaskOnBsc(pinnedChainId?: number): Promise<ethers.Signer> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error('MetaMask is not installed. Use Direct Address mode instead.');
  const targetChainId = Number(pinnedChainId ?? bridgeInfo.value?.bsc?.chainId);
  if (targetChainId !== 56 && targetChainId !== 97) {
    throw new Error('Bridge network configuration is still loading — please refresh and try again.');
  }
  const hexChainId = '0x' + targetChainId.toString(16);
  await eth.request({ method: 'eth_requestAccounts' });
  const accounts = await eth.request({ method: 'eth_accounts' });
  if (!Array.isArray(accounts) || !accounts.length) {
    throw new Error('No MetaMask account selected. Please unlock MetaMask and select an account.');
  }
  const readChainHex = async () => {
    const raw = await eth.request({ method: 'eth_chainId' });
    return typeof raw === 'number' ? '0x' + raw.toString(16) : String(raw || '').trim().toLowerCase();
  };
  if ((await readChainHex()) !== hexChainId.toLowerCase()) {
    try {
      await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexChainId }] });
    } catch (switchErr: any) {
      const code = Number(switchErr?.code ?? switchErr?.data?.originalError?.code);
      if (code === 4902 || code === -32603) {
        const chainParams =
          targetChainId === 56
            ? {
                chainId: '0x38',
                chainName: 'BNB Smart Chain',
                nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
                rpcUrls: ['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com'],
                blockExplorerUrls: ['https://bscscan.com'],
              }
            : {
                chainId: '0x61',
                chainName: 'BNB Smart Chain Testnet',
                nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
                rpcUrls: ['https://bsc-testnet-rpc.publicnode.com', 'https://data-seed-prebsc-1-s1.binance.org:8545'],
                blockExplorerUrls: ['https://testnet.bscscan.com'],
              };
        await eth.request({ method: 'wallet_addEthereumChain', params: [chainParams] });
      } else {
        throw switchErr;
      }
    }
  }
  // Strictly re-verify BOTH EIP-1193 eth_chainId AND ethers BrowserProvider network before signing!
  const postHex = await readChainHex();
  if (postHex !== hexChainId.toLowerCase()) {
    throw new Error(`MetaMask is still on chain ${postHex} instead of BSC (${hexChainId}) — transaction refused.`);
  }
  const provider = new ethers.BrowserProvider(eth);
  const net = await provider.getNetwork();
  if (net.chainId !== BigInt(targetChainId)) {
    throw new Error(`MetaMask provider chain mismatch (${net.chainId.toString()} !== ${targetChainId}) — transaction refused.`);
  }
  return await provider.getSigner();
}

async function depositViaMetaMask() {
  if (depositingMetaMask.value) return;
  if (!bridgeInfo.value?.bsc?.vaultAddress || !props.siriusAddress) return;
  const reqSiriusAddr = props.siriusAddress;
  let pins: ReturnType<typeof resolveCanonicalBridgePins>;
  try {
    const activeNetType = inferSiriusNetTypeFromAddress(reqSiriusAddr);
    pins = verifyBridgeInfoAgainstPins(bridgeInfo.value, activeNetType);
  } catch (pinErr: any) {
    setNotice(pinErr?.message || 'Security refusal: bridge configuration failed client pin verification.', 'error');
    return;
  }
  const addrCheck = validateSiriusDepositAddress(reqSiriusAddr, pins.siriusNetworkType);
  if (!addrCheck.valid || !addrCheck.address) {
    setNotice(addrCheck.error || 'Invalid Sirius deposit address checksum — deposit refused.', 'error');
    return;
  }
  const validatedSiriusAddr = addrCheck.address;
  const reqToken = token.value;
  const reqDepositAmount = String(depositAmount.value ?? '').trim();
  const minDepositFloat = Number(activeTokenMeta.value?.minDeposit || 0);
  depositingMetaMask.value = true;
  setNotice('');
  try {
    const amountWei = parseQuantizedWei(reqDepositAmount);
    if (amountWei <= BigInt(0)) throw new Error('Enter a valid deposit amount');
    if (minDepositFloat > 0 && Number(reqDepositAmount) < minDepositFloat) {
      throw new Error(`Minimum ${reqToken} deposit is ${minDepositFloat} ${reqToken}`);
    }

    const signer = await ensureMetaMaskOnBsc(pins.bscChainId);
    if (!isBridgeModalAlive || !props.visible || props.siriusAddress !== reqSiriusAddr || token.value !== reqToken) {
      throw new Error('Bridge modal state changed during MetaMask confirmation — please retry.');
    }
    const vault = new ethers.Contract(pins.bscVaultAddress, PINNED_VAULT_ABI, signer);

    let tx: any;
    if (reqToken === 'BNB') {
      tx = await vault.depositBNB(validatedSiriusAddr, { value: amountWei });
    } else {
      const usdtAddr = pins.bscUsdtAddress;
      const erc20 = new ethers.Contract(
        usdtAddr,
        ['function approve(address spender, uint256 value) external returns (bool)'],
        signer
      );
      setNotice('Step 1/2: Approve exact USDT amount in MetaMask...', 'info');
      const appTx = await erc20.approve(pins.bscVaultAddress, amountWei);
      const appRec = await appTx.wait();
      if (!appRec || appRec.status !== 1) throw new Error('USDT approval transaction failed on BSC');
      // Re-verify BSC chainId & modal state between Step 1 (approve) and Step 2 (depositToken)!
      const signerStep2 = await ensureMetaMaskOnBsc(pins.bscChainId);
      if (!isBridgeModalAlive || !props.visible || props.siriusAddress !== reqSiriusAddr || token.value !== reqToken) {
        throw new Error('Bridge modal state changed between approval and deposit — please retry.');
      }
      const vaultStep2 = new ethers.Contract(pins.bscVaultAddress, PINNED_VAULT_ABI, signerStep2);
      setNotice('Step 2/2: Confirm USDT deposit in MetaMask...', 'info');
      tx = await vaultStep2.depositToken(usdtAddr, amountWei, validatedSiriusAddr);
    }

    setNotice(`Sent on BSC (${shortAddr(tx.hash)}). Waiting for receipt...`, 'info');
    const depRec = await tx.wait();
    if (!depRec || depRec.status !== 1) throw new Error('Deposit transaction reverted on BSC');
    manualBscTxHash.value = tx.hash;
    await verifyManualDeposit();
    emit('transfer-submitted');
  } catch (err: any) {
    setNotice(err?.shortMessage || err?.message || 'MetaMask deposit failed', 'error');
  } finally {
    depositingMetaMask.value = false;
  }
}

async function submitSiriusWithdraw() {
  if (submittingWithdraw.value) return;
  if (!props.apiBase) return;
  const reqToken = token.value;
  const reqSiriusAddr = props.siriusAddress;
  const reqWithdrawAmountStr = String(withdrawAmount.value ?? '').trim();
  submittingWithdraw.value = true;
  latestWithdrawProof.value = null;
  setNotice('');
  try {
    const recipient = bscRecipient.value.trim();
    if (!ethers.isAddress(recipient) || /^0x0{40}$/i.test(recipient)) {
      throw new Error('Enter a valid non-zero BSC recipient address (0x...)');
    }
    const expectedAmtWei = parseQuantizedWei(reqWithdrawAmountStr);
    const expectedAmountAtomic = expectedAmtWei / BigInt(1_000_000_000_000);
    const requestedWithdrawFloat = Number(reqWithdrawAmountStr);
    if (!Number.isFinite(requestedWithdrawFloat) || requestedWithdrawFloat <= 0 || expectedAmountAtomic <= BigInt(0)) {
      throw new Error('Enter a valid withdrawal amount');
    }
    const availableBal = reqToken === 'BNB' ? Number(props.bnbBalance || 0) : Number(props.usdtBalance || 0);
    if (requestedWithdrawFloat > availableBal + 1e-9) {
      throw new Error(`Insufficient ${reqToken} balance (available: ${availableBal.toFixed(reqToken === 'BNB' ? 6 : 2)} ${reqToken})`);
    }
    const instrRes = await bridgeFetchJson('POST', `${props.apiBase}/api/bridge/withdraw/quote`, {
      body: {
        token: reqToken,
        amount: reqWithdrawAmountStr,
        bscRecipient: recipient,
      },
    });
    if (
      !isBridgeModalAlive ||
      !props.visible ||
      token.value !== reqToken ||
      props.siriusAddress !== reqSiriusAddr ||
      String(withdrawAmount.value ?? '').trim() !== reqWithdrawAmountStr
    ) {
      throw new Error('Wallet account, token, or amount changed during withdrawal quote — please retry.');
    }
    if (!instrRes.data?.ok || !instrRes.data?.siriusTransfer) {
      throw new Error(instrRes.data?.error || 'Could not prepare withdrawal');
    }
    if (
      withdrawQuote.value?.ok &&
      (
        String(instrRes.data.quote.token || reqToken) !== String(withdrawQuote.value.token || reqToken) ||
        Number(instrRes.data.quote.grossFloat) !== Number(withdrawQuote.value.grossFloat) ||
        Number(instrRes.data.quote.feeFloat) !== Number(withdrawQuote.value.feeFloat) ||
        Number(instrRes.data.quote.netFloat) !== Number(withdrawQuote.value.netFloat)
      )
    ) {
      withdrawQuote.value = instrRes.data.quote;
      throw new Error('Bridge quote updated — please review the updated quote and click Withdraw again.');
    }
    const activeNetType = inferSiriusNetTypeFromAddress(reqSiriusAddr);
    const pins = verifyBridgeInfoAgainstPins(bridgeInfo.value, activeNetType);
    const expectedMosaicId = reqToken === 'BNB' ? pins.bnbMosaicId : pins.usdtMosaicId;
    const expectedConstraints = {
      token: reqToken,
      recipientAddress: pins.siriusBridgeAddress,
      mosaicId: expectedMosaicId,
      amountAtomic: expectedAmountAtomic.toString(),
      bscRecipient: recipient,
    };
    const { txHash } = await props.signAndSendSiriusTransfer(instrRes.data.siriusTransfer, expectedConstraints);
    const submittedQuote = instrRes.data.quote;
    const withdrawnNetFloat = submittedQuote.netFloat;
    const withdrawnToken = reqToken;
    withdrawAmount.value = '';
    withdrawQuote.value = null;
    latestWithdrawProof.value = null;
    setNotice('');
    withdrawTracker.value = {
      siriusTxHash: txHash,
      amountText: String(withdrawnNetFloat),
      token: withdrawnToken,
      recipient,
      grossFloat: Number(submittedQuote.grossFloat ?? requestedWithdrawFloat),
      feeFloat: Number(submittedQuote.feeFloat ?? 0),
      netFloat: Number(submittedQuote.netFloat ?? 0),
      feeBps: Number(submittedQuote.feeBps ?? activeTokenMeta.value?.feeBps ?? 15),
      minFeeFloat: Number(submittedQuote.minFeeFloat ?? activeTokenMeta.value?.minFee ?? (withdrawnToken === 'BNB' ? 0.002 : 1)),
      startedAtMs: Date.now(),
      siriusConfirmed: false,
      bscTxHash: null,
      bscConfirmed: false,
      error: null,
    };
    startWithdrawClock();
    emit('transfer-submitted');

    // Live poller: tracks Sirius confirmation first, then BSC delivery & confirmation (every 5s up to 5 min)
    if (withdrawPollTimer) clearTimeout(withdrawPollTimer);
    const pollSeq = ++withdrawPollSeq;
    let pollAttempts = 0;
    const targetTransferId = `OUT:${String(txHash || '').toUpperCase()}`;
    const pollVerifyWithdraw = async () => {
      if (!isBridgeModalAlive || !props.visible || pollSeq !== withdrawPollSeq) return;
      pollAttempts += 1;
      try {
        // 1. Check Sirius L1 confirmation quickly if not yet confirmed on Sirius
        if (withdrawTracker.value && !withdrawTracker.value.siriusConfirmed) {
          try {
            const stRes = await bridgeFetchJson('GET', `${props.apiBase}/api/l1-exchange/tx-status`, {
              params: { hash: txHash },
              timeout: 6000,
            });
            if (stRes.data?.stage === 'confirmed' && withdrawTracker.value) {
              withdrawTracker.value.siriusConfirmed = true;
            }
          } catch (_) {}
        }

        // 2. Ask bridge to verify / sign / release once Sirius is confirmed (or after 10s)
        if (withdrawTracker.value?.siriusConfirmed || pollAttempts >= 2) {
          try {
            const vRes = await bridgeFetchJson('POST', `${props.apiBase}/api/bridge/withdraw/verify`, {
              body: { siriusTxHash: txHash },
            });
            if (!isBridgeModalAlive || pollSeq !== withdrawPollSeq) return;
            const vd = vRes.data || {};
            const tr = vd.transfer || vd;
            const trStatus = String(tr.status || vd.status || '').toUpperCase();
            const trBscHash = tr.dest_tx_hash || tr.bscTxHash || vd.bscTxHash || vd.destTxHash || null;
            if (withdrawTracker.value) {
              if (trStatus === 'BURNED' || trStatus === 'QUORUM_SIGNED' || trStatus === 'SIGNED' || trStatus === 'RELAYED' || trStatus === 'COMPLETED' || vd.proof?.ok) {
                withdrawTracker.value.siriusConfirmed = true;
              }
              if (trBscHash) {
                withdrawTracker.value.bscTxHash = trBscHash;
              }
              if (trStatus === 'COMPLETED') {
                withdrawTracker.value.siriusConfirmed = true;
                withdrawTracker.value.bscConfirmed = true;
                withdrawTracker.value.error = null;
                latestWithdrawProof.value = null;
                stopWithdrawClock();
                fetchTransfers();
                return;
              }
            }
            if (vd.proof?.ok) {
              latestWithdrawProof.value = vd;
            }
          } catch (_) {}
        }

        // 3. Also check /api/bridge/transfers so background relayer completion is picked up immediately
        try {
          const cleanSiriusAddr = String(props.siriusAddress || '').replace(/[- ]/g, '').toUpperCase();
          if (!cleanSiriusAddr) return;
          const tRes = await bridgeFetchJson('GET', `${props.apiBase}/api/bridge/transfers`, {
            params: { address: cleanSiriusAddr, limit: 20 },
            timeout: 6000,
          });
          if (!isBridgeModalAlive || pollSeq !== withdrawPollSeq) return;
          const rows = Array.isArray(tRes.data?.transfers) ? tRes.data.transfers : [];
          transfers.value = rows;
          const cleanHashUp = String(txHash || '').toUpperCase();
          const match = rows.find(
            (r: any) =>
              String(r.transfer_id || '').toUpperCase() === targetTransferId ||
              String(r.source_tx_hash || '').toUpperCase() === cleanHashUp ||
              String(r.sirius_burn_tx_hash || '').toUpperCase() === cleanHashUp
          );
          if (match && withdrawTracker.value) {
            if (
              match.status === 'BURNED' ||
              match.status === 'QUORUM_SIGNED' ||
              match.status === 'SIGNED' ||
              match.status === 'RELAYED' ||
              match.status === 'COMPLETED'
            ) {
              withdrawTracker.value.siriusConfirmed = true;
            }
            if (match.dest_tx_hash) {
              withdrawTracker.value.bscTxHash = match.dest_tx_hash;
            }
            if (match.status === 'COMPLETED') {
              withdrawTracker.value.siriusConfirmed = true;
              withdrawTracker.value.bscConfirmed = true;
              withdrawTracker.value.error = null;
              latestWithdrawProof.value = null;
              stopWithdrawClock();
              return;
            }
          }
        } catch (_) {}
      } catch (_) {}
      if (pollAttempts < 60 && isBridgeModalAlive && props.visible && pollSeq === withdrawPollSeq) {
        withdrawPollTimer = setTimeout(pollVerifyWithdraw, 5000);
      }
    };
    withdrawPollTimer = setTimeout(pollVerifyWithdraw, 4000);
  } catch (err: any) {
    setNotice(err?.response?.data?.error || err?.message || 'Withdrawal failed', 'error');
  } finally {
    submittingWithdraw.value = false;
  }
}

async function claimWithdrawOnBsc(proof: any, expectedMeta?: { siriusTxHash?: string; recipient?: string }) {
  if (claimingOnBsc.value) return;
  if (!proof || !props.siriusAddress) return;
  const reqSiriusAddr = props.siriusAddress;
  claimingOnBsc.value = true;
  setNotice('');
  try {
    const activeNetType = inferSiriusNetTypeFromAddress(reqSiriusAddr);
    const pins = verifyBridgeInfoAgainstPins(bridgeInfo.value, activeNetType);
    if (String(proof.vaultAddress || '').toLowerCase() !== pins.bscVaultAddress.toLowerCase()) {
      throw new Error('Proof vault address does not match client-pinned official SiriusBridgeVault');
    }
    const v = proof.value || {};
    const nowSec = Math.floor(Date.now() / 1000);
    if (Number(v.deadline || 0) <= nowSec) {
      throw new Error('Validator proof has expired — click Refresh or re-verify to obtain a fresh signature.');
    }
    // Bind proof token, recipient, siriusTxHash, and quorum signature count before signing on BSC!
    const proofTok = String(v.token || '').trim().toLowerCase();
    const allowedTokens = new Set([ethers.ZeroAddress.toLowerCase(), pins.bscUsdtAddress.toLowerCase()]);
    if (!allowedTokens.has(proofTok)) {
      throw new Error(`Security refusal: proof token (${v.token || 'empty'}) is not pinned BNB or USDT`);
    }
    if (!ethers.isAddress(String(v.recipient || '')) || /^0x0{40}$/i.test(String(v.recipient || ''))) {
      throw new Error('Security refusal: proof recipient is missing or zero address');
    }
    const expHashRaw =
      expectedMeta !== undefined ? (expectedMeta.siriusTxHash || '') : (withdrawTracker.value?.siriusTxHash || '');
    if (expHashRaw) {
      const cleanExpHash = '0x' + String(expHashRaw).replace(/^0x/i, '').trim().toLowerCase();
      if (String(v.siriusTxHash || '').trim().toLowerCase() !== cleanExpHash) {
        throw new Error('Security refusal: proof siriusTxHash does not match your withdrawal transaction');
      }
    }
    const expRecip =
      expectedMeta !== undefined ? (expectedMeta.recipient || '') : (withdrawTracker.value?.recipient || '');
    if (expRecip && ethers.isAddress(expRecip) && String(v.recipient).toLowerCase() !== expRecip.toLowerCase()) {
      throw new Error('Security refusal: proof recipient does not match your withdrawal BSC destination');
    }
    const srvThreshold = Number(bridgeInfo.value?.quorum?.threshold || 0);
    const minThreshold = Math.max(
      pins.minQuorumThreshold,
      Number.isInteger(srvThreshold) ? srvThreshold : 0
    );
    if (!Array.isArray(proof.signatures) || proof.signatures.length < minThreshold) {
      throw new Error(`Security refusal: proof contains fewer than ${minThreshold} validator signature(s)`);
    }

    const signer = await ensureMetaMaskOnBsc(pins.bscChainId);
    if (!isBridgeModalAlive || !props.visible || props.siriusAddress !== reqSiriusAddr) {
      throw new Error('Bridge modal state changed during MetaMask confirmation — please retry.');
    }
    const vault = new ethers.Contract(pins.bscVaultAddress, PINNED_VAULT_ABI, signer);
    const tx = await vault.withdraw(
      v.siriusTxHash,
      v.token,
      v.recipient,
      v.amountWei,
      v.feeWei,
      v.deadline,
      proof.signatures
    );
    setNotice(`Claim submitted on BSC (${shortAddr(tx.hash)}). Waiting for confirmation...`, 'info');
    const claimRec = await tx.wait();
    if (!claimRec || claimRec.status !== 1) throw new Error('BSC claim transaction reverted');
    const claimedHash = String(v.siriusTxHash || '').replace(/^0x/i, '').toUpperCase();
    if (
      withdrawTracker.value &&
      (!withdrawTracker.value.siriusTxHash ||
        withdrawTracker.value.siriusTxHash.replace(/^0x/i, '').toUpperCase() === claimedHash)
    ) {
      withdrawTracker.value.siriusConfirmed = true;
      withdrawTracker.value.bscTxHash = tx.hash;
      withdrawTracker.value.bscConfirmed = true;
      stopWithdrawClock();
    }
    latestWithdrawProof.value = null;
    setNotice(`Confirmed on BSC (${shortAddr(tx.hash)}).`, 'success');
    fetchTransfers();
  } catch (err: any) {
    setNotice(err?.shortMessage || err?.message || 'BSC claim failed', 'error');
  } finally {
    claimingOnBsc.value = false;
  }
}

function claimWithdrawFromRow(row: any) {
  try {
    const proof = typeof row.proof_json === 'string' ? JSON.parse(row.proof_json) : row.proof_json;
    if (proof) {
      claimWithdrawOnBsc(proof, {
        siriusTxHash: row.source_tx_hash || row.sirius_burn_tx_hash || '',
        recipient: row.dest_address || '',
      });
    }
  } catch (_) {}
}

watch(
  () => [props.visible, props.siriusAddress] as const,
  ([isOpen, currAddr], prev) => {
    const prevOpen = prev ? prev[0] : false;
    const prevAddr = prev ? prev[1] : '';
    if (isOpen) {
      if (!prevOpen || currAddr !== prevAddr) {
        loadBridgeData();
      }
    } else {
      withdrawPollSeq += 1;
      stopWithdrawClock();
      if (quoteTimer) { clearTimeout(quoteTimer); quoteTimer = null; }
      if (withdrawPollTimer) { clearTimeout(withdrawPollTimer); withdrawPollTimer = null; }
    }
  }
);
</script>

<style scoped>
.bridge-overlay {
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
  --dex-sell: #F4777B;
  --dex-warning: #E9B85A;
  --dex-danger: #B42332;
  --dex-disabled-bg: #273341;
  --dex-disabled-text: #A1AFBD;
  --dex-radius: 6px;
  --dex-panel-radius: 8px;
  --dex-badge-radius: 4px;

  position: fixed;
  inset: 0;
  z-index: 120;
  background: rgba(11, 18, 28, 0.82);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
.bridge-overlay :is(button, input, select, a):focus-visible {
  outline: 2px solid var(--dex-accent);
  outline-offset: 2px;
}
.bridge-modal {
  width: 500px;
  max-width: 100%;
  height: 640px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--dex-panel);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  color: var(--dex-text);
  padding: 18px 20px;
}
.bridge-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding-right: 2px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.bridge-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--dex-divider);
}
.bridge-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--dex-text);
}
.bridge-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--dex-secondary);
  display: flex;
  align-items: center;
  gap: 8px;
}
.net-pill {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: var(--dex-badge-radius);
  font-weight: 600;
  text-transform: uppercase;
}
.net-pill.testnet {
  background: var(--dex-raised);
  border: 1px solid var(--dex-divider);
  color: var(--dex-secondary);
}
.net-pill.mainnet {
  background: #102B26;
  border: 1px solid #21C58B;
  color: var(--dex-buy);
}
.bridge-close {
  background: var(--dex-raised);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-radius);
  color: var(--dex-secondary);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}
.bridge-close:hover {
  background: #233345;
  border-color: var(--dex-control);
  color: var(--dex-text);
}
.bridge-banner {
  padding: 10px 12px;
  border-radius: var(--dex-radius);
  font-size: 12px;
  line-height: 1.45;
  margin-bottom: 12px;
}
.bridge-banner.warn {
  background: #241F13;
  border: 1px solid var(--dex-warning);
  color: var(--dex-warning);
}
.bridge-banner.danger {
  background: #2A1419;
  border: 1px solid var(--dex-sell);
  color: var(--dex-sell);
}
.bridge-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  padding: 4px;
  border-radius: var(--dex-radius);
  margin-bottom: 14px;
}
.bridge-tabs button {
  background: transparent;
  border: 1px solid transparent;
  color: var(--dex-secondary);
  font-size: 12px;
  font-weight: 600;
  padding: 8px 6px;
  border-radius: var(--dex-badge-radius);
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}
.bridge-tabs button:hover {
  color: var(--dex-text);
  background: var(--dex-panel);
}
.bridge-tabs button.active {
  background: var(--dex-raised);
  border-color: var(--dex-accent);
  color: var(--dex-text);
}
.field-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.field-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--dex-secondary);
}
.label-split {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.asset-pills, .mode-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.asset-pills button, .mode-toggle button {
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  color: var(--dex-secondary);
  border-radius: var(--dex-radius);
  padding: 9px 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}
.asset-pills button:hover, .mode-toggle button:hover {
  border-color: var(--dex-control);
  color: var(--dex-text);
}
.asset-pills button.active, .mode-toggle button.active {
  border-color: var(--dex-accent);
  color: var(--dex-text);
  background: var(--dex-raised);
}
.card-box {
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-panel-radius);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.card-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--dex-text);
}
.addr-row, .verify-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.addr-code {
  flex: 1;
  background: var(--dex-bg);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-radius);
  padding: 8px 10px;
  font-size: 12px;
  color: var(--dex-text);
  word-break: break-all;
}
.text-input {
  width: 100%;
  background: var(--dex-field);
  border: 1px solid var(--dex-control);
  border-radius: var(--dex-radius);
  padding: 9px 11px;
  color: var(--dex-text);
  font-size: 14px;
  font-variant-numeric: tabular-nums lining-nums;
  outline: none;
  transition: border-color 120ms;
}
.text-input:focus {
  border-color: var(--dex-accent);
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.help-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--dex-secondary);
}
.muted-note {
  font-size: 12px;
  color: var(--dex-muted);
}
.error-text {
  color: var(--dex-sell);
}
.summary-grid {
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
  color: var(--dex-secondary);
}
.summary-row.total {
  border-top: 1px solid var(--dex-divider);
  padding-top: 6px;
  margin-top: 2px;
  color: var(--dex-text);
  font-weight: 600;
}
.text-green {
  color: var(--dex-buy);
}
.pct-btns {
  display: flex;
  gap: 4px;
}
.pct-btns button, .mini-btn {
  background: var(--dex-raised);
  border: 1px solid var(--dex-control);
  color: var(--dex-secondary);
  border-radius: var(--dex-badge-radius);
  padding: 4px 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}
.pct-btns button:hover, .mini-btn:hover {
  background: #233345;
  border-color: var(--dex-accent);
  color: var(--dex-text);
}
.action-btn {
  border: 1px solid transparent;
  border-radius: var(--dex-radius);
  min-height: 40px;
  padding: 10px 14px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms, border-color 120ms, color 120ms;
}
.action-btn.primary {
  background: var(--dex-accent);
  color: var(--dex-bg);
}
.action-btn.primary:hover:not(:disabled) {
  background: #7BB7FF;
}
.action-btn.secondary {
  background: var(--dex-raised);
  color: var(--dex-text);
  border-color: var(--dex-control);
}
.action-btn.secondary:hover:not(:disabled) {
  background: #233345;
  border-color: var(--dex-accent);
}
.action-btn.full {
  width: 100%;
}
.action-btn:disabled {
  background: var(--dex-disabled-bg);
  color: var(--dex-disabled-text);
  border-color: var(--dex-divider);
  opacity: 1;
  cursor: not-allowed;
}
.status-msg {
  font-size: 12px;
  line-height: 1.45;
  padding: 9px 11px;
  border-radius: var(--dex-radius);
  border: 1px solid var(--dex-divider);
}
.status-msg.info {
  background: #132236;
  border-color: var(--dex-accent);
  color: var(--dex-accent);
}
.status-msg.success {
  background: #102B26;
  border-color: var(--dex-buy);
  color: var(--dex-buy);
}
.status-msg.error {
  background: #2A1419;
  border-color: var(--dex-sell);
  color: var(--dex-sell);
}
.reserves-list, .transfers-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.reserve-item, .transfer-row {
  background: var(--dex-field);
  border: 1px solid var(--dex-divider);
  border-radius: var(--dex-radius);
  padding: 8px 10px;
  font-variant-numeric: tabular-nums lining-nums;
}
.reserve-head, .transfer-main, .transfer-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}
.reserve-nums {
  margin-top: 4px;
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--dex-secondary);
}
.status-pill {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--dex-badge-radius);
  font-weight: 600;
}
.status-pill.ok {
  background: #102B26;
  border: 1px solid var(--dex-buy);
  color: var(--dex-buy);
}
.status-pill.bad {
  background: #2A1419;
  border: 1px solid var(--dex-sell);
  color: var(--dex-sell);
}
.status-pill.pending {
  background: var(--dex-raised);
  border: 1px solid var(--dex-divider);
  color: var(--dex-secondary);
}
.explorer-links {
  display: flex;
  gap: 14px;
  font-size: 12px;
  margin-top: 2px;
}
.explorer-links a {
  color: var(--dex-accent);
  text-decoration: none;
}
.explorer-links a:hover {
  text-decoration: underline;
}
.dir-tag {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: var(--dex-badge-radius);
}
.dir-tag.in {
  background: #102B26;
  color: var(--dex-buy);
}
.dir-tag.out {
  background: #241F13;
  color: var(--dex-warning);
}
.status-tag {
  font-size: 11px;
  color: var(--dex-secondary);
}
.transfer-meta {
  margin-top: 4px;
  font-size: 11px;
  color: var(--dex-muted);
}
.withdraw-progress-box {
  margin-top: 12px;
  border-color: var(--dex-control);
}
.wp-steps {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.wp-step {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.wp-dot {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  flex-shrink: 0;
  margin-top: 1px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
}
.wp-step.done .wp-dot {
  background: #102B26;
  border: 1px solid var(--dex-buy);
  color: var(--dex-buy);
}
.wp-step.active .wp-dot {
  background: #241F13;
  border: 1px solid var(--dex-warning);
  animation: wpPulse 1.4s ease-in-out infinite;
}
.wp-step.waiting .wp-dot {
  background: var(--dex-raised);
  border: 1px solid var(--dex-control);
}
@keyframes wpPulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}
.wp-text { min-width: 0; }
.wp-title { font-size: 13px; font-weight: 600; color: var(--dex-text); }
.wp-step.done .wp-title { color: var(--dex-buy); }
.wp-step.waiting .wp-title { color: var(--dex-muted); font-weight: 500; }
.wp-sub { font-size: 12px; color: var(--dex-secondary); margin-top: 2px; }
.wp-link { color: var(--dex-accent); text-decoration: none; }
.wp-link:hover { text-decoration: underline; }

.bridge-badge-wrap {
  display: flex;
  justify-content: center;
  padding: 6px 0 2px;
}

@media (max-width: 640px) {
  .bridge-overlay {
    padding: 8px;
  }
  .bridge-modal {
    padding: 14px;
    height: auto;
    max-height: 94dvh;
  }
  .text-input {
    font-size: 16px;
  }
  .action-btn,
  .bridge-tabs button,
  .asset-pills button,
  .mode-toggle button {
    min-height: 44px;
  }
  .bridge-close {
    width: 44px;
    height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .wp-step.active .wp-dot {
    animation: none;
  }
  .bridge-close,
  .bridge-tabs button,
  .asset-pills button,
  .mode-toggle button,
  .text-input,
  .pct-btns button,
  .mini-btn,
  .action-btn {
    transition: none;
  }
}
</style>
