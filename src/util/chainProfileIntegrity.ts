/**
 * Canonical integrity pinning for preset Sirius network profiles loaded from `./chainProfile.json` (Review H-1).
 *
 * Prevents an origin/CDN or stale-cache tamper of `./chainProfile.json` from silently substituting
 * the Catapult `generationHash` (which every signed transaction commits to), switching `network.type`,
 * or redirecting wallet RPC/explorer traffic to unpinned hosts.
 */

export interface CanonicalPresetPin {
  networkType: 168 | 184;
  generationHash: string;
  allowedApiHosts: readonly string[];
  allowedExplorerHosts: readonly string[];
}

export const CANONICAL_CHAIN_PROFILE_PINS: Record<string, CanonicalPresetPin> = {
  'Sirius Testnet 2': {
    networkType: 168,
    generationHash: '56D112C98F7A7E34D1AEDC4BD01BC06CA2276DD546A93E36690B785E82439CA9',
    allowedApiHosts: ['api-1.testnet2.xpxsirius.io', 'api-2.testnet2.xpxsirius.io'],
    allowedExplorerHosts: [
      'proximax-foundry.github.io',
      'bctestnet2explorer.xpxsirius.io',
      'bctestnetexplorer.xpxsirius.io',
    ],
  },
  'Sirius Mainnet': {
    networkType: 184,
    generationHash: '10540AD3A1BF46B1A05D8B1CF0252BC9FB2E0B53CFD748262B0CE341CEAFEB6B',
    allowedApiHosts: [
      'betelgeuse.xpxsirius.io',
      'arcturus.xpxsirius.io',
      'aldebaran.xpxsirius.io',
    ],
    allowedExplorerHosts: ['explorer.xpxsirius.io'],
  },
  'Sirius Testnet 1': {
    networkType: 168,
    generationHash: '56D112C98F7A7E34D1AEDC4BD01BC06CA2276DD546A93E36690B785E82439CA9',
    allowedApiHosts: ['bctestnet3.brimstone.xpxsirius.io'],
    allowedExplorerHosts: [
      'proximax-foundry.github.io',
      'bctestnetexplorer.xpxsirius.io',
    ],
  },
};

export interface ChainProfileVerificationResult {
  valid: boolean;
  error: string | null;
}

function normalizeHost(raw: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  // Reject scheme/userinfo/path/whitespace in bare apiNode hostnames
  if (/[\s/@:?#\\]/.test(s)) return '';
  return s;
}

export function verifyPresetChainProfile(
  profileName: string,
  profileData: any
): ChainProfileVerificationResult {
  const pin = CANONICAL_CHAIN_PROFILE_PINS[profileName];
  if (!pin) {
    return { valid: false, error: `Unknown preset chain profile "${profileName}"` };
  }
  if (!profileData || typeof profileData !== 'object') {
    return { valid: false, error: `Missing profile payload for "${profileName}"` };
  }
  const genHash = String(profileData.generationHash || '').trim().toUpperCase();
  if (genHash !== pin.generationHash) {
    return {
      valid: false,
      error: `Security refusal: "${profileName}" generationHash (${genHash || 'empty'}) does not match pinned canonical hash`,
    };
  }
  const netType = Number(profileData.network?.type);
  if (netType !== pin.networkType) {
    return {
      valid: false,
      error: `Security refusal: "${profileName}" network.type (${netType}) does not match pinned (${pin.networkType})`,
    };
  }
  const httpPort = Number(profileData.httpPort);
  if (!Number.isInteger(httpPort) || httpPort < 1 || httpPort > 65535) {
    return { valid: false, error: `Security refusal: "${profileName}" has invalid httpPort (${profileData.httpPort})` };
  }
  const apiNodes = Array.isArray(profileData.apiNodes) ? profileData.apiNodes : [];
  if (apiNodes.length === 0) {
    return { valid: false, error: `Security refusal: "${profileName}" has empty apiNodes` };
  }
  for (const rawHost of apiNodes) {
    const host = normalizeHost(rawHost);
    if (!host || !pin.allowedApiHosts.includes(host)) {
      return {
        valid: false,
        error: `Security refusal: "${profileName}" contains unpinned apiNode host "${String(rawHost)}"`,
      };
    }
  }
  const explorerUrl = String(profileData.chainExplorer?.url || '').trim();
  if (!explorerUrl) {
    return { valid: false, error: `Security refusal: "${profileName}" is missing chainExplorer.url` };
  }
  try {
    const parsed = new URL(explorerUrl);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      !pin.allowedExplorerHosts.includes(parsed.hostname.toLowerCase())
    ) {
      return {
        valid: false,
        error: `Security refusal: "${profileName}" chainExplorer.url "${explorerUrl}" is not an official pinned HTTPS explorer`,
      };
    }
  } catch (_) {
    return { valid: false, error: `Security refusal: "${profileName}" chainExplorer.url is malformed` };
  }
  return { valid: true, error: null };
}
