(function () {
  'use strict';

  const NETWORKS = {
    '97': {
      chainIdHex: '0x61',
      name: 'BSC Testnet',
      nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
      rpcUrls: [
        'https://bsc-testnet-rpc.publicnode.com',
        'https://data-seed-prebsc-1-s1.binance.org:8545',
        'https://data-seed-prebsc-2-s1.binance.org:8545',
      ],
      explorer: 'https://testnet.bscscan.com',
      defaultVault: '0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3',
    },
    '56': {
      chainIdHex: '0x38',
      name: 'BSC Mainnet',
      nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
      rpcUrls: [
        'https://bsc-dataseed.binance.org',
        'https://bsc-rpc.publicnode.com',
        'https://bsc-dataseed1.defibit.io',
      ],
      explorer: 'https://bscscan.com',
      // Automatically injected at Vite build time when VITE_BSC_MAINNET_VAULT_ADDRESS is set
      defaultVault: '',
    },
  };

  // Standard OpenZeppelin Pausable selectors:
  // paused() -> 0x5c975abb
  // pause()  -> 0x8456cb59
  const SEL_PAUSED = '0x5c975abb';
  const SEL_PAUSE = '0x8456cb59';

  const networkSelect = document.getElementById('networkSelect');
  const vaultInput = document.getElementById('vaultInput');
  const walletLabel = document.getElementById('walletLabel');
  const vaultStatus = document.getElementById('vaultStatus');
  const connectBtn = document.getElementById('connectBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const refreshBtn = document.getElementById('refreshBtn');
  const logBox = document.getElementById('logBox');

  let connectedAccount = null;
  let statusReadSeq = 0;
  let pauseInFlight = false;
  const RPC_TIMEOUT_MS = 3500;
  const WALLET_READ_TIMEOUT_MS = 2500;
  const verifiedRpcChains = new Set();

  function log(msg) {
    logBox.textContent = msg;
  }

  function shortAddr(addr) {
    return addr ? addr.slice(0, 6) + '...' + addr.slice(-4) : '';
  }

  function isValidAddress(addr) {
    return /^0x[0-9a-fA-F]{40}$/.test(String(addr || '').trim());
  }

  function isValidBytes32(val) {
    return /^0x[0-9a-fA-F]{64}$/.test(String(val || '').trim());
  }

  function normalizeHexChainId(raw) {
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) {
      return '0x' + raw.toString(16);
    }
    const s = String(raw ?? '').trim().toLowerCase();
    if (!/^0x[0-9a-f]+$/.test(s)) return '';
    try {
      return '0x' + BigInt(s).toString(16);
    } catch (_) {
      return '';
    }
  }

  function getNet() {
    return NETWORKS[networkSelect.value] || NETWORKS['97'];
  }

  async function rpcPost(rpcUrl, method, params) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), RPC_TIMEOUT_MS) : null;
    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params,
        }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json.error) {
        throw new Error(json.error?.message || method + ' RPC error');
      }
      return json.result;
    } finally {
      if (timer && typeof clearTimeout === 'function') clearTimeout(timer);
    }
  }

  // rc-14 (Astra RC13-M-02): Verify eth_chainId per public RPC endpoint before accepting any paused() or receipt read!
  async function assertPublicRpcChain(rpcUrl, expectedChainIdHex) {
    const expectedNorm = normalizeHexChainId(expectedChainIdHex);
    if (!expectedNorm) throw new Error('Missing expected chainIdHex');
    const cacheKey = rpcUrl + '|' + expectedNorm;
    if (verifiedRpcChains.has(cacheKey)) return;
    const rawChain = await rpcPost(rpcUrl, 'eth_chainId', []);
    const gotNorm = normalizeHexChainId(rawChain);
    if (!gotNorm || gotNorm !== expectedNorm) {
      throw new Error('Public RPC wrong chain (' + (gotNorm || 'invalid') + ', expected ' + expectedNorm + ')');
    }
    verifiedRpcChains.add(cacheKey);
  }

  async function queryPausedViaRpc(rpcUrl, vault, expectedChainIdHex) {
    await assertPublicRpcChain(rpcUrl, expectedChainIdHex);
    const result = await rpcPost(rpcUrl, 'eth_call', [{ to: vault, data: SEL_PAUSED }, 'latest']);
    if (!result || result === '0x' || !/^0x[0-9a-fA-F]{1,64}$/.test(String(result).trim())) {
      throw new Error('Malformed or empty eth_call result');
    }
    return BigInt(result) === 1n;
  }

  // rc-14.1 (Astra RC14 guardian-hang): Bound all non-interactive wallet read RPCs
  // (eth_chainId, eth_call, eth_getTransactionReceipt, eth_accounts) so a hung mobile
  // wallet provider can NEVER block Promise.allSettled or freeze pauseBtn disabled.
  // Interactive approval prompts (eth_requestAccounts, wallet_switchEthereumChain,
  // wallet_addEthereumChain, eth_sendTransaction) are intentionally NOT timed out here.
  function walletRequestWithTimeout(req, timeoutMs = WALLET_READ_TIMEOUT_MS) {
    if (!window.ethereum || typeof window.ethereum.request !== 'function') {
      return Promise.reject(new Error('Wallet provider unavailable'));
    }
    let timer = null;
    return new Promise((resolve, reject) => {
      let settled = false;
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('Wallet RPC timed out (' + (req && req.method ? req.method : 'request') + ')'));
      }, timeoutMs);
      Promise.resolve()
        .then(() => window.ethereum.request(req))
        .then(
          (res) => {
            if (settled) return;
            settled = true;
            if (timer && typeof clearTimeout === 'function') clearTimeout(timer);
            resolve(res);
          },
          (err) => {
            if (settled) return;
            settled = true;
            if (timer && typeof clearTimeout === 'function') clearTimeout(timer);
            reject(err);
          }
        );
    });
  }

  async function queryPausedViaWallet(vault, expectedChainIdHex) {
    if (!window.ethereum || typeof window.ethereum.request !== 'function') {
      throw new Error('Wallet provider unavailable');
    }
    // Never treat a wrong-chain eth_call response as authoritative paused() state!
    const currentChain = await walletRequestWithTimeout({ method: 'eth_chainId' });
    const normCurrent = normalizeHexChainId(currentChain);
    const expectedNorm = normalizeHexChainId(expectedChainIdHex);
    if (expectedNorm && normCurrent !== expectedNorm) {
      throw new Error('Wallet is on wrong chain (' + (normCurrent || 'invalid') + ', expected ' + expectedNorm + ')');
    }
    const result = await walletRequestWithTimeout({
      method: 'eth_call',
      params: [{ to: vault, data: SEL_PAUSED }, 'latest'],
    });
    if (!result || result === '0x' || !/^0x[0-9a-fA-F]{1,64}$/.test(String(result).trim())) {
      throw new Error('Malformed or empty wallet eth_call result');
    }
    return BigInt(result) === 1n;
  }

  // rc-14 (Astra RC13-M-02): Strict canonical transaction receipt validation — ZERO truthiness guards!
  // Every mandatory identity field (transactionHash, to, blockHash, blockNumber > 0, status 0x1/0x0) MUST be present & valid.
  function validateCanonicalReceipt(rec, expectedTxHash, expectedVault) {
    if (!rec || typeof rec !== 'object') {
      return { ok: false, reason: 'missing_receipt' };
    }
    const recHash = String(rec.transactionHash ?? '').trim();
    if (!isValidBytes32(recHash)) {
      return { ok: false, reason: 'missing_or_malformed_hash' };
    }
    if (recHash.toLowerCase() !== String(expectedTxHash).trim().toLowerCase()) {
      return { ok: false, reason: 'hash_mismatch', detail: recHash };
    }
    const recTo = String(rec.to ?? '').trim();
    if (!isValidAddress(recTo)) {
      return { ok: false, reason: 'missing_or_malformed_to' };
    }
    if (recTo.toLowerCase() !== String(expectedVault).trim().toLowerCase()) {
      return { ok: false, reason: 'target_mismatch', detail: recTo };
    }
    const recBlockHash = String(rec.blockHash ?? '').trim();
    if (!isValidBytes32(recBlockHash) || /^0x0{64}$/.test(recBlockHash)) {
      return { ok: false, reason: 'missing_or_malformed_block_hash' };
    }
    const rawBlkNum =
      typeof rec.blockNumber === 'number' && Number.isInteger(rec.blockNumber) && rec.blockNumber > 0
        ? '0x' + rec.blockNumber.toString(16)
        : String(rec.blockNumber ?? '').trim();
    if (!/^0x[0-9a-fA-F]+$/.test(rawBlkNum)) {
      return { ok: false, reason: 'missing_or_malformed_block_number' };
    }
    let blockNumberBigInt;
    try {
      blockNumberBigInt = BigInt(rawBlkNum);
    } catch (_) {
      return { ok: false, reason: 'missing_or_malformed_block_number' };
    }
    if (blockNumberBigInt <= 0n) {
      return { ok: false, reason: 'non_positive_block_number' };
    }
    const rawStatus =
      typeof rec.status === 'number'
        ? '0x' + rec.status.toString(16)
        : String(rec.status ?? '').trim().toLowerCase();
    let outcome = '';
    if (rawStatus === '0x1' || rawStatus === '1') {
      outcome = 'success';
    } else if (rawStatus === '0x0' || rawStatus === '0') {
      outcome = 'reverted';
    } else {
      return { ok: false, reason: 'missing_or_malformed_status' };
    }
    return {
      ok: true,
      outcome,
      transactionHash: recHash.toLowerCase(),
      to: recTo.toLowerCase(),
      blockHash: recBlockHash.toLowerCase(),
      blockNumber: blockNumberBigInt.toString(),
      fingerprint: outcome + '|' + blockNumberBigInt.toString() + '|' + recBlockHash.toLowerCase(),
    };
  }

  async function queryTxReceiptViaRpc(rpcUrl, txHash, expectedChainIdHex) {
    await assertPublicRpcChain(rpcUrl, expectedChainIdHex);
    const result = await rpcPost(rpcUrl, 'eth_getTransactionReceipt', [txHash]);
    return result && typeof result === 'object' ? result : null;
  }

  // Query BOTH wallet provider (on verified chainIdHex) and all chain-verified public RPCs in parallel,
  // returning corroborated canonical receipt status (requires >= 2 independent agreeing sources to confirm!).
  async function queryCorroboratedReceipt(net, vault, txHash) {
    const tasks = [];
    if (window.ethereum && typeof window.ethereum.request === 'function') {
      tasks.push(
        (async () => {
          const currentChain = await walletRequestWithTimeout({ method: 'eth_chainId' });
          if (normalizeHexChainId(currentChain) !== normalizeHexChainId(net.chainIdHex)) {
            throw new Error('Wallet on wrong chain for receipt');
          }
          const rec = await walletRequestWithTimeout({
            method: 'eth_getTransactionReceipt',
            params: [txHash],
          });
          return { source: 'wallet', rec };
        })()
      );
    }
    for (const url of net.rpcUrls || []) {
      tasks.push(
        queryTxReceiptViaRpc(url, txHash, net.chainIdHex).then((rec) => ({ source: url, rec }))
      );
    }
    const settled = await Promise.allSettled(tasks);
    const byFingerprint = new Map();
    let targetMismatch = null;
    let validSingle = null;

    for (const item of settled) {
      if (item.status !== 'fulfilled' || !item.value || !item.value.rec) continue;
      const v = validateCanonicalReceipt(item.value.rec, txHash, vault);
      if (!v.ok) {
        if (v.reason === 'target_mismatch' && !targetMismatch) {
          targetMismatch = v;
        }
        continue;
      }
      if (!validSingle) validSingle = v;
      const count = (byFingerprint.get(v.fingerprint) || 0) + 1;
      byFingerprint.set(v.fingerprint, count);
      if (count >= 2) {
        return { status: 'corroborated', receipt: v, agreeingSources: count };
      }
    }
    if (targetMismatch) {
      return { status: 'target_mismatch', detail: targetMismatch.detail };
    }
    if (validSingle) {
      return { status: 'uncorroborated_single', receipt: validSingle, agreeingSources: 1 };
    }
    return { status: 'pending', receipt: null, agreeingSources: 0 };
  }

  async function readPausedStateFor(net, vault, { updateDom = true, seq = null } = {}) {
    const errors = [];
    const observations = [];
    const rpcUrls = net.rpcUrls || [];
    if (rpcUrls.length > 0) {
      const settled = await Promise.allSettled(
        rpcUrls.map((url) =>
          queryPausedViaRpc(url, vault, net.chainIdHex).catch((err) => {
            errors.push(url + ': ' + (err.message || err));
            throw err;
          })
        )
      );
      if (seq !== null && seq !== statusReadSeq) return null;
      for (const r of settled) {
        if (r.status === 'fulfilled') observations.push(r.value);
      }
    }

    const needsWalletCorroboration =
      observations.length === 0 || (observations.every((v) => v === true) && observations.length < 2);
    if (needsWalletCorroboration) {
      try {
        const walletPaused = await queryPausedViaWallet(vault, net.chainIdHex);
        if (seq !== null && seq !== statusReadSeq) return null;
        observations.push(walletPaused);
      } catch (err) {
        errors.push('wallet: ' + (err.message || err));
      }
    }

    if (seq !== null && seq !== statusReadSeq) return null;

    const sameUiNet =
      updateDom &&
      normalizeHexChainId(getNet().chainIdHex) === normalizeHexChainId(net.chainIdHex) &&
      String(getNet().defaultVault || '').toLowerCase() === String(vault || '').toLowerCase();
    const canPause = Boolean(connectedAccount) && isValidAddress(vault);

    if (observations.some((v) => v === false)) {
      if (sameUiNet) {
        vaultStatus.textContent = 'ACTIVE';
        vaultStatus.className = 'badge active';
        if (!pauseInFlight) pauseBtn.disabled = !canPause;
      }
      return false;
    }

    if (observations.length >= 2 && observations.every((v) => v === true)) {
      if (sameUiNet) {
        vaultStatus.textContent = 'PAUSED';
        vaultStatus.className = 'badge paused';
        if (!pauseInFlight) pauseBtn.disabled = !canPause;
      }
      return true;
    }

    if (observations.length === 1 && observations[0] === true) {
      if (sameUiNet) {
        vaultStatus.textContent = 'Status Unknown (Uncorroborated PAUSED — Fail-Open)';
        vaultStatus.className = 'badge warn';
        if (!pauseInFlight) pauseBtn.disabled = !canPause;
        log(
          '⚠️ WARNING: Only 1 RPC reported PAUSED while all other RPCs & wallet read failed.\n' +
            'Treating status as UNKNOWN (fail-open) — Pause button remains ENABLED for pinned Vault ' +
            vault +
            '.\n(' +
            errors.join(' | ') +
            ')'
        );
      }
      return null;
    }

    if (sameUiNet) {
      vaultStatus.textContent = 'Status Unknown (Fail-Open)';
      vaultStatus.className = 'badge warn';
      if (!pauseInFlight) pauseBtn.disabled = !canPause;
      log(
        '⚠️ WARNING: Could not read paused() from any chain-verified RPC or wallet provider.\n' +
          'Pause button is ENABLED (fail-open) for pinned official Vault ' +
          vault +
          ' so you can still freeze the bridge in an emergency.\n(' +
          errors.join(' | ') +
          ')'
      );
    }
    return null;
  }

  async function readPausedState() {
    const seq = ++statusReadSeq;
    const net = getNet();
    const vault = net.defaultVault;
    vaultInput.value = vault || '(Mainnet Vault not deployed yet)';
    const bscScanLink = document.getElementById('bscscanBackupLink');
    if (bscScanLink) {
      if (isValidAddress(vault)) {
        bscScanLink.href = net.explorer + '/address/' + vault + '#writeContract';
        bscScanLink.textContent = 'Direct BscScan WriteContract (Zero-Cloudflare Backup)';
      } else {
        bscScanLink.href = net.explorer;
        bscScanLink.textContent = 'BscScan Explorer (Mainnet Vault not deployed yet)';
      }
    }
    if (!isValidAddress(vault)) {
      vaultStatus.textContent = 'Not Configured';
      vaultStatus.className = 'badge unknown';
      pauseBtn.disabled = true;
      return null;
    }
    return await readPausedStateFor(net, vault, { updateDom: true, seq });
  }

  async function ensureChain(net) {
    const readChainHex = async () => {
      const raw = await walletRequestWithTimeout({ method: 'eth_chainId' });
      return typeof raw === 'number' ? '0x' + raw.toString(16) : String(raw || '').trim().toLowerCase();
    };
    const targetHex = net.chainIdHex.toLowerCase();
    if ((await readChainHex()) === targetHex) return;
    try {
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: net.chainIdHex }],
      });
    } catch (switchErr) {
      const code = Number(switchErr?.code ?? switchErr?.data?.originalError?.code);
      if (code === 4902 || code === -32603) {
        await window.ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: net.chainIdHex,
              chainName: net.name,
              nativeCurrency: net.nativeCurrency || { name: 'BNB', symbol: 'BNB', decimals: 18 },
              rpcUrls: net.rpcUrls,
              blockExplorerUrls: [net.explorer],
            },
          ],
        });
      } else {
        throw switchErr;
      }
    }
    const postHex = await readChainHex();
    if (postHex !== targetHex) {
      throw new Error('Wallet remained on chain ' + postHex + ' (expected ' + net.name + ' / ' + targetHex + ')');
    }
  }

  connectBtn.addEventListener('click', async () => {
    if (!window.ethereum) {
      log('No Web3 wallet detected.\nOpen this exact URL inside MetaMask Mobile -> Browser tab.');
      return;
    }
    try {
      const net = getNet();
      log('Requesting wallet connection...');
      const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
      if (!accounts || !accounts[0]) throw new Error('No account returned');
      connectedAccount = accounts[0];
      walletLabel.textContent = shortAddr(connectedAccount);
      walletLabel.className = 'badge active';

      await ensureChain(net);
      // Enable pauseBtn immediately (fail-open) once wallet + pinned vault are verified,
      // then disable ONLY if fast on-chain check confirms vault is already PAUSED!
      const hasPinnedVault = isValidAddress(net.defaultVault);
      if (!pauseInFlight) {
        pauseBtn.disabled = !hasPinnedVault;
      }
      const expectedSeq = statusReadSeq + 1;
      const isPaused = await readPausedState();
      if (getNet().chainIdHex !== net.chainIdHex || pauseInFlight || statusReadSeq !== expectedSeq) return;
      // rc-13 (Astra H-01): Keep pinned-vault emergency Pause button enabled even when reads report PAUSED
      // (a redundant pause() safely reverts on-chain, whereas disabling can lock out a real emergency!).
      pauseBtn.disabled = !hasPinnedVault;
      if (isPaused === true) {
        log(
          'Connected: ' +
            connectedAccount +
            ' on ' +
            net.name +
            '\nVault appears PAUSED (corroborated).\nPause button remains enabled if you need to retry (a redundant pause() safely reverts).'
        );
      } else if (isPaused === false) {
        log(
          'Connected: ' +
            connectedAccount +
            ' on ' +
            net.name +
            '\nVerified ACTIVE official Vault (' +
            net.defaultVault +
            ').\nReady. Tap "2. EMERGENCY PAUSE VAULT" to freeze.'
        );
      } else if (hasPinnedVault) {
        log(
          'Connected: ' +
            connectedAccount +
            ' on ' +
            net.name +
            '\n⚠️ WARNING: Could not corroborate paused() state (RPCs unreachable or uncorroborated singleton read).\n' +
            'Pause button is ENABLED (fail-open) for pinned official Vault ' +
            net.defaultVault +
            '.'
        );
      } else {
        log('Connected: ' + connectedAccount + ' on ' + net.name + '\nNo official Vault configured for this chain yet.');
      }
    } catch (err) {
      log('Connect error: ' + (err.message || err));
    }
  });

  pauseBtn.addEventListener('click', async () => {
    if (pauseInFlight) return;
    if (!window.ethereum || !connectedAccount) {
      log('Connect your Guardian wallet first.');
      return;
    }
    const currentNet = getNet();
    const capturedNet = {
      chainIdHex: currentNet.chainIdHex,
      name: currentNet.name,
      explorer: currentNet.explorer,
      rpcUrls: [...(currentNet.rpcUrls || [])],
      defaultVault: currentNet.defaultVault,
    };
    const capturedVault = capturedNet.defaultVault;
    if (!isValidAddress(capturedVault) || vaultInput.value.trim().toLowerCase() !== capturedVault.toLowerCase()) {
      log('Refused: Vault address is not a pinned official SiriusBridgeVault deployment.');
      return;
    }
    try {
      pauseInFlight = true;
      pauseBtn.disabled = true;
      await ensureChain(capturedNet);
      // Refresh active account right before sending so switching accounts inside MetaMask never sends stale `from`
      const liveAccounts = await walletRequestWithTimeout({ method: 'eth_accounts' }).catch(() => null);
      if (Array.isArray(liveAccounts) && liveAccounts[0]) {
        connectedAccount = liveAccounts[0];
        walletLabel.textContent = shortAddr(connectedAccount);
      }
      log('Confirm pause() in MetaMask...');
      const rawTxHash = await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: connectedAccount,
            to: capturedVault,
            value: '0x0',
            data: SEL_PAUSE,
          },
        ],
      });
      const capturedTxHash = String(rawTxHash ?? '').trim();
      if (!isValidBytes32(capturedTxHash)) {
        throw new Error('Wallet returned malformed transaction hash: ' + (capturedTxHash || 'empty'));
      }
      log('Pause tx broadcast!\n' + capturedTxHash + '\nWaiting for corroborated receipt & paused() state on ' + capturedNet.name + '...');

      // rc-14 (Astra RC13-M-02): Keep captured (network, vault, txHash) fixed across the entire async confirmation loop!
      // NEVER accept a receipt with missing/mismatched transactionHash, to, blockHash, blockNumber, or status,
      // and NEVER declare CONFIRMED unless BOTH canonical receipt AND paused() state are corroborated across independent sources!
      let verifiedReceipt = null;
      let sawSingleReceipt = false;
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const uiSwitched =
          normalizeHexChainId(getNet().chainIdHex) !== normalizeHexChainId(capturedNet.chainIdHex) ||
          String(getNet().defaultVault || '').toLowerCase() !== capturedVault.toLowerCase();
        if (!verifiedReceipt) {
          const recCheck = await queryCorroboratedReceipt(capturedNet, capturedVault, capturedTxHash);
          if (recCheck.status === 'target_mismatch') {
            pauseInFlight = false;
            pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
            log(
              '⚠️ WARNING: Transaction receipt target (' +
                recCheck.detail +
                ') does NOT match pinned Vault (' +
                capturedVault +
                ') on ' +
                capturedNet.name +
                '!\nCheck BscScan: ' +
                capturedNet.explorer +
                '/tx/' +
                capturedTxHash
            );
            return;
          }
          if (recCheck.status === 'corroborated') {
            if (recCheck.receipt.outcome === 'reverted') {
              pauseInFlight = false;
              pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
              const postPaused = await readPausedStateFor(capturedNet, capturedVault, { updateDom: !uiSwitched });
              const stateNote =
                postPaused === true
                  ? 'Separate state check on ' + capturedNet.name + ': Vault is ALREADY PAUSED.'
                  : postPaused === false
                    ? 'Separate state check on ' + capturedNet.name + ': Vault is STILL ACTIVE (check Guardian role/gas).'
                    : 'Separate state check on ' + capturedNet.name + ': Vault state UNKNOWN.';
              log(
                'Transaction REVERTED on-chain (status=0x0, block ' +
                  recCheck.receipt.blockNumber +
                  ', tx ' +
                  capturedTxHash +
                  ').\n' +
                  stateNote +
                  '\nPause button remains ENABLED.\nCheck BscScan: ' +
                  capturedNet.explorer +
                  '/tx/' +
                  capturedTxHash
              );
              return;
            }
            verifiedReceipt = recCheck.receipt;
          } else if (recCheck.status === 'uncorroborated_single') {
            sawSingleReceipt = true;
            if (recCheck.receipt.outcome === 'reverted') {
              // Surface reverted receipt clearly once seen; keep checking on further loops or exit cleanly if confirmed
              // (Wait for corroboration before finalizing, or report clearly on timeout)
            }
          }
        }
        if (verifiedReceipt) {
          const isPaused = await readPausedStateFor(capturedNet, capturedVault, { updateDom: !uiSwitched });
          if (isPaused === true) {
            pauseInFlight = false;
            pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
            const switchNotice = uiSwitched
              ? '\n(Note: UI network selector changed mid-confirmation; confirmation strictly verified ' +
                capturedNet.name +
                ' Vault ' +
                capturedVault +
                '.)'
              : '';
            log(
              'CONFIRMED — VAULT IS PAUSED!\n' +
                'Corroborated receipt (status=0x1, block=' +
                verifiedReceipt.blockNumber +
                ', target=' +
                capturedVault +
                ', network=' +
                capturedNet.name +
                ')' +
                switchNotice +
                '\nTx: ' +
                capturedNet.explorer +
                '/tx/' +
                capturedTxHash
            );
            return;
          }
        }
      }
      // Keep Pause button enabled (fail-open) after timeout so the Guardian is never locked out!
      pauseInFlight = false;
      pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
      log(
        (verifiedReceipt
          ? 'Corroborated receipt status=0x1 confirmed (' +
            capturedTxHash +
            '), but corroborated paused() read on ' +
            capturedNet.name +
            ' timed out.\n'
          : sawSingleReceipt
            ? 'Receipt observed on only 1 source (uncorroborated) for ' +
              capturedTxHash +
              ' on ' +
              capturedNet.name +
              ' — status UNVERIFIED.\n'
            : 'Tx broadcast (' +
              capturedTxHash +
              ') on ' +
              capturedNet.name +
              ' — corroborated receipt still pending or RPCs unreadable.\n') +
          'Check BscScan: ' +
          capturedNet.explorer +
          '/tx/' +
          capturedTxHash +
          '\nPause button remains ENABLED if you need to retry.'
      );
      return;
    } catch (err) {
      pauseInFlight = false;
      pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
      log('Pause failed/rejected: ' + (err.message || err));
      return;
    }
  });

  if (window.ethereum && typeof window.ethereum.on === 'function') {
    window.ethereum.on('accountsChanged', (accounts) => {
      if (Array.isArray(accounts) && accounts[0]) {
        connectedAccount = accounts[0];
        walletLabel.textContent = shortAddr(connectedAccount);
        walletLabel.className = 'badge active';
        // Hunt #19 I-1: Re-check live Vault state on reconnect so pauseBtn cleanly re-enables if ACTIVE
        readPausedState();
      } else {
        connectedAccount = null;
        walletLabel.textContent = 'Not connected';
        walletLabel.className = 'badge unknown';
        pauseBtn.disabled = true;
      }
    });
    window.ethereum.on('chainChanged', () => {
      readPausedState();
    });
  }

  refreshBtn.addEventListener('click', async () => {
    log('Checking live on-chain paused()...');
    const isPaused = await readPausedState();
    if (isPaused !== null) {
      log('Vault is currently: ' + (isPaused ? 'PAUSED' : 'ACTIVE'));
    }
  });

  networkSelect.addEventListener('change', () => {
    const net = getNet();
    if (net.defaultVault) vaultInput.value = net.defaultVault;
    readPausedState();
  });

  readPausedState();
})();
