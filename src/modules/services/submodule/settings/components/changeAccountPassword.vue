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
import { Crypto, WalletAlgorithm } from "tsjs-xpx-chain-sdk";

const { t } = useI18n();
const toggleModal = ref(false);
const toggleChangePasswrd = ref(false);
const showPasswdError = ref(false);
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
  const wallet = walletState.currentLoggedInWallet;
  const oldPasswordStr = passwd.value;
  const newPasswordStr = walletPasswd.value;

  // rc-10 (Hunt #20 F-1): Stage ALL account re-encryptions in memory BEFORE mutating any account so a failure
  // on account i can NEVER leave a mixed-password wallet in memory or localStorage!
  const stagedAccounts: Array<{ algo: string; encrypted: string; iv: string }> = [];
  try {
    const passwordInstance = WalletUtils.createPassword(oldPasswordStr);
    for (let i = 0; i < wallet.accounts.length; i++) {
      const currentAccount = wallet.accounts[i];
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

  // rc-10 / rc-11 (Hunt #20 F-2 / Hunt #25 V-3): Stage re-encryption ONLY for delegated-harvesting
  // remote keys (`sirius_remote_key_*`) belonging to THIS wallet's accounts (never touch another wallet
  // sharing the same password in localStorage), and report any storage write errors cleanly!
  const walletAccountIds = new Set<string>();
  for (const acc of wallet.accounts) {
    if (acc?.address) {
      walletAccountIds.add(String(acc.address).toUpperCase());
      walletAccountIds.add(String(acc.address).replace(/-/g, "").toUpperCase());
    }
    if (acc?.publicKey) {
      walletAccountIds.add(String(acc.publicKey).toUpperCase());
    }
  }
  const stagedRemoteKeys: Array<{ storageKey: string; payloadJson: string }> = [];
  let failedRemoteKeyCount = 0;
  try {
    for (let k = 0; k < localStorage.length; k++) {
      const storageKey = localStorage.key(k);
      if (!storageKey || !storageKey.startsWith("sirius_remote_key_")) continue;
      const suffix = storageKey.slice("sirius_remote_key_".length).trim();
      const suffixNorm = suffix.replace(/-/g, "").toUpperCase();
      if (!walletAccountIds.has(suffix.toUpperCase()) && !walletAccountIds.has(suffixNorm)) {
        continue;
      }
      const raw = localStorage.getItem(storageKey);
      if (!raw) continue;
      let parsed: any = null;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed.encrypted !== "string" || typeof parsed.iv !== "string") continue;
      let remotePriv = "";
      try {
        if (isKeystoreV2(parsed.encrypted)) {
          remotePriv = decryptPrivateKeyV2(oldPasswordStr, parsed.encrypted, parsed.iv);
        } else {
          const common = { password: oldPasswordStr, privateKey: "" };
          Crypto.passwordToPrivateKey(common, { encrypted: parsed.encrypted, iv: parsed.iv }, WalletAlgorithm.Pass_bip32);
          remotePriv = common.privateKey || "";
        }
      } catch {
        remotePriv = "";
      }
      if (remotePriv && /^[0-9a-fA-F]{64}$/.test(remotePriv)) {
        const reEnc = encryptPrivateKeyV2(newPasswordStr, remotePriv);
        stagedRemoteKeys.push({
          storageKey,
          payloadJson: JSON.stringify({ algo: reEnc.algo, encrypted: reEnc.encrypted, iv: reEnc.iv }),
        });
      } else {
        failedRemoteKeyCount += 1;
      }
    }
  } catch (_) {}

  // Commit all staged updates atomically now that every account decrypted & re-encrypted cleanly
  for (let i = 0; i < stagedAccounts.length; i++) {
    wallet.accounts[i].algo = stagedAccounts[i].algo;
    wallet.accounts[i].encrypted = stagedAccounts[i].encrypted;
    wallet.accounts[i].iv = stagedAccounts[i].iv;
  }
  walletState.wallets.saveMyWalletOnlytoLocalStorage(wallet);
  for (const rk of stagedRemoteKeys) {
    try {
      localStorage.setItem(rk.storageKey, rk.payloadJson);
    } catch (_) {
      failedRemoteKeyCount += 1;
    }
  }

  passwd.value = "";
  clearInput();
  if (failedRemoteKeyCount > 0) {
    toast.add({
      severity: "warn",
      summary: "Password Changed (Remote Keys Notice)",
      detail: `Wallet password updated, but ${failedRemoteKeyCount} saved harvesting key(s) could not be migrated — re-enter them from backup if needed.`,
      group: "br",
      life: 6000,
    });
  } else {
    showSuccess();
  }
  logout();
};
</script>
