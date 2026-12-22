/**
 * Client-Pinned Canonical BSC <-> Sirius Bridge Trust Anchors (Hunt #11 C-1)
 *
 * Zero-trust frontend invariant:
 * - Even if clob-api (/api/bridge/info, /api/bridge/withdraw/quote, /api/bridge/deposit-address)
 *   is 100% compromised, the wallet NEVER sends Sirius burn withdrawals to an unpinned Sirius address,
 *   NEVER swaps token mosaic IDs, NEVER calls MetaMask deposit/approve on an unpinned BSC Vault/USDT
 *   contract, and NEVER displays a personal BSC deposit address unless it matches local CREATE2 derivation
 *   against the pinned factory, vault, and compiled SiriusDepositForwarder creation bytecode.
 */

import { ethers } from 'ethers';
import { RawAddress } from 'tsjs-xpx-chain-sdk';

const ALLOWED_BSC_EXPLORER_HOSTS = new Set(['bscscan.com', 'www.bscscan.com', 'testnet.bscscan.com']);
const ALLOWED_SIRIUS_EXPLORER_HOSTS = new Set([
  'explorer.xpxsirius.io',
  'bctestnetexplorer.xpxsirius.io',
  'bctestnet2explorer.xpxsirius.io',
  'proximax-foundry.github.io',
]);

export function sanitizeExplorerUrl(rawUrl: unknown, kind: 'bsc' | 'sirius'): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return '';
    const host = parsed.hostname.toLowerCase();
    const allow = kind === 'bsc' ? ALLOWED_BSC_EXPLORER_HOSTS : ALLOWED_SIRIUS_EXPLORER_HOSTS;
    if (!allow.has(host)) return '';
    return parsed.toString();
  } catch (_) {
    return '';
  }
}

export function isValidSiriusChecksumAddress(rawAddr: string, expectedPrefix: 'V' | 'X'): boolean {
  const clean = String(rawAddr || '').replace(/[- ]/g, '').trim().toUpperCase();
  const re = expectedPrefix === 'X' ? /^X[A-Z2-7]{39}$/ : /^V[A-Z2-7]{39}$/;
  if (!re.test(clean)) return false;
  try {
    const decoded = RawAddress.stringToAddress(clean);
    const expectedNetByte = expectedPrefix === 'X' ? 184 : 168;
    return decoded[0] === expectedNetByte && RawAddress.isValidAddress(decoded);
  } catch (_) {
    return false;
  }
}

export interface CanonicalBridgeNetworkPins {
  siriusNetworkType: 168 | 184;
  siriusPrefix: 'V' | 'X';
  siriusBridgeAddress: string;
  usdtMosaicId: string;
  bnbMosaicId: string;
  bscChainId: 97 | 56;
  bscVaultAddress: string;
  bscFactoryAddress: string;
  bscUsdtAddress: string;
  minQuorumThreshold: number;
}

const FORBIDDEN_MAINNET_MOSAICS = new Set([
  '7525381A171D1E44',
  '1E5C5FADEC7B34DD',
  '4430AEFEF7E15D0C',
  '3CC1D3CE7447B6F9',
  '13BFC518E40549D7',
  '402B2F579FAEBC59',
]);

export const PINNED_VAULT_ABI = [
  'function depositBNB(string siriusRecipient) external payable returns (uint256)',
  'function depositToken(address token, uint256 amount, string siriusRecipient) external returns (uint256)',
  'function withdraw(bytes32 siriusTxHash, address token, address recipient, uint256 amountWei, uint256 feeWei, uint256 deadline, bytes[] signatures) external',
];

export const FORWARDER_CREATION_BYTECODE = '0x60a060405234801562000010575f80fd5b5060405162000c6a38038062000c6a83398101604081905262000033916200006a565b6001600160a01b0382166080525f6200004d8282620001e2565b505050620002ae565b634e487b7160e01b5f52604160045260245ffd5b5f80604083850312156200007c575f80fd5b82516001600160a01b038116811462000093575f80fd5b602084810151919350906001600160401b0380821115620000b2575f80fd5b818601915086601f830112620000c6575f80fd5b815181811115620000db57620000db62000056565b604051601f8201601f19908116603f0116810190838211818310171562000106576200010662000056565b8160405282815289868487010111156200011e575f80fd5b5f93505b8284101562000141578484018601518185018701529285019262000122565b5f8684830101528096505050505050509250929050565b600181811c908216806200016d57607f821691505b6020821081036200018c57634e487b7160e01b5f52602260045260245ffd5b50919050565b601f821115620001dd57805f5260205f20601f840160051c81016020851015620001b95750805b601f840160051c820191505b81811015620001da575f8155600101620001c5565b50505b505050565b81516001600160401b03811115620001fe57620001fe62000056565b62000216816200020f845462000158565b8462000192565b602080601f8311600181146200024c575f8415620002345750858301515b5f19600386901b1c1916600185901b178555620002a6565b5f85815260208120601f198616915b828110156200027c578886015182559484019460019091019084016200025b565b50858210156200029a57878501515f19600388901b60f8161c191681555b505060018460011b0185555b505050505050565b608051610979620002f15f395f8181610118015281816102130152818161024f01528181610308015281816103cb0152818161059b01526105d701526109795ff3fe608060405260043610610057575f3560e01c80631be19560146100625780632f4b98cc1461009457806353518796146100a8578063dd6a8c4a146100c7578063e28deda5146100e8578063fbfa77cf14610107575f80fd5b3661005e57005b5f80fd5b34801561006d575f80fd5b5061008161007c366004610759565b610152565b6040519081526020015b60405180910390f35b34801561009f575f80fd5b506100816102cf565b3480156100b3575f80fd5b506100816100c2366004610772565b610388565b3480156100d2575f80fd5b506100db610445565b60405161008b9190610789565b3480156100f3575f80fd5b506100816101023660046107d5565b6104d0565b348015610112575f80fd5b5061013a7f000000000000000000000000000000000000000000000000000000000000000081565b6040516001600160a01b03909116815260200161008b565b5f6001600160a01b03821661017a5760405163c1ab6dc160e01b815260040160405180910390fd5b6040516370a0823160e01b81523060048201525f906001600160a01b038416906370a0823190602401602060405180830381865afa1580156101be573d5f803e3d5ffd5b505050506040513d601f19601f820116820180604052508101906101e291906107fd565b9050805f0361020457604051630d44987f60e21b815260040160405180910390fd5b6102386001600160a01b0384167f000000000000000000000000000000000000000000000000000000000000000083610658565b604051630508684b60e51b81526001600160a01b037f0000000000000000000000000000000000000000000000000000000000000000169063a10d09609061028890869085905f906004016108eb565b6020604051808303815f875af11580156102a4573d5f803e3d5ffd5b505050506040513d601f19601f820116820180604052508101906102c891906107fd565b9392505050565b5f478082036102f157604051630d44987f60e21b815260040160405180910390fd5b6040516338cf15ef60e11b81526001600160a01b037f0000000000000000000000000000000000000000000000000000000000000000169063719e2bde908390610341905f90819060040161091a565b60206040518083038185885af115801561035d573d5f803e3d5ffd5b50505050506040513d601f19601f8201168201806040525081019061038291906107fd565b91505090565b5f4782158061039657508083115b156103b457604051630d44987f60e21b815260040160405180910390fd5b6040516338cf15ef60e11b81526001600160a01b037f0000000000000000000000000000000000000000000000000000000000000000169063719e2bde908590610404905f90819060040161091a565b60206040518083038185885af1158015610420573d5f803e3d5ffd5b50505050506040513d601f19601f820116820180604052508101906102c891906107fd565b5f805461045190610814565b80601f016020809104026020016040519081016040528092919081815260200182805461047d90610814565b80156104c85780601f1061049f576101008083540402835291602001916104c8565b820191905f5260205f20905b8154815290600101906020018083116104ab57829003601f168201915b505050505081565b5f6001600160a01b0383166104f85760405163c1ab6dc160e01b815260040160405180910390fd5b6040516370a0823160e01b81523060048201525f906001600160a01b038516906370a0823190602401602060405180830381865afa15801561053c573d5f803e3d5ffd5b505050506040513d601f19601f8201168201806040525081019061056091906107fd565b905082158061056e57508083115b1561058c57604051630d44987f60e21b815260040160405180910390fd5b6105c06001600160a01b0385167f000000000000000000000000000000000000000000000000000000000000000085610658565b604051630508684b60e51b81526001600160a01b037f0000000000000000000000000000000000000000000000000000000000000000169063a10d09609061061090879087905f906004016108eb565b6020604051808303815f875af115801561062c573d5f803e3d5ffd5b505050506040513d601f19601f8201168201806040525081019061065091906107fd565b949350505050565b6106648383835f6106dc565b6106d75761067583835f60016106dc565b6106a257604051635274afe760e01b81526001600160a01b03841660048201526024015b60405180910390fd5b6106af83838360016106dc565b6106d757604051635274afe760e01b81526001600160a01b0384166004820152602401610699565b505050565b60405163095ea7b360e01b5f8181526001600160a01b038616600452602485905291602083604481808b5af1925060015f51148316610732578383151615610726573d5f823e3d81fd5b5f873b113d1516831692505b60405250949350505050565b80356001600160a01b0381168114610754575f80fd5b919050565b5f60208284031215610769575f80fd5b6102c88261073e565b5f60208284031215610782575f80fd5b5035919050565b5f602080835283518060208501525f5b818110156107b557858101830151858201604001528201610799565b505f604082860101526040601f19601f8301168501019250505092915050565b5f80604083850312156107e6575f80fd5b6107ef8361073e565b946020939093013593505050565b5f6020828403121561080d575f80fd5b5051919050565b600181811c9082168061082857607f821691505b60208210810361084657634e487b7160e01b5f52602260045260245ffd5b50919050565b80545f90600181811c908083168061086557607f831692505b6020808410820361088457634e487b7160e01b5f52602260045260245ffd5b8388526020880182801561089f57600181146108b5576108de565b60ff198716825285151560051b820197506108de565b5f898152602090205f5b878110156108d8578154848201529086019084016108bf565b83019850505b5050505050505092915050565b60018060a01b0384168152826020820152606060408201525f610911606083018461084c565b95945050505050565b604081525f61092c604083018561084c565b905060018060a01b0383166020830152939250505056fea2646970667358221220cc615f1f1a7593db811d9f35c758428067602b5741e0273ec2638695076802b364736f6c63430008180033';

function getMetaEnv(): Record<string, any> {
  return ((import.meta as any) && (import.meta as any).env) || {};
}

export function inferSiriusNetTypeFromAddress(siriusAddress?: string | null): 168 | 184 {
  const clean = String(siriusAddress || '').replace(/[- ]/g, '').trim().toUpperCase();
  if (clean.startsWith('X')) return 184;
  if (clean.startsWith('V')) return 168;
  throw new Error('Security refusal: unable to infer Sirius networkType from address');
}

export function getRawCanonicalBridgePins(netType: number): CanonicalBridgeNetworkPins {
  if (netType === 168) {
    return {
      siriusNetworkType: 168,
      siriusPrefix: 'V',
      siriusBridgeAddress: 'VC46DFR25R5EWJWR32E4TFOYC57VXFNPKAASJTLV',
      usdtMosaicId: '4430AEFEF7E15D0C',
      bnbMosaicId: '3CC1D3CE7447B6F9',
      bscChainId: 97,
      bscVaultAddress: '0x1602f94cB0e3A989F2C6e3bAd99c2C85b21860f3',
      bscFactoryAddress: '0xE71D982122d597842aA8Bee924de26250DbA8132',
      bscUsdtAddress: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd',
      minQuorumThreshold: 1,
    };
  }
  if (netType === 184) {
    const env = getMetaEnv();
    return {
      siriusNetworkType: 184,
      siriusPrefix: 'X',
      siriusBridgeAddress: String(env.VITE_SIRIUS_MAINNET_BRIDGE_ADDRESS || '')
        .replace(/[- ]/g, '')
        .trim()
        .toUpperCase(),
      usdtMosaicId: String(env.VITE_SIRIUS_MAINNET_USDT_MOSAIC_ID || '')
        .replace(/^0x/i, '')
        .trim()
        .toUpperCase(),
      bnbMosaicId: String(env.VITE_SIRIUS_MAINNET_BNB_MOSAIC_ID || '')
        .replace(/^0x/i, '')
        .trim()
        .toUpperCase(),
      bscChainId: 56,
      bscVaultAddress: String(env.VITE_BSC_MAINNET_VAULT_ADDRESS || '').trim(),
      bscFactoryAddress: String(env.VITE_BSC_MAINNET_FACTORY_ADDRESS || '').trim(),
      bscUsdtAddress: String(
        env.VITE_BSC_MAINNET_USDT_ADDRESS || '0x55d398326f99059fF775485246999027B3197955'
      ).trim(),
      minQuorumThreshold: 2,
    };
  }
  throw new Error(`Security refusal: unsupported Sirius networkType (${netType}) for bridge pins`);
}

export function resolveCanonicalBridgePins(netType: number): CanonicalBridgeNetworkPins {
  const pins = getRawCanonicalBridgePins(netType);
  if (!isValidSiriusChecksumAddress(pins.siriusBridgeAddress, pins.siriusPrefix)) {
    throw new Error(`Security refusal: canonical Sirius bridge address is not pinned or failed checksum for networkType ${netType}`);
  }
  if (!/^[0-9A-F]{16}$/.test(pins.usdtMosaicId) || !/^[0-9A-F]{16}$/.test(pins.bnbMosaicId) || pins.usdtMosaicId === pins.bnbMosaicId) {
    throw new Error(`Security refusal: canonical bridge mosaic IDs are not pinned for networkType ${netType}`);
  }
  if (netType === 184 && (FORBIDDEN_MAINNET_MOSAICS.has(pins.usdtMosaicId) || FORBIDDEN_MAINNET_MOSAICS.has(pins.bnbMosaicId))) {
    throw new Error('Security refusal: Mainnet bridge pins contain forbidden placeholder/Testnet mosaic ID');
  }
  if (!ethers.isAddress(pins.bscVaultAddress) || /^0x0{40}$/i.test(pins.bscVaultAddress)) {
    throw new Error(`Security refusal: canonical BSC Vault address is not pinned for networkType ${netType}`);
  }
  if (!ethers.isAddress(pins.bscFactoryAddress) || /^0x0{40}$/i.test(pins.bscFactoryAddress)) {
    throw new Error(`Security refusal: canonical BSC Forwarder Factory address is not pinned for networkType ${netType}`);
  }
  if (!ethers.isAddress(pins.bscUsdtAddress) || /^0x0{40}$/i.test(pins.bscUsdtAddress)) {
    throw new Error(`Security refusal: canonical BSC USDT address is not pinned for networkType ${netType}`);
  }
  if (netType === 184) {
    // Refuse Testnet contract addresses on Mainnet
    const testnetPins = getRawCanonicalBridgePins(168);
    if (
      pins.bscVaultAddress.toLowerCase() === testnetPins.bscVaultAddress.toLowerCase() ||
      pins.bscFactoryAddress.toLowerCase() === testnetPins.bscFactoryAddress.toLowerCase() ||
      pins.bscUsdtAddress.toLowerCase() === testnetPins.bscUsdtAddress.toLowerCase()
    ) {
      throw new Error('Security refusal: Mainnet bridge pins cannot reuse BSC Testnet contract addresses');
    }
  }
  return {
    ...pins,
    bscVaultAddress: ethers.getAddress(pins.bscVaultAddress),
    bscFactoryAddress: ethers.getAddress(pins.bscFactoryAddress),
    bscUsdtAddress: ethers.getAddress(pins.bscUsdtAddress),
  };
}

export function verifyBridgeInfoAgainstPins(info: any, netType: number): CanonicalBridgeNetworkPins {
  const pins = resolveCanonicalBridgePins(netType);
  if (!info || typeof info !== 'object') {
    throw new Error('Security refusal: invalid /api/bridge/info payload');
  }
  const srvNetType = Number(info?.sirius?.networkType ?? info?.siriusNetworkType);
  if (srvNetType !== pins.siriusNetworkType) {
    throw new Error(`Security refusal: server bridge Sirius networkType (${srvNetType}) disagrees with wallet (${pins.siriusNetworkType})`);
  }
  const srvChainId = Number(info?.bsc?.chainId ?? info?.bscChainId);
  if (srvChainId !== pins.bscChainId) {
    throw new Error(`Security refusal: server bridge BSC chainId (${srvChainId}) disagrees with pinned chainId (${pins.bscChainId})`);
  }
  const srvBridgeAddr = String(info?.sirius?.bridgeAddress ?? info?.siriusBridgeAddress ?? '')
    .replace(/[- ]/g, '')
    .trim()
    .toUpperCase();
  if (srvBridgeAddr !== pins.siriusBridgeAddress) {
    throw new Error(`Security refusal: server Sirius bridge address (${srvBridgeAddr || 'empty'}) disagrees with pinned official bridge address`);
  }
  const srvVault = String(info?.bsc?.vaultAddress ?? info?.vaultAddress ?? '').trim();
  if (!srvVault || srvVault.toLowerCase() !== pins.bscVaultAddress.toLowerCase()) {
    throw new Error(`Security refusal: server BSC Vault address (${srvVault || 'empty'}) disagrees with pinned SiriusBridgeVault`);
  }
  const srvFactory = String(info?.bsc?.factoryAddress ?? info?.factoryAddress ?? '').trim();
  if (info?.contractsDeployed !== false) {
    if (!srvFactory || srvFactory.toLowerCase() !== pins.bscFactoryAddress.toLowerCase()) {
      throw new Error(`Security refusal: server BSC Factory address (${srvFactory || 'empty'}) disagrees with pinned DepositForwarderFactory`);
    }
  } else if (srvFactory && srvFactory.toLowerCase() !== pins.bscFactoryAddress.toLowerCase()) {
    throw new Error(`Security refusal: server BSC Factory address (${srvFactory}) disagrees with pinned DepositForwarderFactory`);
  }
  const tokens = Array.isArray(info?.tokens) ? info.tokens : [];
  let seenUsdt = false;
  let seenBnb = false;
  for (const t of tokens) {
    const sym = String(t?.symbol || '').trim().toUpperCase();
    const srvMosaic = String(t?.siriusMosaicId || '').replace(/^0x/i, '').trim().toUpperCase();
    const srvBscTok = String(t?.bscTokenAddress || '').trim();
    if (sym === 'USDT') {
      seenUsdt = true;
      if (srvMosaic !== pins.usdtMosaicId) {
        throw new Error(`Security refusal: server USDT mosaicId (${srvMosaic}) disagrees with pinned (${pins.usdtMosaicId})`);
      }
      if (!srvBscTok || srvBscTok.toLowerCase() !== pins.bscUsdtAddress.toLowerCase()) {
        throw new Error(`Security refusal: server BSC USDT token address (${srvBscTok}) disagrees with pinned (${pins.bscUsdtAddress})`);
      }
    } else if (sym === 'BNB') {
      seenBnb = true;
      if (srvMosaic !== pins.bnbMosaicId) {
        throw new Error(`Security refusal: server BNB mosaicId (${srvMosaic}) disagrees with pinned (${pins.bnbMosaicId})`);
      }
      if (srvBscTok && srvBscTok.toLowerCase() !== ethers.ZeroAddress.toLowerCase()) {
        throw new Error(`Security refusal: server native BNB token address (${srvBscTok}) must be ZeroAddress`);
      }
    }
  }
  if (!seenUsdt || !seenBnb) {
    throw new Error('Security refusal: /api/bridge/info payload is missing required USDT or BNB token metadata');
  }
  // Review M-2: Reject downgraded Mainnet quorum threshold in /api/bridge/info
  const srvThreshold = info?.quorum?.threshold;
  if (srvThreshold !== undefined && srvThreshold !== null) {
    const parsedThreshold = Number(srvThreshold);
    if (!Number.isInteger(parsedThreshold) || parsedThreshold < pins.minQuorumThreshold) {
      throw new Error(
        `Security refusal: server bridge quorum threshold (${srvThreshold}) is below pinned minimum (${pins.minQuorumThreshold})`
      );
    }
  }
  return pins;
}

export function computeCanonicalPersonalDepositAddress(siriusAddress: string, netType?: number): string {
  const cleanAddr = String(siriusAddress || '').replace(/[- ]/g, '').trim().toUpperCase();
  const resolvedNet = netType ?? inferSiriusNetTypeFromAddress(cleanAddr);
  const pins = resolveCanonicalBridgePins(resolvedNet);
  if (!isValidSiriusChecksumAddress(cleanAddr, pins.siriusPrefix)) {
    throw new Error('Security refusal: invalid Sirius address or checksum for CREATE2 deposit derivation');
  }
  const coder = ethers.AbiCoder.defaultAbiCoder();
  const constructorArgs = coder.encode(['address', 'string'], [pins.bscVaultAddress, cleanAddr]);
  const initCode = ethers.concat([FORWARDER_CREATION_BYTECODE, constructorArgs]);
  const initCodeHash = ethers.keccak256(initCode);
  const salt = ethers.keccak256(ethers.toUtf8Bytes(cleanAddr));
  return ethers.getCreate2Address(pins.bscFactoryAddress, salt, initCodeHash);
}
