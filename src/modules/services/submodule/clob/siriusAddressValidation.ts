import { Address, RawAddress } from "tsjs-xpx-chain-sdk";

export interface SiriusAddressValidationResult {
  valid: boolean;
  address: string | null;
  error: string | null;
}

/**
 * Validates a Sirius L1 deposit address client-side including full SHA3-256 checksum
 * (not just 40-char [A-Z2-7] charset), plus optional networkType prefix match
 * (184 = Mainnet 'X', 168 = Testnet 2 'V').
 */
export function validateSiriusDepositAddress(
  rawAddr: string,
  expectedNetworkType?: number | null
): SiriusAddressValidationResult {
  const clean = String(rawAddr || "")
    .replace(/[- ]/g, "")
    .trim()
    .toUpperCase();

  if (!/^[VX][A-Z2-7]{39}$/.test(clean)) {
    return {
      valid: false,
      address: null,
      error: "Invalid Sirius address format (expected 40-char Base32 V... or X... address).",
    };
  }

  if (expectedNetworkType !== undefined && expectedNetworkType !== null) {
    const expectedPrefix = Number(expectedNetworkType) === 184 ? "X" : "V";
    if (!clean.startsWith(expectedPrefix)) {
      return {
        valid: false,
        address: null,
        error: `Sirius address prefix mismatch (expected ${expectedPrefix}... for active network).`,
      };
    }
  }

  try {
    const decoded = RawAddress.stringToAddress(clean);
    if (!RawAddress.isValidAddress(decoded)) {
      return {
        valid: false,
        address: null,
        error: "Sirius address checksum failed — refusing to submit to prevent permanent fund loss.",
      };
    }
    const parsed = Address.createFromRawAddress(clean);
    if (
      expectedNetworkType !== undefined &&
      expectedNetworkType !== null &&
      parsed.networkType !== Number(expectedNetworkType)
    ) {
      return {
        valid: false,
        address: null,
        error: `Sirius address belongs to wrong network (${parsed.networkType}).`,
      };
    }
    return {
      valid: true,
      address: parsed.plain(),
      error: null,
    };
  } catch (err: any) {
    return {
      valid: false,
      address: null,
      error: err?.message || "Invalid Sirius address checksum.",
    };
  }
}
