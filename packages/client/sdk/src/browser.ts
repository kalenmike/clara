import { defaultDeviceLabel } from './connection.ts'
import { createBrowserDeviceStore } from './device-store.browser.ts'
import type { ClaraDeviceStore } from './device-store.ts'
import { hasPendingPairingLink, takePairingLink } from './pairing.browser.ts'
import { createPlatform, defaultPlatform, type ClaraPlatform } from './platform.ts'
import { connectClara as connectClaraCore, type ClaraRuntimeOptions } from './runtime.ts'

export { createBrowserDeviceStore } from './device-store.browser.ts'
export { capturePairingLink, hasPendingPairingLink, takePairingLink } from './pairing.browser.ts'
export * from './browser-push.ts'

/** The browser services the SDK uses by default. */
export function createBrowserPlatform(overrides: Partial<ClaraPlatform> = {}): ClaraPlatform {
  return createPlatform({
    ...overrides,
    webSocket: overrides.webSocket ?? ((url, protocols) => new WebSocket(url, protocols)),
    timers: overrides.timers ?? {
      setTimeout: (handler, ms) => window.setTimeout(handler, ms),
      clearTimeout: (handle) => window.clearTimeout(handle as number),
      setInterval: (handler, ms) => window.setInterval(handler, ms),
      clearInterval: (handle) => window.clearInterval(handle as number),
    },
    fetch: overrides.fetch ?? ((...args) => globalThis.fetch(...args)),
    isSecurePage:
      overrides.isSecurePage ??
      (() => typeof window !== 'undefined' && window.location?.protocol === 'https:'),
    scheduleNotify:
      overrides.scheduleNotify ??
      ((callback) => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(callback)
        else defaultPlatform.scheduleNotify?.(callback)
      }),
  })
}

export type BrowserConnectOptions = Omit<
  ClaraRuntimeOptions,
  'storage' | 'takePairingLink' | 'hasPendingPairingLink' | 'platform' | 'deviceLabel'
> & {
  storage?: ClaraDeviceStore
  platform?: Partial<ClaraPlatform>
}

/**
 * Browser-default `connectClara`: IndexedDB device storage, address-bar
 * pairing capture, browser timers, and the browser push client.
 */
export function connectClara(options: BrowserConnectOptions) {
  return connectClaraCore({
    ...options,
    storage: options.storage ?? createBrowserDeviceStore(),
    takePairingLink,
    hasPendingPairingLink,
    deviceLabel: defaultDeviceLabel,
    platform: createBrowserPlatform(options.platform),
  })
}
