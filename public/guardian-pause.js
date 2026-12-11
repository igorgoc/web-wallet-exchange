(function () {
  'use strict';

  const NETWORKS = {
    '97': {
      chainIdHex: '0x61',
      name: 'BSC Testnet',
      rpcUrl: 'https://bsc-testnet-rpc.publicnode.com',
      explorer: 'https://testnet.bscscan.com',
      defaultVault: '0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3',
    },
    '56': {
      chainIdHex: '0x38',
      name: 'BSC Mainnet',
      rpcUrl: 'https://bsc-dataseed.binance.org',
      explorer: 'https://bscscan.com',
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

  async function readPausedState() {
    const net = getNet();
    const vault = net.defaultVault;
    vaultInput.value = vault || '(Mainnet Vault not deployed yet)';
    if (!isValidAddress(vault)) {
      vaultStatus.textContent = 'Not Configured';
      vaultStatus.className = 'badge unknown';
      pauseBtn.disabled = true;
      return null;
    }
    try {
      const res = await fetch(net.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_call',
          params: [{ to: vault, data: SEL_PAUSED }, 'latest'],
        }),
      });
      const json = await res.json();
      if (json.error || !json.result) {
        throw new Error(json.error?.message || 'Empty eth_call result');
      }
      const isPaused = BigInt(json.result) === 1n;
      vaultStatus.textContent = isPaused ? 'PAUSED' : 'ACTIVE';
      vaultStatus.className = 'badge ' + (isPaused ? 'paused' : 'active');
      if (connectedAccount) {
        pauseBtn.disabled = isPaused;
      }
      return isPaused;
    } catch (err) {
      vaultStatus.textContent = 'RPC Error';
      vaultStatus.className = 'badge unknown';
      log('Failed to read paused(): ' + (err.message || err));
      return null;
    }
  }

  async function ensureChain(net) {
    const current = await window.ethereum.request({ method: 'eth_chainId' });
    if (String(current).toLowerCase() === net.chainIdHex.toLowerCase()) return;
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: net.chainIdHex }],
    });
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
      const isPaused = await readPausedState();
      // Only enable Pause after live paused() confirmed ACTIVE (false) on the pinned official vault
      pauseBtn.disabled = isPaused !== false;
      log(
        'Connected: ' +
          connectedAccount +
          ' on ' +
          net.name +
          (isPaused === true
            ? '\nVault is ALREADY PAUSED.'
            : isPaused === false
              ? '\nVerified ACTIVE official Vault (' + net.defaultVault + ').\nReady. Tap "2. EMERGENCY PAUSE VAULT" to freeze.'
              : '\nCould not verify Vault paused() state — button remains disabled.')
      );
    } catch (err) {
      log('Connect error: ' + (err.message || err));
    }
  });

  pauseBtn.addEventListener('click', async () => {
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
      pauseBtn.disabled = true;
      await ensureChain(net);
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
      log('Pause tx broadcast!\n' + txHash + '\nWaiting for confirmation...');

      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const isPaused = await readPausedState();
        if (isPaused === true) {
          log('CONFIRMED — VAULT IS PAUSED!\nTx: ' + net.explorer + '/tx/' + txHash);
          return;
        }
      }
      log('Tx sent (' + txHash + '). Tap "Refresh Live Vault Status" in a moment.');
    } catch (err) {
      pauseBtn.disabled = false;
      log('Pause failed/rejected: ' + (err.message || err));
    }
  });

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
