<template>
  <div class=" mt-10 px-5 pt-5">
    <div class="w-11/12 mx-auto mt-3 py-3">
      <div>Services</div>
      <div class='border mt-6  filter shadow-lg'>
        <div class='grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5   p-3 gap-2'>
          <router-link :to="{ name: 'ViewServicesAssetsCreate' }" class='mx-auto'>
            <img src="@/assets/img/navi/icon-asset.svg" 
              class="ml-auto mr-auto mt-4 mb-3 h-18 w-18">
            <div class='text-center text-xs font-semibold'>Assets</div>
          </router-link>
          <router-link :to="{ name: 'ViewServicesClobExchange' }" class='mx-auto '>
            <img src="@/assets/img/navi/icon-exchange.svg"
              class="ml-auto mr-auto mt-4 mb-3 h-18 w-18">
            <div class='text-center text-xs font-semibold text-blue-400'>Sirius L1 DEX</div>
          </router-link>
          <router-link :to="{ name: 'ViewHarvesterTxn' }" class='mx-auto '>
            <img src="@/modules/services/submodule/portfolio/img/icon-portfolio.svg"
              class="ml-auto mr-auto mt-4 mb-3 h-18 w-18">
            <div class='text-center text-xs font-semibold'>Harvester Transaction</div>
          </router-link>
          <router-link :to="{ name: 'ViewDelegatedHarvesting' }" class='mx-auto '>
            <img src="@/assets/img/navi/icon-delegated-harvesting.svg"
              class="ml-auto mr-auto mt-4 mb-3 h-18 w-18">
            <div class='text-center text-xs font-semibold'>Delegated Staking</div>
          </router-link>
          <router-link :to="{ name: 'ViewWallets' }" class='mx-auto '>
           <!--  <img src="@/assets/img/icon-wallet.svg"
              class="ml-auto mr-auto mt-4 mb-3 h-18 w-18"> -->
              <font-awesome-icon icon="fa-solid fa-wallet" class="ml-auto mr-auto mt-4 mb-3 h-20 w-20"/>
            <div class='text-center text-xs font-semibold'>Wallets</div>
          </router-link>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
</script>

