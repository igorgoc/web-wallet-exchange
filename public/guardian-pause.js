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

  function log(msg) {
    logBox.textContent = msg;
  }

  function shortAddr(addr) {
    return addr ? addr.slice(0, 6) + '...' + addr.slice(-4) : '';
  }

  function isValidAddress(addr) {
    return /^0x[0-9a-fA-F]{40}$/.test(String(addr || '').trim());
  }

  function getNet() {
    return NETWORKS[networkSelect.value] || NETWORKS['97'];
  }

  async function queryPausedViaRpc(rpcUrl, vault) {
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
          method: 'eth_call',
          params: [{ to: vault, data: SEL_PAUSED }, 'latest'],
        }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json.error || !json.result || json.result === '0x') {
        throw new Error(json.error?.message || 'Empty eth_call result');
      }
      return BigInt(json.result) === 1n;
    } finally {
      if (timer && typeof clearTimeout === 'function') clearTimeout(timer);
    }
  }

  async function queryPausedViaWallet(vault, expectedChainIdHex) {
    if (!window.ethereum || typeof window.ethereum.request !== 'function') {
      throw new Error('Wallet provider unavailable');
    }
    // Never treat a wrong-chain eth_call response as authoritative paused() state!
    const currentChain = await window.ethereum.request({ method: 'eth_chainId' });
    const normCurrent =
      typeof currentChain === 'number'
        ? '0x' + currentChain.toString(16)
        : String(currentChain || '').trim().toLowerCase();
    if (expectedChainIdHex && normCurrent !== String(expectedChainIdHex).toLowerCase()) {
      throw new Error('Wallet is on wrong chain (' + normCurrent + ', expected ' + expectedChainIdHex + ')');
    }
    const result = await window.ethereum.request({
      method: 'eth_call',
      params: [{ to: vault, data: SEL_PAUSED }, 'latest'],
    });
    if (!result || result === '0x') throw new Error('Empty wallet eth_call result');
    return BigInt(result) === 1n;
  }

  async function queryTxReceiptViaRpc(rpcUrl, txHash) {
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
          method: 'eth_getTransactionReceipt',
          params: [txHash],
        }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json.error) throw new Error(json.error?.message || 'Receipt RPC error');
      return json.result || null;
    } finally {
      if (timer && typeof clearTimeout === 'function') clearTimeout(timer);
    }
  }

  async function queryTxReceipt(net, txHash) {
    // 1. Check wallet provider first (strictly verifying expected chainIdHex!)
    if (window.ethereum && typeof window.ethereum.request === 'function') {
      try {
        const currentChain = await window.ethereum.request({ method: 'eth_chainId' });
        const normCurrent =
          typeof currentChain === 'number'
            ? '0x' + currentChain.toString(16)
            : String(currentChain || '').trim().toLowerCase();
        if (normCurrent === String(net.chainIdHex).toLowerCase()) {
          const rec = await window.ethereum.request({
            method: 'eth_getTransactionReceipt',
            params: [txHash],
          });
          if (rec && typeof rec === 'object') return rec;
        }
      } catch (_) {}
    }
    // 2. Fallback across configured public RPCs in parallel
    const rpcUrls = net.rpcUrls || [];
    if (rpcUrls.length > 0) {
      const settled = await Promise.allSettled(rpcUrls.map((url) => queryTxReceiptViaRpc(url, txHash)));
      for (const r of settled) {
        if (r.status === 'fulfilled' && r.value && typeof r.value === 'object') {
          return r.value;
        }
      }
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

    const errors = [];
    const observations = [];
    // 1. Query all configured public RPC endpoints IN PARALLEL (with 3.5s per-RPC timeout).
    const rpcUrls = net.rpcUrls || [];
    if (rpcUrls.length > 0) {
      const settled = await Promise.allSettled(
        rpcUrls.map((url) =>
          queryPausedViaRpc(url, vault).catch((err) => {
            errors.push(url + ': ' + (err.message || err));
            throw err;
          })
        )
      );
      if (seq !== statusReadSeq) return null;
      for (const r of settled) {
        if (r.status === 'fulfilled') observations.push(r.value);
      }
    }

    // 2. If fewer than 2 public RPCs agreed (e.g. 0 responded or only a single uncorroborated PAUSED),
    //    also query the connected wallet's own RPC provider (strictly on the expected chain!).
    const needsWalletCorroboration =
      observations.length === 0 || (observations.every((v) => v === true) && observations.length < 2);
    if (needsWalletCorroboration) {
      try {
        const walletPaused = await queryPausedViaWallet(vault, net.chainIdHex);
        if (seq !== statusReadSeq) return null;
        observations.push(walletPaused);
      } catch (err) {
        errors.push('wallet: ' + (err.message || err));
      }
    }

    if (seq !== statusReadSeq) return null;

    // rc-13 (Astra H-01):
    // - If ANY responding source reports ACTIVE (false) -> ACTIVE.
    // - Require >= 2 corroborating independent sources to label PAUSED (never trust a single stale/censoring RPC!).
    // - ALWAYS keep pauseBtn ENABLED for a connected Guardian + pinned official Vault (a redundant on-chain
    //   pause() safely reverts with EnforcedPause, whereas disabling the button can lock out an emergency!).
    const canPause = Boolean(connectedAccount) && isValidAddress(vault);
    if (observations.some((v) => v === false)) {
      vaultStatus.textContent = 'ACTIVE';
      vaultStatus.className = 'badge active';
      if (!pauseInFlight) pauseBtn.disabled = !canPause;
      return false;
    }

    if (observations.length >= 2 && observations.every((v) => v === true)) {
      vaultStatus.textContent = 'PAUSED';
      vaultStatus.className = 'badge paused';
      if (!pauseInFlight) pauseBtn.disabled = !canPause;
      return true;
    }

    if (observations.length === 1 && observations[0] === true) {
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
      return null;
    }

    // 3. FAIL-OPEN: Never lock the guardian out of pausing during an RPC outage!
    vaultStatus.textContent = 'Status Unknown (Fail-Open)';
    vaultStatus.className = 'badge warn';
    if (!pauseInFlight) pauseBtn.disabled = !canPause;
    log(
      '⚠️ WARNING: Could not read paused() from any RPC or wallet provider.\n' +
        'Pause button is ENABLED (fail-open) for pinned official Vault ' +
        vault +
        ' so you can still freeze the bridge in an emergency.\n(' +
        errors.join(' | ') +
        ')'
    );
    return null;
  }

  async function ensureChain(net) {
    const readChainHex = async () => {
      const raw = await window.ethereum.request({ method: 'eth_chainId' });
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
    const net = getNet();
    const vault = net.defaultVault;
    if (!isValidAddress(vault) || vaultInput.value.trim().toLowerCase() !== vault.toLowerCase()) {
      log('Refused: Vault address is not a pinned official SiriusBridgeVault deployment.');
      return;
    }
    try {
      pauseInFlight = true;
      pauseBtn.disabled = true;
      await ensureChain(net);
      // Refresh active account right before sending so switching accounts inside MetaMask never sends stale `from`
      const liveAccounts = await window.ethereum.request({ method: 'eth_accounts' }).catch(() => null);
      if (Array.isArray(liveAccounts) && liveAccounts[0]) {
        connectedAccount = liveAccounts[0];
        walletLabel.textContent = shortAddr(connectedAccount);
      }
      log('Confirm pause() in MetaMask...');
      const txHash = await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: connectedAccount,
            to: vault,
            value: '0x0',
            data: SEL_PAUSE,
          },
        ],
      });
      log('Pause tx broadcast!\n' + txHash + '\nWaiting for exact receipt & corroborated paused() state...');

      // rc-13 (Astra H-01): NEVER declare CONFIRMED from an unrelated paused() read alone!
      // Verify the exact transaction receipt (txHash, target vault, status === 0x1) AND independently corroborate paused() === true.
      let verifiedReceipt = null;
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        if (!verifiedReceipt) {
          const rec = await queryTxReceipt(net, txHash);
          if (rec) {
            const recHash = String(rec.transactionHash || '').toLowerCase();
            const recTo = String(rec.to || '').toLowerCase();
            const recStatus =
              typeof rec.status === 'number'
                ? '0x' + rec.status.toString(16)
                : String(rec.status || '').trim().toLowerCase();
            if (recHash && recHash !== String(txHash).toLowerCase()) {
              continue;
            }
            if (recTo && recTo !== vault.toLowerCase()) {
              pauseInFlight = false;
              pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
              log(
                '⚠️ WARNING: Transaction receipt target (' +
                  rec.to +
                  ') does NOT match pinned Vault (' +
                  vault +
                  ')!\nCheck BscScan: ' +
                  net.explorer +
                  '/tx/' +
                  txHash
              );
              return;
            }
            if (recStatus === '0x0' || recStatus === '0') {
              pauseInFlight = false;
              pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
              const postPaused = await readPausedState();
              log(
                'Transaction REVERTED on-chain (' +
                  txHash +
                  ').\n' +
                  (postPaused === true
                    ? 'Vault is ALREADY PAUSED (redundant pause reverted safely).'
                    : 'Vault may still be ACTIVE (check Guardian role/gas) — Pause button remains ENABLED.') +
                  '\nCheck BscScan: ' +
                  net.explorer +
                  '/tx/' +
                  txHash
              );
              return;
            }
            if (recStatus === '0x1' || recStatus === '1') {
              verifiedReceipt = rec;
            }
          }
        }
        if (verifiedReceipt) {
          const isPaused = await readPausedState();
          if (isPaused === true) {
            pauseInFlight = false;
            pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
            log('CONFIRMED — VAULT IS PAUSED!\nReceipt verified (status=1, target=' + vault + ')\nTx: ' + net.explorer + '/tx/' + txHash);
            return;
          }
        }
      }
      // Keep Pause button enabled (fail-open) after timeout so the Guardian is never locked out during RPC outages!
      pauseInFlight = false;
      pauseBtn.disabled = !connectedAccount || !isValidAddress(getNet().defaultVault);
      log(
        (verifiedReceipt
          ? 'Receipt status=1 confirmed (' + txHash + '), but paused() corroboration timed out across RPCs.\n'
          : 'Tx broadcast (' + txHash + ') — receipt still pending or RPCs unreadable.\n') +
          'Check BscScan: ' +
          net.explorer +
          '/tx/' +
          txHash +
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
