<template>
  <TransactionLayout class="mt-8">
    <template #white>
      <div class="flex items-center justify-between mb-6">
        <div class="font-semibold text-sm md:text-base text-gray-800">
          Delegated Staking
        </div>
        <div class="flex items-center gap-1.5 text-xs text-gray-500 font-medium">
          <span>&check;</span>
          <span>100% Non-Custodial</span>
        </div>
      </div>

      <!-- Overview Info Callout -->
      <div class="mb-8 p-4 bg-white border border-gray-200 rounded text-xs text-gray-600 leading-relaxed">
        Stake ≥ 100k {{ nativeTokenName }} with a community validator to earn block rewards directly into your wallet.
      </div>

      <div class="space-y-8">
        <!-- Step 1: Account & Stake -->
        <div class="border border-gray-200 rounded p-6 bg-white shadow-sm space-y-4">
          <div class="text-xs font-bold text-gray-800 flex items-center justify-between">
            <span class="uppercase tracking-wider">1. Account & Stake</span>
            <span v-if="accountBalance >= 100000" class="text-xs text-gray-600 font-medium flex items-center gap-1">
              <span>&check;</span>
              <span>Eligible ({{ formatNumber(accountBalance) }} {{ nativeTokenName }})</span>
            </span>
            <span v-else class="text-xs text-red-600 font-medium">
              Below 100k {{ nativeTokenName }} Minimum
            </span>
          </div>

          <SelectInputAccount 
            :type="'dynamic'" 
            :label="'Harvester Account'" 
            @select-account="onSelectAddress" 
            @select-account-public-key="onSelectPublicKey" 
          />

          <div class="grid grid-cols-2 gap-3 text-xs bg-gray-50 p-3 rounded border border-gray-200">
            <div>
              <span class="text-gray-500 text-xxs uppercase tracking-wider block">Balance</span>
              <div class="font-bold text-gray-800 mt-0.5">{{ formatNumber(accountBalance) }} {{ nativeTokenName }}</div>
            </div>
            <div>
              <span class="text-gray-500 text-xxs uppercase tracking-wider block">Min. Required</span>
              <div class="font-bold text-gray-800 mt-0.5">100,000 {{ nativeTokenName }}</div>
            </div>
          </div>

          <div v-if="isMaturing" class="p-3 bg-white border border-gray-200 rounded text-xs text-gray-600">
            Recent deposits mature over ~24h (5,760 blocks) before harvester registration unlocks.
          </div>

          <div v-if="isLinked && !isHarvesterRegistered" class="p-3 bg-white border border-gray-200 rounded text-xs text-gray-600 flex items-center justify-between">
            <div class="flex items-center gap-2">
              <span>&check;</span>
              <span>Account linked on-chain. Step 2 is complete — proceed to Step 3 to register as a harvester.</span>
            </div>
          </div>
        </div>

        <!-- Live Staking & Delegator Rewards Status Card -->
        <div v-if="isLinked || isHarvesterRegistered" class="border border-gray-200 rounded p-6 bg-white shadow-sm space-y-4">
          <div class="flex items-center justify-between">
            <div class="text-xs font-bold text-gray-800 uppercase tracking-wider">
              Delegated Staking Dashboard
            </div>
            <span v-if="isActivelyHarvesting" class="text-xs text-green-600 font-semibold flex items-center gap-1">
              <span>&check;</span> Actively Harvesting
            </span>
            <span v-else-if="isDelegationPendingConfirmation" class="text-xs text-amber-600 font-semibold flex items-center gap-1">
              <span>⏳</span> Activation Pending Confirmation
            </span>
            <span v-else-if="isHarvesterRegistered" class="text-xs text-amber-600 font-medium flex items-center gap-1">
              <span>&check;</span> Registered Harvester (Awaiting Step 4)
            </span>
            <span v-else class="text-xs text-gray-500 font-medium">
              Key Linked (Pending Registration)
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div class="bg-gray-50 border border-gray-200 p-3 rounded">
              <span class="text-gray-500 text-xxs uppercase tracking-wider block">Staking Balance</span>
              <span class="font-bold text-gray-800 mt-0.5 block">{{ formatNumber(accountBalance) }} {{ nativeTokenName }}</span>
            </div>
            <div class="bg-gray-50 border border-gray-200 p-3 rounded">
              <span class="text-gray-500 text-xxs uppercase tracking-wider block">Last Signed Block</span>
              <span class="font-mono font-bold text-gray-800 mt-0.5 block">
                {{ lastSignedBlockHeight > 0 ? '#' + formatNumber(lastSignedBlockHeight) : '—' }}
              </span>
            </div>
            <div class="bg-gray-50 border border-gray-200 p-3 rounded">
              <span class="text-gray-500 text-xxs uppercase tracking-wider block">Connected Node</span>
              <span class="font-semibold text-gray-800 truncate mt-0.5 block" :title="activeNodeName">
                {{ isActivelyHarvesting ? activeNodeName : (isDelegationPendingConfirmation ? 'Connecting (Pending...)' : 'Awaiting Step 4') }}
              </span>
            </div>
          </div>

          <!-- Deactivation / Revoke Quick Action -->
          <div v-if="isLinked" class="pt-3 border-t border-gray-200 flex items-center justify-between text-xs">
            <span class="text-gray-500 text-xxs">Need to change validator or reclaim funds?</span>
            <button
              type="button"
              @click="deactivateAndUnlink"
              :disabled="isDeactivating"
              class="text-xs text-red-600 hover:underline font-semibold transition cursor-pointer flex items-center gap-1 bg-transparent p-0 border-0"
            >
              <span>{{ isDeactivating ? 'Deactivating...' : 'Deactivate & Stop Delegating' }}</span>
            </button>
          </div>
        </div>

        <!-- Step 2: Link Remote Key -->
        <div class="border border-gray-200 rounded p-6 bg-white shadow-sm space-y-4">
          <div class="flex items-center justify-between mb-1">
            <div class="text-xs font-bold text-gray-800 uppercase tracking-wider">2. Link Remote Key</div>
            <span v-if="isLinked" class="text-xs text-gray-600 font-medium flex items-center gap-1">
              <span>&check;</span> Linked
            </span>
            <span v-else class="text-xs text-gray-400 font-medium">
              Not Linked
            </span>
          </div>

          <!-- If already linked -->
          <div v-if="isLinked" class="space-y-4">
            <div class="bg-gray-50 border border-gray-200 p-3 rounded text-xs">
              <span class="text-gray-500 block text-xxs uppercase tracking-wider font-semibold">Linked Remote Public Key (On-Chain)</span>
              <div class="font-mono text-xs break-all text-gray-800 font-semibold mt-1">
                {{ linkedRemotePubKey }}
              </div>
            </div>

            <!-- Private Key Backup Box (Only shown if key matches on-chain linkedRemotePubKey) -->
            <div v-if="activeOrSavedPrivateKey" class="p-4 bg-white border border-gray-200 rounded text-xs space-y-3">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-gray-700 text-xxs uppercase tracking-wider">
                  Remote Private Key (Verified)
                </span>
                <div class="flex items-center gap-2">
                  <button 
                    type="button" 
                    @click="copyKey(activeOrSavedPrivateKey)" 
                    class="text-xxs text-blue-link hover:underline font-semibold cursor-pointer"
                  >
                    Copy Key
                  </button>
                  <span class="text-gray-300">|</span>
                  <button 
                    type="button" 
                    @click="downloadBackupFile" 
                    class="text-xxs text-blue-link hover:underline font-semibold cursor-pointer"
                  >
                    Download Backup (.txt)
                  </button>
                </div>
              </div>

              <div class="relative">
                <input 
                  :type="showStep2PrivKey ? 'text' : 'password'" 
                  readonly 
                  :value="activeOrSavedPrivateKey" 
                  class="w-full bg-gray-50 border border-gray-200 rounded p-2 font-mono text-xs text-gray-800 pr-12 focus:outline-none"
                />
                <font-awesome-icon 
                  :icon="showStep2PrivKey ? 'eye-slash' : 'eye'" 
                  :title="showStep2PrivKey ? 'Hide Private Key' : 'Reveal Private Key'" 
                  class="absolute right-3 top-3 text-gray-400 hover:text-gray-600 cursor-pointer text-xs" 
                  @click="showStep2PrivKey = !showStep2PrivKey"
                />
              </div>

              <p class="text-xxs text-gray-500">
                &check; Verified against your on-chain linked key. Keep it saved for node delegation.
              </p>
            </div>

            <!-- If the private key is stored encrypted in localStorage and locked -->
            <div v-else-if="hasStoredEncryptedKey" class="p-4 bg-white border border-gray-200 rounded text-xs space-y-2">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-gray-700 text-xxs uppercase tracking-wider">
                  Encrypted Remote Key Saved in Storage
                </span>
                <button 
                  type="button" 
                  @click="openPasswordModal('unlock')" 
                  class="text-xxs text-blue-link hover:underline font-semibold cursor-pointer"
                >
                  Unlock with Password
                </button>
              </div>
              <p class="text-xxs text-gray-500">
                Your remote harvesting private key is safely encrypted in browser storage using your wallet password.
              </p>
            </div>

            <!-- If the private key is not yet restored in this browser session -->
            <div v-else class="p-4 bg-white border border-gray-200 rounded text-xs space-y-3">
              <div class="font-semibold text-gray-700 text-xxs uppercase tracking-wider">
                Enter Your Saved Remote Private Key
              </div>
              <p class="text-xxs text-gray-500">
                This account was linked previously on-chain. Paste the 64-character remote private key you saved to restore it:
              </p>
              <div class="relative">
                <input 
                  :type="showStep2PrivKey ? 'text' : 'password'" 
                  v-model="restoredPrivateKeyInput" 
                  placeholder="Paste your 64-character saved remote private key" 
                  class="w-full bg-gray-50 border border-gray-200 rounded p-2 font-mono text-xs text-gray-800 pr-12 focus:outline-none"
                />
                <font-awesome-icon 
                  :icon="showStep2PrivKey ? 'eye-slash' : 'eye'" 
                  :title="showStep2PrivKey ? 'Hide Private Key' : 'Reveal Private Key'" 
                  class="absolute right-3 top-3 text-gray-400 hover:text-gray-600 cursor-pointer text-xs" 
                  @click="showStep2PrivKey = !showStep2PrivKey"
                />
              </div>
              <div v-if="restoredKeyMismatch" class="text-xxs text-red-600 font-semibold">
                Entered private key does not derive to the on-chain linked public key.
              </div>
            </div>

            <div class="flex items-center justify-between pt-2 border-t border-gray-200">
              <span class="text-xs text-gray-600 font-medium">
                &check; Linked on Sirius Mainnet
              </span>
              <button 
                type="button"
                @click="broadcastUnlink" 
                class="text-xs text-red-600 hover:underline font-semibold cursor-pointer bg-transparent border-0 p-0"
              >
                Unlink
              </button>
            </div>
          </div>

          <!-- If not linked -->
          <div v-else class="space-y-4">
            <div class="bg-gray-50 border border-gray-200 p-3 rounded text-xs space-y-2">
              <div>
                <div class="flex items-center justify-between mb-1">
                  <span class="text-gray-500 font-semibold text-xxs uppercase tracking-wider">Remote Private Key (Required for Step 4)</span>
                  <div class="flex items-center gap-2">
                    <button 
                      type="button" 
                      @click="copyKey(ephemeralAccount?.privateKey || '')" 
                      class="text-xxs text-blue-link hover:underline font-semibold cursor-pointer"
                    >
                      Copy
                    </button>
                    <span class="text-gray-300">|</span>
                    <button 
                      type="button" 
                      @click="downloadBackupFile" 
                      class="text-xxs text-blue-link hover:underline font-semibold cursor-pointer"
                    >
                      Download (.txt)
                    </button>
                  </div>
                </div>
                <div class="relative">
                  <input 
                    :type="showStep2PrivKey ? 'text' : 'password'" 
                    readonly 
                    :value="ephemeralAccount?.privateKey" 
                    class="w-full bg-white border border-gray-200 rounded p-2 font-mono text-xs text-gray-800 pr-12 focus:outline-none"
                  />
                  <font-awesome-icon 
                    :icon="showStep2PrivKey ? 'eye-slash' : 'eye'" 
                    :title="showStep2PrivKey ? 'Hide Private Key' : 'Reveal Private Key'" 
                    class="absolute right-3 top-3 text-gray-400 hover:text-gray-600 cursor-pointer text-xs" 
                    @click="showStep2PrivKey = !showStep2PrivKey"
                  />
                </div>
                <span class="text-xxs text-gray-500 block mt-1">
                  Save this key before linking. You will submit it in Step 4.
                </span>
              </div>
            </div>

            <button 
              type="button"
              @click="broadcastLink" 
              class="w-full blue-btn py-3 text-xs font-semibold text-white rounded shadow-sm cursor-pointer"
              :disabled="accountBalance < 0.2"
            >
              Link Key
            </button>
          </div>
        </div>

        <!-- Step 3: Harvester Committee Registration -->
        <div 
          class="rounded p-6 shadow-sm transition-all duration-200 border space-y-4"
          :class="!isLinked 
            ? 'bg-gray-50 border-gray-200 opacity-60' 
            : 'bg-white border-gray-200'"
        >
          <div class="flex items-center justify-between mb-1">
            <div class="text-xs font-bold uppercase tracking-wider" :class="!isLinked ? 'text-gray-400' : 'text-gray-800'">
              3. Register Harvester
            </div>
            <span v-if="isHarvesterRegistered" class="text-xs text-gray-600 font-medium flex items-center gap-1">
              <span>&check;</span> Registered
            </span>
            <span v-else-if="!isLinked" class="text-xs text-gray-400 font-medium">
              Locked (Step 2 Pending)
            </span>
            <span v-else class="text-xs text-blue-primary font-medium">
              Ready to Register
            </span>
          </div>

          <!-- If already registered -->
          <div v-if="isHarvesterRegistered" class="p-3 bg-gray-50 border border-gray-200 rounded text-xs text-gray-700 flex items-center gap-2">
            <span class="text-gray-500 font-bold">&check;</span>
            <span>Registered in Harvester Committee</span>
          </div>

          <!-- If locked because linking is not done -->
          <div v-else-if="!isLinked" class="space-y-3">
            <div class="p-3 bg-gray-50 border border-gray-200 rounded text-xs text-gray-500 flex items-center gap-2">
              <span class="text-xs">🔒</span>
              <span>Account must be linked in Step 2 before registering as a harvester.</span>
            </div>
            <button 
              type="button" 
              disabled 
              class="w-full py-3 text-xs font-semibold text-gray-400 bg-gray-100 border border-gray-200 rounded cursor-not-allowed"
            >
              Register Harvester (Locked)
            </button>
          </div>

          <!-- If linked and ready to register -->
          <div v-else class="space-y-3">
            <div class="p-3 bg-gray-50 border border-gray-200 rounded text-xs text-gray-600">
              Account key is linked on-chain. Register below to participate in block harvesting.
            </div>
            <button 
              type="button" 
              @click="broadcastAddHarvester" 
              class="w-full blue-btn py-3 text-xs font-semibold text-white rounded shadow-sm cursor-pointer"
              :disabled="accountBalance < 100000"
            >
              Register Harvester
            </button>
            <div v-if="accountBalance < 100000" class="text-xxs text-red-600 text-center font-medium">
              Requires min. 100,000 {{ nativeTokenName }} stake.
            </div>
          </div>
        </div>
      </div>
    </template>

    <template #navy>
      <div class="text-white space-y-4">
        <div class="font-bold text-xs text-blue-primary uppercase pb-3 border-b border-navy-lighter tracking-wider">
          4. Activate on Validator Node
        </div>

        <!-- Active Harvesting State (when already delegated) -->
        <div v-if="isActivelyHarvesting && !showReannounceForm" class="space-y-4">
          <div class="p-4 bg-emerald-950/40 border border-emerald-500/60 rounded text-xs space-y-3">
            <div class="flex items-center justify-between">
              <span class="font-bold text-emerald-400 flex items-center gap-1.5">
                <span>&check;</span> Actively Harvesting
              </span>
              <span class="text-xxs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">
                Slot Active
              </span>
            </div>
            <div class="text-gray-300 text-xs leading-relaxed">
              Your remote harvester key is active on <span class="text-white font-semibold">{{ activeNodeName }}</span>. The validator is actively participating in consensus block minting on your behalf.
            </div>
            <div class="pt-2 border-t border-emerald-500/30 flex items-center justify-between">
              <span class="text-xxs text-gray-400">Want to switch validator?</span>
              <button
                type="button"
                @click="showReannounceForm = true"
                class="text-xxs text-blue-link hover:underline font-semibold cursor-pointer bg-transparent border-0 p-0"
              >
                Change Validator / Re-announce &rarr;
              </button>
            </div>
          </div>
        </div>

        <!-- Delegation Announcement Form (shown if not active or if re-announcing) -->
        <div v-else class="space-y-4">
          <div v-if="showReannounceForm" class="flex items-center justify-between pb-2 border-b border-navy-lighter">
            <span class="text-xxs text-amber-300 font-semibold uppercase">Re-announce Delegation</span>
            <button
              type="button"
              @click="showReannounceForm = false"
              class="text-xxs text-gray-400 hover:text-white cursor-pointer bg-transparent border-0 p-0"
            >
              Cancel
            </button>
          </div>

          <!-- Pending confirmation banner -->
          <div v-if="isDelegationPendingConfirmation" class="p-3 bg-amber-950/40 border border-amber-500/60 rounded text-xs space-y-1">
            <div class="font-bold text-amber-400 flex items-center gap-1.5">
              <span>⏳</span> Delegation Broadcast Pending
            </div>
            <div class="text-gray-300 text-xxs">
              Your encrypted delegation transaction was broadcast and is awaiting block confirmation (~15s) on the network.
            </div>
          </div>

          <!-- Step 4 abandoned/incomplete warning banner -->
          <div v-else-if="showStep4IncompleteWarning" class="p-3 bg-red-950/40 border border-red-500/60 rounded text-xs space-y-1">
            <div class="font-bold text-red-400 flex items-center justify-between">
              <span>⚠️ Transaction Not Broadcast</span>
              <button type="button" @click="showStep4IncompleteWarning = false" class="text-gray-400 hover:text-white cursor-pointer bg-transparent border-0 p-0 text-xs">&times;</button>
            </div>
            <div class="text-gray-300 text-xxs">
              Your previous Step 4 activation was not signed on the confirmation screen. Please select a validator below and click "Activate on Node" to finish connecting.
            </div>
          </div>

          <!-- Prerequisites Checklist -->
          <div class="p-3 bg-navy-lighter/30 border border-navy-lighter/60 rounded text-xs space-y-2">
          <div class="font-bold text-gray-200 flex items-center justify-between pb-1.5 border-b border-navy-lighter/50">
            <span>Prerequisites</span>
            <span v-if="canActivateOnNode" class="text-xxs text-gray-300 font-medium">&check; Ready</span>
            <span v-else class="text-xxs text-gray-400 font-medium">Pending</span>
          </div>

          <div class="flex items-center justify-between">
            <span class="text-gray-300">Stake (≥ 100k {{ nativeTokenName }}):</span>
            <span v-if="hasMinimumBalance" class="text-gray-200 font-semibold">
              &check; {{ formatNumber(accountBalance) }}
            </span>
            <span v-else class="text-red-400 font-semibold">
              ✗ {{ formatNumber(accountBalance) }}
            </span>
          </div>

          <div class="flex items-center justify-between">
            <span class="text-gray-300">Key Linked (Step 2):</span>
            <span v-if="isLinked" class="text-gray-200 font-semibold">
              &check; Linked
            </span>
            <span v-else class="text-gray-400 font-semibold">
              ✗ Not Linked
            </span>
          </div>

          <div class="flex items-center justify-between">
            <span class="text-gray-300">Harvester (Step 3):</span>
            <span v-if="isHarvesterRegistered" class="text-gray-200 font-semibold">
              &check; Registered
            </span>
            <span v-else class="text-gray-400 font-semibold">
              ✗ Pending
            </span>
          </div>

          <div v-if="remotePrivateKeyInput.trim() || hasStoredEncryptedKey" class="flex items-center justify-between pt-1 border-t border-navy-lighter/50">
            <span class="text-gray-300">Remote Key:</span>
            <span v-if="hasStoredEncryptedKey && !unlockedPrivateKey && !remotePrivateKeyInput.trim()" class="text-amber-300 font-semibold flex items-center gap-1">
              <span>🔒</span> Saved (Encrypted)
            </span>
            <span v-else-if="isLinked && isKeyMatchingLinked" class="text-gray-200 font-semibold">
              &check; Matches On-Chain
            </span>
            <span v-else-if="!isLinked" class="text-gray-400">
              Awaiting Link
            </span>
            <span v-else class="text-red-400 font-semibold">
              ✗ Mismatch
            </span>
          </div>
        </div>

        <!-- Node Selection -->
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <label class="block text-xs font-semibold text-gray-200">Validator Node</label>
            <button 
              type="button" 
              @click="refreshValidators" 
              :disabled="isDiscoveringNodes" 
              class="text-xxs text-blue-link hover:underline flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
              title="Refresh and probe candidate validator nodes"
            >
              <font-awesome-icon icon="sync-alt" :class="{ 'fa-spin': isDiscoveringNodes }" class="text-xxs" />
              <span>{{ isDiscoveringNodes ? 'Scanning...' : 'Refresh Nodes' }}</span>
            </button>
          </div>

          <select 
            v-model="selectedValidatorId" 
            class="w-full bg-navy-lighter/40 text-white border border-navy-lighter rounded p-2 text-xs font-medium focus:border-blue-primary focus:outline-none"
          >
            <option v-if="isDiscoveringNodes && discoveredValidators.length === 0" disabled value="" class="bg-navy-primary text-white">
              Scanning network for validators...
            </option>
            <option 
              v-for="val in discoveredValidators" 
              :key="val.id" 
              :value="val.id"
              :disabled="!val.eligible && !val.isDefault"
              class="bg-navy-primary text-white"
            >
              {{ val.name }} ({{ val.pingMs }}ms, {{ val.activeSlots }}/{{ val.maxSlots }} slots){{ !val.eligible ? ' - ' + (val.statusReason || 'Ineligible') : '' }}
            </option>
            <option value="custom" class="bg-navy-primary text-white">Custom Node...</option>
          </select>

          <!-- Selected Node Info Card -->
          <div v-if="selectedValidator && selectedValidatorId !== 'custom'" class="mt-1.5 p-2.5 bg-navy-lighter/30 rounded border border-navy-lighter/60 text-xxs flex items-center justify-between">
            <span class="text-gray-300">Roundtrip Latency:</span>
            <span class="text-gray-200 font-semibold">{{ selectedValidator.pingMs }} ms</span>
          </div>

          <div v-if="selectedValidatorId === 'custom'" class="mt-1 space-y-1">
            <div class="flex gap-2">
              <input 
                type="text" 
                v-model="customNodeUrl" 
                placeholder="http://node-ip:8080 or 64-hex Node Public Key" 
                class="flex-1 bg-navy-lighter/40 text-white border border-navy-lighter rounded p-2 text-xs font-mono placeholder-gray-400 focus:border-blue-primary focus:outline-none"
              />
              <button 
                type="button" 
                @click="probeCustomNode" 
                :disabled="isProbingCustom"
                class="px-3 py-1 bg-blue-primary hover:bg-blue-600 text-white rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {{ isProbingCustom ? 'Testing...' : 'Test' }}
              </button>
            </div>
            <div v-if="customProbeResult" class="text-xxs p-2 rounded" :class="customProbeResult.eligible ? 'bg-navy-lighter/30 text-gray-200 border border-navy-lighter/60' : 'bg-red-950/40 text-red-300 border border-red-500/40'">
              {{ customProbeResult.eligible ? `✓ Connected (${customProbeResult.pingMs}ms, ${customProbeResult.activeSlots}/${customProbeResult.maxSlots} slots)` : `✗ ${customProbeResult.statusReason || 'Connection failed'}` }}
            </div>
          </div>
        </div>

        <!-- Remote Private Key Input -->
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <label class="block text-xs font-semibold text-gray-200">
              Remote Private Key (64-char Hex)
            </label>
            <span v-if="isLinked && hasStoredEncryptedKey && !unlockedPrivateKey && !remotePrivateKeyInput.trim()" class="text-xxs text-amber-300 font-medium flex items-center gap-1">
              <span>🔒</span> Saved in Storage
            </span>
            <span v-else-if="isLinked && isKeyMatchingLinked" class="text-xxs text-gray-300 font-medium">
              &check; Matches
            </span>
          </div>
          <div class="relative">
            <input 
              :type="showKey ? 'text' : 'password'" 
              v-model="remotePrivateKeyInput" 
              autocomplete="off"
              spellcheck="false"
              placeholder="64-character remote key" 
              class="w-full bg-navy-lighter/40 text-white border border-navy-lighter rounded p-2 text-xs font-mono pr-16 placeholder-gray-400 focus:border-blue-primary focus:outline-none"
            />
            <div class="absolute right-3 top-2.5 flex items-center gap-2">
              <button
                v-if="hasStoredEncryptedKey && !unlockedPrivateKey && !remotePrivateKeyInput.trim()"
                type="button"
                @click="openPasswordModal('unlock')"
                class="text-xxs text-blue-link hover:underline font-semibold cursor-pointer bg-transparent border-0 p-0"
              >
                Unlock
              </button>
              <font-awesome-icon 
                :icon="showKey ? 'eye-slash' : 'eye'" 
                :title="showKey ? 'Hide Private Key' : 'Show Private Key'" 
                class="text-gray-400 hover:text-white cursor-pointer text-xs" 
                @click="showKey = !showKey"
              />
            </div>
          </div>
        </div>

        <!-- Action Button (Matching ViewHarvesterTxn.vue blue-btn style) -->
        <button 
          type="button"
          @click="submitKeyToNode" 
          :disabled="!canActivateOnNode || isSubmitting" 
          class="mt-3 w-full blue-btn py-4 disabled:opacity-50 disabled:cursor-auto text-white text-xs font-semibold cursor-pointer uppercase tracking-wider"
        >
          <span v-if="isSubmitting">{{ isOnChainMode ? 'Preparing On-Chain Tx...' : 'Connecting to Node...' }}</span>
          <span v-else-if="!hasMinimumBalance">Cannot Activate: Balance &lt; 100k {{ nativeTokenName }}</span>
          <span v-else-if="!isLinked">Cannot Activate: Not Linked</span>
          <span v-else-if="!isHarvesterRegistered">Cannot Activate: Not Registered</span>
          <span v-else-if="!isKeyMatchingLinked">Cannot Activate: Key Mismatch</span>
          <span v-else-if="selectedValidator && !selectedValidator.eligible">Cannot Activate: {{ selectedValidator.statusReason }}</span>
          <span v-else-if="hasStoredEncryptedKey && !unlockedPrivateKey && !remotePrivateKeyInput.trim()">
            Unlock & {{ isOnChainMode ? 'Announce On-Chain' : 'Activate' }} &rarr;
          </span>
          <span v-else-if="isOnChainMode">Announce Delegation On-Chain &rarr;</span>
          <span v-else>Activate on Validator Node &rarr;</span>
        </button>

        <!-- Result Message Box -->
        <div v-if="nodeMessage" class="p-3 rounded text-xs space-y-1" :class="nodeSuccess ? 'bg-navy-lighter/40 border border-navy-lighter text-gray-200' : 'bg-red-950/40 border border-red-500/60 text-red-200'">
          <div class="font-bold">{{ nodeSuccess ? 'Success' : 'Error' }}</div>
          <div>{{ nodeMessage }}</div>
        </div>

        <!-- Node Connected Status -->
        <div class="mt-4 pt-3 border-t border-navy-lighter flex items-center justify-between text-xs text-gray-300">
          <span class="text-gray-400">Target Node:</span>
          <span class="font-mono text-gray-200 truncate ml-2 text-right">
            {{ isOnChainMode ? (targetNodePublicKey ? 'On-Chain (' + targetNodePublicKey.slice(0, 10) + '...)' : 'On-Chain Network Broadcast') : targetNodeUrl }}
          </span>
        </div>

          <!-- Cancel Link (identical to ViewHarvesterTxn.vue) -->
          <div class="text-center mt-3 pt-2">
            <router-link
              :to="{ name: 'ViewServices' }"
              class="content-center text-xs text-white border-b-2 border-white hover:text-gray-200"
            >{{ $t("general.cancel") }}</router-link>
          </div>
        </div>
      </div>
    </template>
  </TransactionLayout>

  <!-- Password Prompt Modal for Encrypt / Decrypt Remote Key -->
  <transition
    enter-active-class="animate__animated animate__fadeInDown"
    leave-active-class="animate__animated animate__fadeOutUp"
  >
    <div v-if="togglePasswordModal" class="popup-outer-lang fixed flex z-50">
      <div class="modal-popup-box">
        <div class="error error_box mb-3" v-if="passwordErr != ''">{{ passwordErr }}</div>
        <div class="text-center mt-2 text-xs font-semibold">{{ passwordModalTitle }}</div>
        <p class="text-center text-xxs text-gray-500 mt-1 px-2">{{ passwordModalDesc }}</p>
        <PasswordInput
          class="my-3"
          v-model="walletPasswdInput"
          :placeholder="$t('general.password')"
          :errorMessage="$t('general.passwordRequired')"
        />
        <button
          type="button"
          @click="onConfirmPasswordModal()"
          class="blue-btn font-semibold py-2 cursor-pointer text-center ml-auto mr-auto w-7/12 disabled:opacity-50 disabled:cursor-auto block"
          :disabled="!walletPasswdInput || walletPasswdInput.length < 8"
        >
          {{ passwordModalActionText }}
        </button>
        <div
          class="text-center cursor-pointer text-xs font-semibold text-blue-link mt-2"
          @click="closePasswordModal()"
        >
          {{ $t('general.cancel') }}
        </div>
      </div>
    </div>
  </transition>
  <div
    @click="closePasswordModal()"
    v-if="togglePasswordModal"
    class="fixed inset-0 bg-opacity-60 bg-gray-100 z-20"
  ></div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "primevue/usetoast";
import {
  encryptPrivateKeyV2,
  decryptPrivateKeyV2,
  isKeystoreV2,
} from "@/util/keystoreKdf";
import { useI18n } from "vue-i18n";
import TransactionLayout from "@/components/TransactionLayout.vue";
import SelectInputAccount from "@/components/SelectInputAccount.vue";
import PasswordInput from "@/components/PasswordInput.vue";
import { walletState } from "@/state/walletState";
import { AppState } from "@/state/appState";
import { networkState } from "@/state/networkState";
import { Helper } from "@/util/typeHelper";
import { WalletUtils } from "@/util/walletUtils";
import { TransactionState } from "@/state/transactionState";
import {
  Account,
  Address,
  LinkAction,
  PublicAccount,
  AccountType,
  Crypto,
  WalletAlgorithm,
  Password,
  EncryptedMessage,
  TransactionQueryParams,
  TransactionType,
} from "tsjs-xpx-chain-sdk";
import { copyToClipboard } from "@/util/functions";
import { commitSingleAtomicRecord } from "@/util/atomicPasswordChange";
import {
  ValidatorDiscoveryService,
  type VerifiedValidator,
} from "../services/ValidatorDiscoveryService";

const router = useRouter();
const toast = useToast();
const { t } = useI18n();

const selectedAddress = ref<string>("");
const selectedPublicKey = ref<string>("");
const accountBalance = ref<number>(0);
const nativeTokenName = computed(() => AppState.nativeToken?.label || "XPX");

const linkedRemotePubKey = ref<string>("");
const isLinked = computed(() => {
  return linkedRemotePubKey.value !== "" && linkedRemotePubKey.value !== "0".repeat(64);
});

const ephemeralAccount = ref<Account | null>(null);
const ephemeralRemotePubKey = computed(() => ephemeralAccount.value?.publicKey || "");

const showStep2PrivKey = ref<boolean>(false);
const remotePrivateKeyInput = ref<string>("");

const isValidForLinkedKey = (privHex: string): boolean => {
  if (!privHex || !/^[0-9a-fA-F]{64}$/.test(privHex)) return false;
  if (!linkedRemotePubKey.value || linkedRemotePubKey.value === "0".repeat(64)) return false;
  try {
    const acc = Account.createFromPrivateKey(privHex, AppState.networkType || 184, 1);
    return acc.publicKey.toUpperCase() === linkedRemotePubKey.value.toUpperCase();
  } catch {
    return false;
  }
};

interface EncryptedRemoteKeyData {
  algo: string; // "pass:scrypt-v2" (or legacy "pass:bip32")
  encrypted: string;
  iv: string;
}

// Review C-2 / M-3: Never cache wallet password in a reactive Vue ref!
const unlockedPrivateKey = ref<string>("");
const hasStoredEncryptedKey = ref<boolean>(false);

// Modal state
const togglePasswordModal = ref<boolean>(false);
const walletPasswdInput = ref<string>("");
const passwordErr = ref<string>("");
const passwordModalAction = ref<"unlock" | "link" | "saveRestored" | "unlockAndBroadcastOnChain">("unlock");
const passwordModalTitle = ref<string>("");
const passwordModalDesc = ref<string>("");
const passwordModalActionText = ref<string>("");

const getStoredRemoteKeyRecord = (
  keyIdentifier: string
): { type: "encrypted"; data: EncryptedRemoteKeyData } | null => {
  if (!keyIdentifier) return null;
  try {
    // rc-14.1 + rc-15 (Hunt #27 L-27-1): Read fresh authoritative `sw` from localStorage first.
    // Once the active wallet record is found in `sw`, treat its `remoteKeys` (or `{}` if omitted)
    // as strictly authoritative — NEVER fall back to stale in-memory `activeWallet.remoteKeys`!
    const activeWallet = walletState.currentLoggedInWallet;
    let unifiedMap: Record<string, any> | undefined = activeWallet?.remoteKeys;
    if (activeWallet) {
      try {
        const rawSw = localStorage.getItem("sw");
        if (rawSw) {
          const parsedSw = JSON.parse(rawSw);
          if (Array.isArray(parsedSw)) {
            const storedWallet = parsedSw.find(
              (w: any) => w && w.name === activeWallet.name && w.networkName === activeWallet.networkName
            );
            if (storedWallet) {
              unifiedMap =
                storedWallet.remoteKeys && typeof storedWallet.remoteKeys === "object"
                  ? storedWallet.remoteKeys
                  : {};
            }
          }
        }
      } catch {}
    }
    if (unifiedMap && typeof unifiedMap === "object") {
      const normId = keyIdentifier.replace(/-/g, "").toUpperCase();
      const rec =
        unifiedMap[keyIdentifier] ||
        unifiedMap[normId] ||
        Object.entries(unifiedMap).find(([k]) => k.replace(/-/g, "").toUpperCase() === normId)?.[1];
      if (rec && rec.encrypted && rec.iv) {
        return { type: "encrypted", data: rec };
      }
    }

    // Backwards-compatible fallback to legacy standalone `sirius_remote_key_*` entry (also purges plaintext leaks)
    const storageKey = "sirius_remote_key_" + keyIdentifier;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.encrypted && parsed.iv) {
        return { type: "encrypted", data: parsed };
      }
      // rc-11 (Hunt #25 V-4): Also purge JSON-encoded plaintext 64-hex strings or legacy {privateKey} objects
      if (
        (typeof parsed === "string" && /^[0-9a-fA-F]{64}$/.test(parsed.trim())) ||
        (parsed && typeof parsed === "object" && typeof parsed.privateKey === "string")
      ) {
        localStorage.removeItem(storageKey);
      }
    } catch {
      // Review C-2: Purge legacy plaintext 64-hex remote keys from localStorage instead of loading them
      if (/^[0-9a-fA-F]{64}$/.test(raw.trim())) {
        localStorage.removeItem(storageKey);
      }
    }
  } catch {}
  return null;
};

const saveEncryptedRemoteKey = (
  keyIdentifier: string,
  privateKeyHex: string,
  passwordStr: string
): boolean => {
  if (!keyIdentifier || !privateKeyHex || !passwordStr) return false;
  const activeWallet = walletState.currentLoggedInWallet;
  try {
    const encV2 = encryptPrivateKeyV2(passwordStr, privateKeyHex);
    const derivedPub = Account.createFromPrivateKey(
      privateKeyHex,
      AppState.networkType || 168,
      1
    ).publicKey;
    const payload: EncryptedRemoteKeyData & { publicKey?: string } = {
      algo: encV2.algo,
      encrypted: encV2.encrypted,
      iv: encV2.iv,
      publicKey: derivedPub,
    };

    // rc-14.1 (Astra RC14 stale-wallet): Merge into authoritative parsed `storedWallet` from `sw`
    // (never clobbering newer accounts/contacts/remoteKeys written in another tab), verify that
    // `passwordStr` still decrypts the stored wallet's latest account ciphertext, and commit atomically!
    if (activeWallet) {
      const prevSwRaw = localStorage.getItem("sw");
      if (!prevSwRaw) {
        throw new Error("Wallet storage (sw) is missing");
      }
      const storedWallets = JSON.parse(prevSwRaw);
      if (!Array.isArray(storedWallets)) {
        throw new Error("Wallet storage (sw) is malformed");
      }
      const walletIndex = storedWallets.findIndex(
        (w: any) => w && w.name === activeWallet.name && w.networkName === activeWallet.networkName
      );
      if (walletIndex < 0) {
        throw new Error("Active wallet not found in sw storage");
      }
      const storedWallet = storedWallets[walletIndex];
      if (Array.isArray(storedWallet.accounts) && storedWallet.accounts.length > 0) {
        const checkAcc = storedWallet.accounts[0];
        const checkPriv = WalletUtils.decryptPrivateKey(
          WalletUtils.createPassword(passwordStr),
          checkAcc.encrypted,
          checkAcc.iv
        );
        if (!checkPriv || !/^[0-9a-fA-F]{64}$/.test(checkPriv)) {
          throw new Error("Wallet password changed in another tab; reload and sign in again.");
        }
      }
      const mergedRemoteKeys = {
        ...(storedWallet.remoteKeys && typeof storedWallet.remoteKeys === "object"
          ? storedWallet.remoteKeys
          : {}),
        [keyIdentifier]: payload,
      };
      const nextStoredWallets = storedWallets.slice();
      nextStoredWallets[walletIndex] = {
        ...storedWallet,
        remoteKeys: mergedRemoteKeys,
      };
      commitSingleAtomicRecord(localStorage, "sw", JSON.stringify(nextStoredWallets), prevSwRaw);
      activeWallet.remoteKeys = mergedRemoteKeys;
      try {
        localStorage.removeItem("sirius_remote_key_" + keyIdentifier);
      } catch (_) {}
      return true;
    }

    localStorage.setItem("sirius_remote_key_" + keyIdentifier, JSON.stringify(payload));
    return true;
  } catch (err) {
    console.error("Failed to encrypt remote key for storage:", err);
    return false;
  }
};

const decryptStoredRecord = (record: EncryptedRemoteKeyData, passwordStr: string): string => {
  try {
    if (isKeystoreV2(record.encrypted)) {
      return decryptPrivateKeyV2(passwordStr, record.encrypted, record.iv);
    }
    const common = { password: passwordStr, privateKey: "" };
    const wallet = { encrypted: record.encrypted, iv: record.iv };
    Crypto.passwordToPrivateKey(common, wallet, WalletAlgorithm.Pass_bip32);
    return common.privateKey || "";
  } catch {
    return "";
  }
};

const openPasswordModal = (action: "unlock" | "link" | "saveRestored" | "unlockAndBroadcastOnChain") => {
  passwordModalAction.value = action;
  walletPasswdInput.value = "";
  passwordErr.value = "";

  if (action === "unlock") {
    passwordModalTitle.value = "Unlock Remote Harvesting Key";
    passwordModalDesc.value = "Enter your wallet password to decrypt your saved remote private key.";
    passwordModalActionText.value = "Unlock Key";
  } else if (action === "unlockAndBroadcastOnChain") {
    passwordModalTitle.value = "Broadcast On-Chain Delegation";
    passwordModalDesc.value = "Enter your wallet password to encrypt your remote key for the validator node.";
    passwordModalActionText.value = "Encrypt & Broadcast On-Chain";
  } else if (action === "link") {
    passwordModalTitle.value = "Encrypt & Save Remote Key";
    passwordModalDesc.value = "Enter your wallet password to encrypt your newly generated remote key before linking.";
    passwordModalActionText.value = "Encrypt & Link Account";
  } else if (action === "saveRestored") {
    passwordModalTitle.value = "Encrypt & Save Restored Key";
    passwordModalDesc.value = "Enter your wallet password to encrypt your restored remote key into browser storage.";
    passwordModalActionText.value = "Encrypt & Save Key";
  }
  togglePasswordModal.value = true;
};

const closePasswordModal = () => {
  togglePasswordModal.value = false;
  walletPasswdInput.value = "";
  passwordErr.value = "";
};

const executeOnChainDelegation = async (password: string, remoteKey: string) => {
  const currentAccount = walletState.currentLoggedInWallet?.accounts.find(
    (a) => a.address === selectedAddress.value
  );
  if (!currentAccount) {
    throw new Error("Current wallet account not found.");
  }
  let senderPrivKey: string;
  try {
    senderPrivKey = WalletUtils.decryptPrivateKey(
      new Password(password),
      currentAccount.encrypted,
      currentAccount.iv
    );
  } catch {
    throw new Error("Failed to decrypt sender account private key.");
  }

  // rc-11 (Hunt #25 V-1): Refuse to encrypt a remote harvesting private key to an unverified
  // permissionless on-chain metadata candidate — require a verified default or explicit custom node public key!
  const activeSelVal =
    selectedValidatorId.value !== "custom"
      ? discoveredValidators.value.find((v) => v.id === selectedValidatorId.value)
      : null;
  if (activeSelVal && activeSelVal.unverifiedMetadata) {
    throw new Error(
      "Security refusal: cannot encrypt remote harvesting key to an unverified on-chain metadata entry. Verify the validator's public key manually in Custom Node mode."
    );
  }

  const targetNodeKey = targetNodePublicKey.value;
  if (!targetNodeKey || targetNodeKey.length !== 64) {
    throw new Error("Target validator node public key is missing or invalid.");
  }

  const payloadObj = {
    type: "sirius.delegated_staking",
    version: 1,
    action: "link",
    remotePrivateKey: remoteKey,
  };
  const payloadJson = JSON.stringify(payloadObj);
  const nodePubAcc = PublicAccount.createFromPublicKey(
    targetNodeKey,
    AppState.networkType
  );
  const encMsg = EncryptedMessage.create(
    payloadJson,
    nodePubAcc,
    senderPrivKey
  );

  let recipientPubAcc = nodePubAcc;
  try {
    if (AppState.chainAPI && AppState.chainAPI.accountAPI) {
      const targetAccInfo = await AppState.chainAPI.accountAPI.getAccountInfo(nodePubAcc.address);
      if (
        ((targetAccInfo.accountType as any) === AccountType.Remote || (targetAccInfo.accountType as any) === 2) &&
        targetAccInfo.linkedAccountKey &&
        targetAccInfo.linkedAccountKey !== "0".repeat(64)
      ) {
        // Target is a remote harvester key; redirect transfer recipient to linked main account
        recipientPubAcc = PublicAccount.createFromPublicKey(
          targetAccInfo.linkedAccountKey,
          AppState.networkType
        );
      }
    }
  } catch (lookupErr) {
    console.warn("[DelegatedHarvesting] Target account info lookup fallback:", lookupErr);
  }

  const transferTx = AppState.buildTxn
    .transferBuilder()
    .recipient(recipientPubAcc.address)
    .mosaics([])
    .message(encMsg)
    .build();

  TransactionState.unsignedTransactionPayload = transferTx.serialize();
  TransactionState.selectedAddress = selectedAddress.value;

  if (selectedAddress.value) {
    const isMainnet = AppState.networkType === 184;
    const defaultNodeName = isMainnet ? "mainnet-validator-zaginagaldica" : "testnet2-validator";
    const nodeName = selectedValidator.value?.name || (targetNodeKey === "1D339BA5E197D7AB2E4BFA9312B5C115040740F9F00C5E3BD7EA6F911B5827F2" ? "mainnet-validator-zaginagaldica" : defaultNodeName);
    sessionStorage.setItem(
      `pending_delegation_${selectedAddress.value}`,
      JSON.stringify({
        nodePublicKey: targetNodeKey,
        nodeName: nodeName,
        nodeEndpoint: targetNodeUrl.value,
        initiatedAt: Date.now(),
      })
    );
  }

  isSubmitting.value = false;
  router.push({ name: "ViewConfirmTransaction" });
};

const onConfirmPasswordModal = async () => {
  const pwd = walletPasswdInput.value;
  if (!pwd || pwd.length < 8) {
    passwordErr.value = "Password must be at least 8 characters.";
    return;
  }

  const walletName = walletState.currentLoggedInWallet?.name || "";
  const netName = networkState.chainNetworkName;
  if (!WalletUtils.verifyWalletPassword(walletName, netName, pwd)) {
    passwordErr.value = t("general.walletPasswordInvalid", { name: walletName });
    return;
  }

  if (passwordModalAction.value === "unlock") {
    const record =
      getStoredRemoteKeyRecord(selectedAddress.value) ||
      getStoredRemoteKeyRecord(linkedRemotePubKey.value);

    if (record && record.type === "encrypted") {
      const dec = decryptStoredRecord(record.data, pwd);
      if (dec && isValidForLinkedKey(dec)) {
        // Transparently upgrade legacy pass:bip32 remote key storage to salted scrypt-v2
        let upgradeFailed = false;
        if (!isKeystoreV2(record.data.encrypted)) {
          const okAddr = selectedAddress.value ? saveEncryptedRemoteKey(selectedAddress.value, dec, pwd) : true;
          const okPub = linkedRemotePubKey.value ? saveEncryptedRemoteKey(linkedRemotePubKey.value, dec, pwd) : true;
          upgradeFailed = !okAddr || !okPub;
        }
        unlockedPrivateKey.value = dec;
        remotePrivateKeyInput.value = dec;
        restoredPrivateKeyInput.value = dec;
        closePasswordModal();
        toast.add({
          severity: upgradeFailed ? "warn" : "success",
          summary: upgradeFailed ? "Key Decrypted (Storage Upgrade Deferred)" : "Key Decrypted",
          detail: upgradeFailed
            ? "Remote key decrypted, but could not persist scrypt-v2 storage upgrade (storage busy/modified in another tab)."
            : "Remote private key successfully decrypted!",
          group: "br-custom",
          life: upgradeFailed ? 5000 : 3000,
        });
      } else {
        passwordErr.value = "Decrypted key does not match the on-chain linked account.";
      }
    } else {
      closePasswordModal();
    }
  } else if (passwordModalAction.value === "link") {
    if (ephemeralAccount.value && selectedAddress.value) {
      const savedOk = saveEncryptedRemoteKey(
        selectedAddress.value,
        ephemeralAccount.value.privateKey,
        pwd
      );
      if (!savedOk) {
        passwordErr.value = "Could not save encrypted remote key to browser storage (storage full or blocked). Download a backup first.";
        return;
      }
      unlockedPrivateKey.value = ephemeralAccount.value.privateKey;
      closePasswordModal();
      executeBroadcastLink();
    }
  } else if (passwordModalAction.value === "saveRestored") {
    const k = restoredPrivateKeyInput.value.trim();
    if (k && isValidForLinkedKey(k)) {
      const okAddr = selectedAddress.value ? saveEncryptedRemoteKey(selectedAddress.value, k, pwd) : true;
      const okPub = linkedRemotePubKey.value ? saveEncryptedRemoteKey(linkedRemotePubKey.value, k, pwd) : true;
      if (!okAddr || !okPub) {
        passwordErr.value = "Could not save encrypted remote key to browser storage (storage full or blocked).";
        return;
      }
      unlockedPrivateKey.value = k;
      remotePrivateKeyInput.value = k;
      hasStoredEncryptedKey.value = true;
      closePasswordModal();
      toast.add({
        severity: "success",
        summary: "Key Encrypted & Saved",
        detail: "Remote key verified, encrypted, and saved to browser storage!",
        group: "br-custom",
        life: 3000,
      });
    }
  } else if (passwordModalAction.value === "unlockAndBroadcastOnChain") {
    // If remote key is not yet decrypted in memory, decrypt it with this password
    if (!unlockedPrivateKey.value) {
      const record =
        getStoredRemoteKeyRecord(selectedAddress.value) ||
        getStoredRemoteKeyRecord(linkedRemotePubKey.value);
      if (record && record.type === "encrypted") {
        const dec = decryptStoredRecord(record.data, pwd);
        if (dec && isValidForLinkedKey(dec)) {
          if (!isKeystoreV2(record.data.encrypted)) {
            const okAddr = selectedAddress.value ? saveEncryptedRemoteKey(selectedAddress.value, dec, pwd) : true;
            const okPub = linkedRemotePubKey.value ? saveEncryptedRemoteKey(linkedRemotePubKey.value, dec, pwd) : true;
            if (!okAddr || !okPub) {
              toast.add({
                severity: "warn",
                summary: "Storage Upgrade Deferred",
                detail: "Remote key unlocked, but scrypt-v2 storage upgrade could not be saved (storage busy/modified in another tab).",
                group: "br-custom",
                life: 5000,
              });
            }
          }
          unlockedPrivateKey.value = dec;
          remotePrivateKeyInput.value = dec;
          restoredPrivateKeyInput.value = dec;
        }
      }
    }

    const keyToUse = activeOrSavedPrivateKey.value || unlockedPrivateKey.value || remotePrivateKeyInput.value.trim();
    if (!keyToUse) {
      passwordErr.value = "Remote key missing.";
      return;
    }

    try {
      await executeOnChainDelegation(pwd, keyToUse);
      closePasswordModal();
    } catch (err: any) {
      passwordErr.value = `Failed to create encrypted delegation transaction: ${err.message}`;
    }
    return;
  }
};

const restoredPrivateKeyInput = ref<string>("");

const restoredKeyMismatch = computed(() => {
  const k = restoredPrivateKeyInput.value.trim();
  if (!k) return false;
  if (!/^[0-9a-fA-F]{64}$/.test(k)) return true;
  return !isValidForLinkedKey(k);
});

watch(restoredPrivateKeyInput, (newVal) => {
  const k = newVal.trim();
  if (k && isValidForLinkedKey(k)) {
    remotePrivateKeyInput.value = k;
    unlockedPrivateKey.value = k;
    openPasswordModal("saveRestored");
  }
});

const activeOrSavedPrivateKey = computed(() => {
  if (isLinked.value) {
    if (unlockedPrivateKey.value && isValidForLinkedKey(unlockedPrivateKey.value.trim())) {
      return unlockedPrivateKey.value.trim();
    }
    if (restoredPrivateKeyInput.value && isValidForLinkedKey(restoredPrivateKeyInput.value.trim())) {
      return restoredPrivateKeyInput.value.trim();
    }
    if (remotePrivateKeyInput.value && isValidForLinkedKey(remotePrivateKeyInput.value.trim())) {
      return remotePrivateKeyInput.value.trim();
    }
    // Never return an unverified random key when linked
    return "";
  }

  return ephemeralAccount.value?.privateKey || "";
});

const copyKey = (val: string) => {
  if (!val) return;
  copyToClipboard(val);
  toast.add({
    severity: "info",
    summary: "Copied",
    detail: "Remote private key copied to clipboard!",
    group: "br-custom",
    life: 3000,
  });
};

const downloadBackupFile = () => {
  const priv = activeOrSavedPrivateKey.value;
  if (!priv) return;
  const content = `=== Sirius Delegated Harvester Key Backup ===
Generated: ${new Date().toISOString()}
Owner Account Address: ${selectedAddress.value}
Linked Remote Public Key: ${linkedRemotePubKey.value || ephemeralRemotePubKey.value}
Remote Private Key: ${priv}

IMPORTANT NOTES:
1. This remote key pair contains 0 XPX funds.
2. It is exclusively used by your chosen Sirius validator node to sign harvested blocks.
3. Save this file safely so you can activate or reconnect your account to any validator node anytime.
`;
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sirius-remote-key-${selectedAddress.value || "backup"}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast.add({
    severity: "info",
    summary: "Backup Saved",
    detail: "Downloaded remote key backup file.",
    group: "br-custom",
    life: 4000,
  });
};

const isHarvesterRegistered = ref<boolean>(false);
const isMaturing = ref<boolean>(false);

// Dynamic Node delegation & discovery state
const isDiscoveringNodes = ref<boolean>(false);
const discoveredValidators = ref<VerifiedValidator[]>([]);
const selectedValidatorId = ref<string>("default-local-node");
const customNodeUrl = ref<string>("http://localhost:8080");
const isProbingCustom = ref<boolean>(false);
const customProbeResult = ref<VerifiedValidator | null>(null);

const isDeactivating = ref<boolean>(false);
const isKeyHotloadedOnNode = ref<boolean>(false);
const isDelegationAnnouncedOnChain = ref<boolean>(false);
const isDelegationPendingConfirmation = ref<boolean>(false);
const showStep4IncompleteWarning = ref<boolean>(false);
const showReannounceForm = ref<boolean>(false);
const lastSignedBlockHeight = ref<number>(0);

const isActivelyHarvesting = computed(() => {
  return isHarvesterRegistered.value && (isKeyHotloadedOnNode.value || (isDelegationAnnouncedOnChain.value && !isDelegationPendingConfirmation.value) || lastSignedBlockHeight.value > 0);
});

const activeNodeName = computed(() => {
  if (selectedAddress.value) {
    const saved = localStorage.getItem(`delegated_node_${selectedAddress.value}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.nodeName) return parsed.nodeName;
      } catch {}
    }
  }
  if (selectedValidator.value) return selectedValidator.value.name;
  return AppState.networkType === 184 ? "mainnet-validator-zaginagaldica" : "testnet2-validator";
});

const CSP_ALLOWED_CONNECT_ORIGINS = new Set<string>([
  "https://sirius-server.tail4843ae.ts.net",
  "https://arcturus.xpxsirius.io",
  "https://arcturus.xpxsirius.io:3000",
  "https://lyrasithara.xpxsirius.io",
  "https://lyrasithara.xpxsirius.io:3000",
  "https://betelgeuse.xpxsirius.io",
  "https://betelgeuse.xpxsirius.io:3000",
  "https://aldebaran.xpxsirius.io",
  "https://aldebaran.xpxsirius.io:3000",
  "https://api-1.testnet2.xpxsirius.io",
  "https://api-1.testnet2.xpxsirius.io:3000",
  "https://api-2.testnet2.xpxsirius.io",
  "https://api-2.testnet2.xpxsirius.io:3000",
  "https://bctestnet3.brimstone.xpxsirius.io",
  "https://bctestnet3.brimstone.xpxsirius.io:3000",
]);

const CUSTOM_VALIDATOR_UNAVAILABLE_MSG =
  "Custom validators are not available on this deployment.";

const isEndpointAllowedByCsp = (rawUrl: string): boolean => {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed || trimmed === "onchain") return false;
  try {
    const parsed = new URL(trimmed);
    if (typeof window !== "undefined" && window.location && parsed.origin === window.location.origin) {
      return true;
    }
    return CSP_ALLOWED_CONNECT_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
};

const checkNodeHotloadStatus = async () => {
  // Query validator node only if endpoint is allowed by strict CSP connect-src
  if (!targetNodeUrl.value || !isEndpointAllowedByCsp(targetNodeUrl.value)) return;
  try {
    const res = await fetch(`${targetNodeUrl.value}/api/harvesting/delegated/list`);
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list)) {
        const targetPub = linkedRemotePubKey.value.toUpperCase();
        isKeyHotloadedOnNode.value = list.some(
          (k: any) =>
            (k.harvesterPublicKey && k.harvesterPublicKey.toUpperCase() === targetPub) ||
            (k.fileName && selectedAddress.value && k.fileName.includes(selectedAddress.value))
        );
      }
    }
  } catch {
    // If direct REST is blocked by Mixed-Content or CORS, on-chain state remains authoritative
  }
};

const deactivateAndUnlink = async () => {
  if (
    !confirm(
      "Are you sure you want to stop delegated staking? This will remove your remote key from the validator node and prompt an on-chain Unlink transaction."
    )
  ) {
    return;
  }
  isDeactivating.value = true;
  try {
    const safeName = selectedAddress.value || linkedRemotePubKey.value;
    if (safeName && targetNodeUrl.value && isEndpointAllowedByCsp(targetNodeUrl.value)) {
      try {
        await fetch(`${targetNodeUrl.value}/api/harvesting/delegated/remove`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileName: safeName + ".key" }),
        });
      } catch (nodeErr) {
        console.warn("Failed to remove key from validator node:", nodeErr);
      }
    }

    if (selectedAddress.value) {
      localStorage.removeItem(`delegated_node_${selectedAddress.value}`);
    }
    isDelegationAnnouncedOnChain.value = false;
    isKeyHotloadedOnNode.value = false;
    showReannounceForm.value = false;
    toast.add({
      severity: "info",
      summary: "Node Key Removed",
      detail: "Remote key removed from validator node. Now initiating on-chain Unlink...",
      life: 4000,
    });

    broadcastUnlink();
  } catch (err: any) {
    console.error("Deactivation error:", err);
  } finally {
    isDeactivating.value = false;
  }
};

const refreshValidators = async () => {
  isDiscoveringNodes.value = true;
  try {
    const list = await ValidatorDiscoveryService.discoverAndProbeAll();
    discoveredValidators.value = list;
    if (selectedValidatorId.value !== "custom") {
      const match = list.find((v) => v.id === selectedValidatorId.value && !v.unverifiedMetadata);
      if (!match) {
        // rc-11 (Hunt #25 V-1): NEVER auto-select permissionless unverified on-chain metadata candidates!
        const firstVerifiedDefault = list.find((v) => v.eligible && v.isDefault && !v.unverifiedMetadata);
        selectedValidatorId.value = firstVerifiedDefault ? firstVerifiedDefault.id : "";
      }
    }
  } catch (err) {
    console.error("Failed to discover validator nodes:", err);
  } finally {
    isDiscoveringNodes.value = false;
  }
};

const probeCustomNode = async () => {
  const raw = customNodeUrl.value.trim();
  if (!raw) return;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    customProbeResult.value = {
      id: "custom",
      name: "Custom Node (On-Chain Key)",
      endpoint: "onchain",
      nodePublicKey: raw.toUpperCase(),
      online: true,
      pingMs: 0,
      activeSlots: 0,
      maxSlots: 0,
      features: ["onchain_delegated_listener"],
      eligible: true,
    };
    return;
  }
  if (!isEndpointAllowedByCsp(raw)) {
    customProbeResult.value = {
      id: "custom",
      name: "Custom Node",
      endpoint: raw,
      online: false,
      pingMs: 0,
      activeSlots: 0,
      maxSlots: 0,
      features: [],
      eligible: false,
      statusReason: CUSTOM_VALIDATOR_UNAVAILABLE_MSG,
    };
    return;
  }
  isProbingCustom.value = true;
  try {
    const res = await ValidatorDiscoveryService.probeValidatorHealth({
      id: "custom",
      name: "Custom Node",
      endpoint: raw,
    });
    customProbeResult.value = res;
  } catch (err) {
    console.error("Failed to probe custom node:", err);
  } finally {
    isProbingCustom.value = false;
  }
};

const selectedValidator = computed(() => {
  if (selectedValidatorId.value === "custom") return null;
  return discoveredValidators.value.find((v) => v.id === selectedValidatorId.value) || null;
});

const targetNodeUrl = computed(() => {
  if (selectedValidatorId.value === "custom") {
    return customNodeUrl.value.trim().replace(/\/+$/, "");
  }
  return selectedValidator.value?.endpoint || "http://localhost:8080";
});

const targetNodePublicKey = computed(() => {
  if (selectedValidatorId.value === "custom") {
    return customProbeResult.value?.nodePublicKey || (customNodeUrl.value.trim().length === 64 ? customNodeUrl.value.trim().toUpperCase() : "");
  }
  return selectedValidator.value?.nodePublicKey || "";
});

const isOnChainMode = computed(() => {
  if (selectedValidator.value) {
    if (
      selectedValidator.value.endpoint === "onchain" ||
      selectedValidator.value.features?.includes("onchain_delegated_listener")
    ) {
      return true;
    }
    if (
      typeof location !== "undefined" &&
      location.protocol === "https:" &&
      selectedValidator.value.endpoint.startsWith("http://") &&
      !selectedValidator.value.endpoint.includes("localhost") &&
      !selectedValidator.value.endpoint.includes("127.0.0.1")
    ) {
      return true;
    }
  }
  if (selectedValidatorId.value === "custom") {
    return customProbeResult.value?.endpoint === "onchain" || customNodeUrl.value.trim().length === 64;
  }
  return false;
});

const showKey = ref<boolean>(false);
const isSubmitting = ref<boolean>(false);
const nodeMessage = ref<string>("");
const nodeSuccess = ref<boolean>(false);

const isKeyValid = computed(() => {
  if (hasStoredEncryptedKey.value && isLinked.value) return true;
  const k = remotePrivateKeyInput.value.trim();
  return /^[0-9a-fA-F]{64}$/.test(k);
});

const derivedRemotePubKey = computed(() => {
  const k = remotePrivateKeyInput.value.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(k)) return "";
  try {
    const acc = Account.createFromPrivateKey(k, AppState.networkType || 184, 1);
    return acc.publicKey;
  } catch {
    return "";
  }
});

const isKeyMatchingLinked = computed(() => {
  if (!isLinked.value) return false;
  if (hasStoredEncryptedKey.value) return true;
  if (!derivedRemotePubKey.value) return false;
  return derivedRemotePubKey.value.toUpperCase() === linkedRemotePubKey.value.toUpperCase();
});

// Review M-3: Do not auto-save remotePrivateKeyInput using a cached session password; user encrypts explicitly via modal.

const hasMinimumBalance = computed(() => {
  return accountBalance.value >= 100000;
});

const canActivateOnNode = computed(() => {
  const isTargetEligible =
    selectedValidatorId.value === "custom"
      ? (customProbeResult.value ? customProbeResult.value.eligible : true)
      : (selectedValidator.value ? selectedValidator.value.eligible : true);

  const hasKeyReadyOrStored =
    (hasStoredEncryptedKey.value && isLinked.value) ||
    (isKeyValid.value && isKeyMatchingLinked.value);

  return (
    isTargetEligible &&
    hasKeyReadyOrStored &&
    hasMinimumBalance.value &&
    isLinked.value &&
    isHarvesterRegistered.value
  );
});

// Format numbers
const formatNumber = (num: number) => {
  return Number(num).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
};

// Generate fresh ephemeral account
const generateEphemeralAccount = () => {
  ephemeralAccount.value = Account.generateNewAccount(AppState.networkType);
  if (!remotePrivateKeyInput.value && ephemeralAccount.value) {
    remotePrivateKeyInput.value = ephemeralAccount.value.privateKey;
  }
};

// Account selection callbacks
const onSelectAddress = async (address: string) => {
  selectedAddress.value = address;
  await refreshAccountDetails();
  if (!isLinked.value && !ephemeralAccount.value) {
    generateEphemeralAccount();
  }
};

const onSelectPublicKey = (pubKey: string) => {
  selectedPublicKey.value = pubKey;
};

// Query on-chain account info
const refreshAccountDetails = async () => {
  if (!selectedAddress.value || !AppState.chainAPI) return;

  try {
    const accInfo = await AppState.chainAPI.accountAPI.getAccountInfo(
      Address.createFromRawAddress(selectedAddress.value)
    );

    // 1. Balance
    const assetIndex = accInfo.mosaics.findIndex(
      (m) => m.id.toHex() === AppState.nativeToken.assetId
    );
    if (assetIndex !== -1) {
      accountBalance.value =
        accInfo.mosaics[assetIndex].amount.compact() /
        Math.pow(10, AppState.nativeToken.divisibility);
    } else {
      accountBalance.value = 0;
    }

    // 2. Linked key
    linkedRemotePubKey.value = accInfo.linkedAccountKey || "";
    if (isLinked.value) {
      const record =
        getStoredRemoteKeyRecord(selectedAddress.value) ||
        getStoredRemoteKeyRecord(linkedRemotePubKey.value);

      if (record) {
        if (record.type === "encrypted") {
          hasStoredEncryptedKey.value = true;
          if (unlockedPrivateKey.value && isValidForLinkedKey(unlockedPrivateKey.value)) {
            remotePrivateKeyInput.value = unlockedPrivateKey.value;
            restoredPrivateKeyInput.value = unlockedPrivateKey.value;
          } else {
            unlockedPrivateKey.value = "";
            remotePrivateKeyInput.value = "";
            restoredPrivateKeyInput.value = "";
          }
        }
      } else {
        hasStoredEncryptedKey.value = false;
        if (!unlockedPrivateKey.value || !isValidForLinkedKey(unlockedPrivateKey.value)) {
          unlockedPrivateKey.value = "";
          remotePrivateKeyInput.value = "";
          restoredPrivateKeyInput.value = "";
        }
      }
    } else {
      hasStoredEncryptedKey.value = false;
      unlockedPrivateKey.value = "";
      restoredPrivateKeyInput.value = "";
      if (!ephemeralAccount.value) {
        generateEphemeralAccount();
      }
      if (ephemeralAccount.value) {
        remotePrivateKeyInput.value = ephemeralAccount.value.privateKey;
      }
    }

    // 3. Maturation check (snapshots with 0 balance)
    const accSnapshots = (accInfo as any).snapshots;
    if (accSnapshots && accSnapshots.length > 0) {
      const hasZero = accSnapshots.some(
        (s: any) => s.amount === "0" || s.amount === 0
      );
      isMaturing.value = hasZero;
    } else {
      isMaturing.value = false;
    }

    // 4. Check Harvester Committee Registration
    const targetHarvKey = isLinked.value
      ? linkedRemotePubKey.value
      : selectedPublicKey.value;

    if (targetHarvKey && targetHarvKey !== "0".repeat(64)) {
      try {
        const harvInfo =
          await AppState.chainAPI.harvesterAPI.getAccountHarvestingHarvesterInfo(
            Helper.createPublicAccount(targetHarvKey, AppState.networkType)
          );
        isHarvesterRegistered.value = harvInfo && harvInfo.length > 0;
        if (harvInfo && harvInfo.length > 0) {
          const first = harvInfo[0];
          lastSignedBlockHeight.value = first.lastSigningBlockHeight ? first.lastSigningBlockHeight.compact() : 0;
        } else {
          lastSignedBlockHeight.value = 0;
        }
      } catch {
        isHarvesterRegistered.value = false;
        lastSignedBlockHeight.value = 0;
      }
    }
    await checkNodeHotloadStatus();

    // Inspect on-chain outgoing transactions and unconfirmed transactions for delegation announcements
    if (selectedAddress.value && selectedPublicKey.value && AppState.chainAPI && AppState.chainAPI.accountAPI) {
      try {
        const pubAcc = Helper.createPublicAccount(selectedPublicKey.value, AppState.networkType);
        const [txs, unconfirmedTxs] = await Promise.all([
          AppState.chainAPI.accountAPI.outgoingTransactions(pubAcc, new TransactionQueryParams()).catch(() => []),
          AppState.chainAPI.accountAPI.unconfirmedTransactions(pubAcc, new TransactionQueryParams()).catch(() => [])
        ]);

        const confirmedDelegationTx = Array.isArray(txs) ? txs.find(
          (t: any) =>
            (t.type === 16724 || (t.type as any) === TransactionType.TRANSFER) &&
            t.message &&
            t.message.type === 1
        ) : null;

        const unconfirmedDelegationTx = Array.isArray(unconfirmedTxs) ? unconfirmedTxs.find(
          (t: any) =>
            (t.type === 16724 || (t.type as any) === TransactionType.TRANSFER) &&
            t.message &&
            t.message.type === 1
        ) : null;

        if (confirmedDelegationTx || unconfirmedDelegationTx) {
          isDelegationPendingConfirmation.value = !confirmedDelegationTx && !!unconfirmedDelegationTx;
          isDelegationAnnouncedOnChain.value = true;
          showStep4IncompleteWarning.value = false;
          if (selectedAddress.value) {
            sessionStorage.removeItem(`pending_delegation_${selectedAddress.value}`);
            const delegationTx = confirmedDelegationTx || unconfirmedDelegationTx;
            const recipientRaw = (delegationTx as any).recipient?.address || (delegationTx as any).recipient;
            const cleanRecipient = typeof recipientRaw === "string" ? recipientRaw : (recipientRaw?.plain?.() || "");

            const matchedValidator = discoveredValidators.value.find(
              (v) => (v.nodePublicKey && Helper.createPublicAccount(v.nodePublicKey, AppState.networkType).address.plain() === cleanRecipient) ||
                     (v.nodePublicKey && v.nodePublicKey.toUpperCase() === cleanRecipient.toUpperCase())
            );

            const isMainnet = AppState.networkType === 184;
            const resolvedNodeName = matchedValidator?.name ||
              (cleanRecipient === "1D339BA5E197D7AB2E4BFA9312B5C115040740F9F00C5E3BD7EA6F911B5827F2" || cleanRecipient.includes("1D33")
                ? "mainnet-validator-zaginagaldica"
                : (cleanRecipient ? `Validator (${cleanRecipient.slice(0, 6)}...${cleanRecipient.slice(-4)})` : (isMainnet ? "mainnet-validator-zaginagaldica" : "testnet2-validator")));

            localStorage.setItem(
              `delegated_node_${selectedAddress.value}`,
              JSON.stringify({
                nodePublicKey: matchedValidator?.nodePublicKey || (isMainnet ? "1D339BA5E197D7AB2E4BFA9312B5C115040740F9F00C5E3BD7EA6F911B5827F2" : (targetNodePublicKey.value || "")),
                nodeName: resolvedNodeName,
                announcedAt: Date.now(),
              })
            );
          }
        } else {
          // Neither confirmed nor unconfirmed delegation found on-chain
          isDelegationAnnouncedOnChain.value = false;
          isDelegationPendingConfirmation.value = false;
          if (selectedAddress.value) {
            const pendingIntent = sessionStorage.getItem(`pending_delegation_${selectedAddress.value}`);
            if (pendingIntent) {
              showStep4IncompleteWarning.value = true;
            }
            // Clear stale local storage entry if account hasn't harvested and key is not hotloaded on node
            if (lastSignedBlockHeight.value === 0 && !isKeyHotloadedOnNode.value) {
              localStorage.removeItem(`delegated_node_${selectedAddress.value}`);
            }
          }
        }
      } catch (outgoingErr) {
        console.warn("Could not inspect outgoing delegation transactions:", outgoingErr);
      }
    }
  } catch (err) {
    console.error("Error refreshing account details:", err);
  }
};

// Broadcast AccountLink (always prompt via password modal; never cache wallet password in reactive state)
const broadcastLink = () => {
  if (!ephemeralAccount.value || !selectedAddress.value) return;
  openPasswordModal("link");
};

const executeBroadcastLink = () => {
  if (!ephemeralAccount.value) return;
  const linkTx = AppState.buildTxn
    .accountLinkBuilder()
    .remoteAccountKey(ephemeralAccount.value.publicKey)
    .linkAction(LinkAction.Link)
    .build();

  TransactionState.unsignedTransactionPayload = linkTx.serialize();
  TransactionState.selectedAddress = selectedAddress.value;
  router.push({ name: "ViewConfirmTransaction" });
};

// Broadcast Unlink
const broadcastUnlink = () => {
  if (!linkedRemotePubKey.value) return;
  const unlinkTx = AppState.buildTxn
    .accountLinkBuilder()
    .remoteAccountKey(linkedRemotePubKey.value)
    .linkAction(LinkAction.Unlink)
    .build();

  TransactionState.unsignedTransactionPayload = unlinkTx.serialize();
  TransactionState.selectedAddress = selectedAddress.value;
  router.push({ name: "ViewConfirmTransaction" });
};

// Broadcast AddHarvester
const broadcastAddHarvester = () => {
  const harvPub = isLinked.value
    ? linkedRemotePubKey.value
    : selectedPublicKey.value;
  const harvPubAcc = PublicAccount.createFromPublicKey(
    harvPub,
    AppState.networkType
  );

  const addHarvTx = AppState.buildTxn
    .addHarvesterBuilder()
    .harvesterKey(harvPubAcc)
    .build();

  TransactionState.unsignedTransactionPayload = addHarvTx.serialize();
  TransactionState.selectedAddress = selectedAddress.value;
  router.push({ name: "ViewConfirmTransaction" });
};

// Submit encrypted on-chain delegation (Review C-2: plaintext HTTP remotePrivateKey POST is permanently disabled)
const submitKeyToNode = async () => {
  if (!hasMinimumBalance.value) {
    nodeSuccess.value = false;
    nodeMessage.value = `Cannot activate: Account balance (${formatNumber(accountBalance.value)} ${nativeTokenName.value}) is below the required 100,000 ${nativeTokenName.value}.`;
    return;
  }

  if (!isLinked.value) {
    nodeSuccess.value = false;
    nodeMessage.value = "Cannot activate: Account is not linked on-chain. Please complete Step 2 (Link Account Key) first.";
    return;
  }

  if (!isHarvesterRegistered.value) {
    nodeSuccess.value = false;
    nodeMessage.value = "Cannot activate: Account is not registered in the Harvester Committee on-chain. Please complete Step 3 (Register Harvester) first.";
    return;
  }

  // Review C-2: Never POST remotePrivateKey in plaintext JSON to any HTTP node endpoint.
  // Require on-chain Catapult EncryptedMessage delegation encrypted to the validator's public key.
  const targetKey = targetNodePublicKey.value;
  if (!isOnChainMode.value || !targetKey || targetKey.length !== 64) {
    nodeSuccess.value = false;
    nodeMessage.value =
      "Security refusal: Direct plaintext HTTP remote-key submission is disabled. Select an eligible validator with a valid 64-hex public key for encrypted on-chain delegation.";
    return;
  }

  // If stored key is encrypted and not yet unlocked, prompt user once via modal to decrypt & sign on-chain
  if (hasStoredEncryptedKey.value && (!activeOrSavedPrivateKey.value || !unlockedPrivateKey.value)) {
    openPasswordModal("unlockAndBroadcastOnChain");
    return;
  }

  const keyToUse = activeOrSavedPrivateKey.value || remotePrivateKeyInput.value.trim();
  if (!keyToUse || !isValidForLinkedKey(keyToUse)) {
    nodeSuccess.value = false;
    nodeMessage.value = "Cannot activate: The entered private key does not match the on-chain linked public key.";
    return;
  }

  openPasswordModal("unlockAndBroadcastOnChain");
};

onMounted(async () => {
  const defaultAcc = walletState.currentLoggedInWallet?.selectDefaultAccount();
  if (defaultAcc) {
    selectedAddress.value = defaultAcc.address;
    selectedPublicKey.value = defaultAcc.publicKey;
    await refreshAccountDetails();
  }
  if (!isLinked.value && !ephemeralAccount.value) {
    generateEphemeralAccount();
  }
  refreshValidators();
});

onUnmounted(() => {
  // Wipe any decrypted private keys / modal password from component refs on navigation leave
  unlockedPrivateKey.value = "";
  remotePrivateKeyInput.value = "";
  restoredPrivateKeyInput.value = "";
  walletPasswdInput.value = "";
});
</script>
