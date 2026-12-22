/* eslint-disable */
export {};

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

declare module '@vue/runtime-core' {
  interface ComponentCustomProperties {
    $t: (...args: any[]) => string
    $tc: (...args: any[]) => string
    $te: (...args: any[]) => boolean
    $tm: (...args: any[]) => any
    $d: (...args: any[]) => string
    $n: (...args: any[]) => string
    $rt: (...args: any[]) => string
    $i18n: any
  }
}

declare module 'vue' {
  interface ComponentCustomProperties {
    $t: (...args: any[]) => string
    $tc: (...args: any[]) => string
    $te: (...args: any[]) => boolean
    $tm: (...args: any[]) => any
    $d: (...args: any[]) => string
    $n: (...args: any[]) => string
    $rt: (...args: any[]) => string
    $i18n: any
  }
}
