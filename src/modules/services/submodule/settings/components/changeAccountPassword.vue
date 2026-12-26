<template>
  <Dialog
    v-model:visible="toggleModal"
    modal
    :draggable="false"
    :dismissableMask="true"
    :closable="false"
    class="w-96"
  >
    <div v-if="!toggleChangePasswrd">
      <h1 class="default-title my-3 text-center sm:my-5">Change Password</h1>
      <div class="error error_box mb-3" v-if="err != ''">{{ err }}</div>
      <div class="text-center mt-2 text-xs font-semibold">
        Enter Current Password
      </div>
      <PasswordInput
        class="my-3"
        v-model="walletPasswd"
        :placeholder="$t('general.password')"
        :errorMessage="$t('general.passwordRequired')"
      />
      <div
        @click="verifyWalletPwPk()"
        class="blue-btn font-semibold py-2 cursor-pointer text-center ml-auto mr-auto w-7/12 disabled:opacity-50 disabled:cursor-auto"
        :disabled="disableShow"
      >
        {{ $t("general.confirm") }}
      </div>
      <div
        class="text-center cursor-pointer text-xs font-semibold text-blue-link mt-2"
        @click="
          toggleModal = !toggleModal;
          walletPasswd = '';
        "
      >
        {{ $t("general.cancel") }}
      </div>
    </div>
    <div v-else>
      <h1 class="default-title my-3 sm:my-5 text-center">Change Password</h1>
      <div class="error error_box mb-3" v-if="err != ''">{{ err }}</div>
      <div class="text-center mt-2 text-xs font-semibold">
        Enter New Password
      </div>
      <PasswordInput
        class="mt-3"
        :placeholder="$t('wallet.enterPassword')"
        :errorMessage="$t('wallet.passwordErrMsg')"
        :showError="showPasswdError"
        icon="lock"
        v-model="walletPasswd"
      />
      <PasswordInput
        class="mt-3"
        :placeholder="$t('wallet.confirmPassword')"
        :errorMessage="$t('wallet.confirmPasswordErrMsg')"
        :showError="showConfirmPasswdError"
        icon="lock"
        v-model="confirmPasswd"
      />
      <button
        @click="
          changeWalletPasswd(), (toggleModal = !toggleModal);
          (walletPasswd = ''), (toggleChangePasswrd = false);
        "
        class="blue-btn font-semibold py-2 mt-3 cursor-pointer text-center ml-auto mr-auto w-7/12 disabled:opacity-50 disabled:cursor-auto"
        :disabled="disableCreate"
      >
        {{ $t("general.confirm") }}
      </button>
      <div
        class="text-center cursor-pointer text-xs font-semibold text-blue-link mt-2"
        @click="
          toggleModal = !toggleModal;
          (walletPasswd = ''), (toggleChangePasswrd = false);
        "
      >
        {{ $t("general.cancel") }}
      </div>
    </div>
  </Dialog>
  <a @click="toggleModal = !toggleModal"
    ><img
      src="@/assets/img/globe-white.svg"
      class="h-4 w-4 inline-block relative mr-2"
      style="top: -1px"
    />
    <Button
      label="Change Password"
      class="p-button-sm p-button-outlined p-button-secondary"
    />
  </a>
</template>

<script lang="ts" setup>
import PasswordInput from "@/components/PasswordInput.vue";
import { computed, ref } from "vue";
import { networkState } from "@/state/networkState";
import { walletState } from "@/state/walletState";
import { WalletUtils } from "@/util/walletUtils";
import { useI18n } from "vue-i18n";
import { AppState } from "@/state/appState";
import { WalletAccount } from "@/models/walletAccount";
import { useRouter } from "vue-router";
import { useToast } from "primevue/usetoast";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import { WalletStateUtils } from "@/state/utils/walletStateUtils";
import { AppStateUtils } from "@/state/utils/appStateUtils";
import { ChainUtils } from "@/util/chainUtils";
import {
  LOGIN_PASSWORD_PATTERN,
  NEW_WALLET_PASSWORD_PATTERN,
  isKeystoreV2,
  decryptPrivateKeyV2,
  encryptPrivateKeyV2,
} from "@/util/keystoreKdf";
import { Account, Crypto, NetworkType, WalletAlgorithm } from "tsjs-xpx-chain-sdk";
import {
  AtomicStorageCommitError,
  commitSingleAtomicRecord,
} from "@/util/atomicPasswordChange";
import type { EncryptedRemoteKeyRecord } from "@/models/simpleWallet";

const { t } = useI18n();
const toggleModal = ref(false);
const toggleChangePasswrd = ref(false);
const showPasswdError = ref(false);
const isRotatingPassword = ref(false);
const loginPasswdPattern = LOGIN_PASSWORD_PATTERN;
const newPasswdPattern = NEW_WALLET_PASSWORD_PATTERN;
const router = useRouter();
const toast = useToast();
let err = ref("");
let walletPasswd = ref("");
let passwd = ref("");
const confirmPasswd = ref("");

const disableShow = computed(() => !walletPasswd.value.match(loginPasswdPattern));

const disableCreate = computed(
  () =>
    walletPasswd.value.match(newPasswdPattern) === null ||
    confirmPasswd.value !== walletPasswd.value
);

const showConfirmPasswdError = computed(
  () => confirmPasswd.value != walletPasswd.value && confirmPasswd.value != ""
);

const clearInput = () => {
  walletPasswd.value = "";
  confirmPasswd.value = "";
};

const logout = () => {
  WalletStateUtils.doLogout();
  AppStateUtils.doLogout();
  router.push({ name: "Home" });
};

const verifyWalletPwPk = () => {
  if (
    WalletUtils.verifyWalletPassword(
      walletState.currentLoggedInWallet.name,
      networkState.chainNetworkName,
      walletPasswd.value
    )
  ) {
    // pw is correct
    toggleChangePasswrd.value = true;
    passwd.value = walletPasswd.value;
    clearInput();
    err.value = "";
  } else {
    let walletName = walletState.currentLoggedInWallet.name;
    err.value = t("general.walletPasswordInvalid", { name: walletName });
  }
};
const showSuccess = () => {
  toast.add({
    severity: "success",
    summary: "Success",
    detail: "Your Password has changed",
    group: "br",
    life: 3000,
  });
};

const changeWalletPasswd = () => {
  if (isRotatingPassword.value) return;
  const wallet = walletState.currentLoggedInWallet;
  if (!wallet) return;

  isRotatingPassword.value = true;
  const oldPasswordStr = passwd.value;
  const newPasswordStr = walletPasswd.value;
  const prevSwRaw = localStorage.getItem("sw");

  // rc-14.1 (Astra RC14 stale-wallet): Parse the AUTHORITATIVE latest wallet record directly
  // from localStorage.sw BEFORE staging so stale in-memory walletState can NEVER overwrite
  // accounts, remoteKeys, contacts, or labels added/updated in another browser tab!
  let storedWallets: any[];
  let walletIndex = -1;
  let storedWallet: any = null;
  try {
    if (!prevSwRaw) {
      throw new Error("Wallet storage (sw) is missing; password was NOT changed.");
    }
    const parsedSw = JSON.parse(prevSwRaw);
    if (!Array.isArray(parsedSw)) {
      throw new Error("Wallet storage (sw) is malformed; password was NOT changed.");
    }
    storedWallets = parsedSw;
    walletIndex = storedWallets.findIndex(
      (w: any) => w && w.name === wallet.name && w.networkName === wallet.networkName
    );
    if (walletIndex < 0) {
      throw new Error("Active wallet record not found in localStorage; password was NOT changed.");
    }
    storedWallet = storedWallets[walletIndex];
    if (!Array.isArray(storedWallet.accounts)) {
      throw new Error("Stored wallet accounts record is malformed; password was NOT changed.");
    }
  } catch (e: any) {
    isRotatingPassword.value = false;
    err.value = e?.message || "Failed to read authoritative wallet storage; password was NOT changed.";
    toast.add({
      severity: "error",
      summary: "Password Change Aborted",
      detail: err.value,
      group: "br",
      life: 6000,
    });
    return;
  }

  // rc-10 (Hunt #20 F-1) + rc-14.1: Stage ALL account re-encryptions from authoritative
  // `storedWallet.accounts` in memory BEFORE modifying storage or in-memory wallet state!
  const stagedAccounts: Array<{ algo: string; encrypted: string; iv: string }> = [];
  try {
    const passwordInstance = WalletUtils.createPassword(oldPasswordStr);
    for (let i = 0; i < storedWallet.accounts.length; i++) {
      const currentAccount = storedWallet.accounts[i];
      const walletPrivateKey = WalletUtils.decryptPrivateKey(
        passwordInstance,
        currentAccount.encrypted,
        currentAccount.iv
      );
      if (!walletPrivateKey || !ChainUtils.isPrivateKeyValid(walletPrivateKey)) {
        throw new Error(`Failed to decrypt account #${i + 1} (${currentAccount.name || currentAccount.address})`);
      }
      const encV2 = WalletUtils.encryptPrivateKeyV2(newPasswordStr, walletPrivateKey);
      stagedAccounts.push({ algo: encV2.algo, encrypted: encV2.encrypted, iv: encV2.iv });
    }
  } catch (e: any) {
    isRotatingPassword.value = false;
    err.value = e?.message || "Failed to re-encrypt wallet accounts; password was NOT changed.";
    toast.add({
      severity: "error",
      summary: "Password Change Aborted",
      detail: err.value,
      group: "br",
      life: 5000,
    });
    return;
  }

  // rc-14 (Astra RC13-M-03) + rc-14.1 + rc-15 (Hunt #27 L-27-3):
  // Scope legacy `sirius_remote_key_*` migration strictly to authoritative `storedWallet.accounts`
  // (never stale in-memory `wallet.accounts` which could still contain an account removed in another tab).
  const walletAccountIds = new Set<string>();
  for (const acc of storedWallet.accounts) {
    if (acc?.address) {
      walletAccountIds.add(String(acc.address).toUpperCase());
      walletAccountIds.add(String(acc.address).replace(/-/g, "").toUpperCase());
    }
    if (acc?.publicKey) {
      walletAccountIds.add(String(acc.publicKey).toUpperCase());
    }
  }

  const stagedRemoteKeysMap: Record<string, EncryptedRemoteKeyRecord> = {};
  const legacyKeysToClean: string[] = [];
  const activeNetType = AppState.networkType || NetworkType.TEST_NET;

  const reEncryptRemoteRecord = (
    parsed: any,
    sourceLabel: string
  ): EncryptedRemoteKeyRecord => {
    if (!parsed || typeof parsed.encrypted !== "string" || typeof parsed.iv !== "string") {
      throw new Error(`Malformed remote keystore entry (${sourceLabel}); aborting password change before modifying storage.`);
    }
    let remotePriv = "";
    if (isKeystoreV2(parsed.encrypted)) {
      remotePriv = decryptPrivateKeyV2(oldPasswordStr, parsed.encrypted, parsed.iv);
    } else {
      const common = { password: oldPasswordStr, privateKey: "" };
      Crypto.passwordToPrivateKey(common, { encrypted: parsed.encrypted, iv: parsed.iv }, WalletAlgorithm.Pass_bip32);
      remotePriv = common.privateKey || "";
    }
    if (!remotePriv || !/^[0-9a-fA-F]{64}$/.test(remotePriv)) {
      throw new Error(`Failed to decrypt remote harvesting key (${sourceLabel}); aborting password change.`);
    }
    const derivedRemote = Account.createFromPrivateKey(remotePriv, activeNetType, 1);
    if (
      typeof parsed.publicKey === "string" &&
      /^[0-9a-fA-F]{64}$/.test(parsed.publicKey.trim()) &&
      derivedRemote.publicKey.toUpperCase() !== parsed.publicKey.trim().toUpperCase()
    ) {
      throw new Error(`Derived public key mismatch for remote keystore (${sourceLabel}); aborting password change.`);
    }
    const reEnc = encryptPrivateKeyV2(newPasswordStr, remotePriv);
    return {
      algo: reEnc.algo,
      encrypted: reEnc.encrypted,
      iv: reEnc.iv,
      publicKey: derivedRemote.publicKey,
    };
  };

  try {
    // 1. Re-encrypt authoritative unified remoteKeys from `storedWallet.remoteKeys` (never stale in-memory state!)
    const existingUnified =
      storedWallet.remoteKeys && typeof storedWallet.remoteKeys === "object"
        ? storedWallet.remoteKeys
        : {};
    const stagedNormalizedIds = new Set<string>();
    for (const [keyId, record] of Object.entries(existingUnified)) {
      stagedRemoteKeysMap[keyId] = reEncryptRemoteRecord(record, `storedWallet.remoteKeys[${keyId}]`);
      stagedNormalizedIds.add(keyId.replace(/-/g, "").toUpperCase());
    }

    // 2. Migrate & re-encrypt any legacy standalone `sirius_remote_key_*` belonging strictly to `storedWallet.accounts`
    for (let k = 0; k < localStorage.length; k++) {
      const storageKey = localStorage.key(k);
      if (!storageKey || !storageKey.startsWith("sirius_remote_key_")) continue;
      const suffix = storageKey.slice("sirius_remote_key_".length).trim();
      const suffixNorm = suffix.replace(/-/g, "").toUpperCase();
      if (!walletAccountIds.has(suffix.toUpperCase()) && !walletAccountIds.has(suffixNorm)) {
        continue;
      }
      legacyKeysToClean.push(storageKey);
      if (stagedRemoteKeysMap[suffix] || stagedNormalizedIds.has(suffixNorm)) continue;
      const raw = localStorage.getItem(storageKey);
      if (!raw) continue;
      let parsed: any = null;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error(`Corrupt remote keystore entry (${storageKey}); aborting password change before modifying storage.`);
      }
      if (!parsed || typeof parsed.encrypted !== "string" || typeof parsed.iv !== "string") continue;
      stagedRemoteKeysMap[suffix] = reEncryptRemoteRecord(parsed, storageKey);
      stagedNormalizedIds.add(suffixNorm);
    }
  } catch (e: any) {
    isRotatingPassword.value = false;
    err.value = e?.message || "Failed to stage remote harvesting keys; password was NOT changed.";
    toast.add({
      severity: "error",
      summary: "Password Change Aborted",
      detail: err.value,
      group: "br",
      life: 6000,
    });
    return;
  }

  try {
    // Update ONLY the re-encrypted accounts & remoteKeys on the authoritative parsed `storedWallet`
    // (preserving contacts, labels, and any newer keys/accounts from other tabs — NEVER clobbering
    // with stale in-memory `wallet.convertToSimpleWallet()`), then commit via ONE SINGLE atomic
    // `localStorage.setItem('sw', ...)` with optimistic concurrency check + readback verification!
    const nextStoredWallet = {
      ...storedWallet,
      accounts: storedWallet.accounts.map((acc: any, i: number) => ({
        ...acc,
        algo: stagedAccounts[i].algo,
        encrypted: stagedAccounts[i].encrypted,
        iv: stagedAccounts[i].iv,
      })),
      remoteKeys: { ...stagedRemoteKeysMap },
    };
    const nextStoredWallets = storedWallets.slice();
    nextStoredWallets[walletIndex] = nextStoredWallet;
    const nextSwJson = JSON.stringify(nextStoredWallets);

    commitSingleAtomicRecord(localStorage, "sw", nextSwJson, prevSwRaw);

    // Sync in-memory wallet state ONLY AFTER atomic commit & readback succeeded
    const rotatedByAddress = new Map<string, { algo: string; encrypted: string; iv: string }>();
    for (const acc of nextStoredWallet.accounts) {
      if (acc?.address) rotatedByAddress.set(String(acc.address).toUpperCase(), acc);
      if (acc?.publicKey) rotatedByAddress.set(String(acc.publicKey).toUpperCase(), acc);
    }
    for (const memAcc of wallet.accounts || []) {
      const updated =
        (memAcc?.address && rotatedByAddress.get(String(memAcc.address).toUpperCase())) ||
        (memAcc?.publicKey && rotatedByAddress.get(String(memAcc.publicKey).toUpperCase()));
      if (updated) {
        memAcc.algo = updated.algo;
        memAcc.encrypted = updated.encrypted;
        memAcc.iv = updated.iv;
      }
    }
    wallet.remoteKeys = { ...stagedRemoteKeysMap };
  } catch (e: any) {
    isRotatingPassword.value = false;

    const isRecoveryRequired = e instanceof AtomicStorageCommitError && e.recoveryRequired;
    err.value =
      e?.message ||
      "Storage write failed; password was NOT changed. Keep your original password and offline backups.";
    toast.add({
      severity: "error",
      summary: isRecoveryRequired ? "RECOVERY REQUIRED — Keep Original Password" : "Password Change Aborted",
      detail: err.value,
      group: "br",
      life: isRecoveryRequired ? 12000 : 6000,
    });
    return;
  }

  // Only AFTER the single atomic `sw` write + readback succeeded, clean up migrated legacy standalone keys
  // (best-effort; ViewDelegatedHarvesting always reads the authoritative unified `wallet.remoteKeys` first!)
  for (const legacyKey of legacyKeysToClean) {
    try {
      localStorage.removeItem(legacyKey);
    } catch (_) {}
  }

  passwd.value = "";
  clearInput();
  isRotatingPassword.value = false;
  showSuccess();
  logout();
};
</script>
