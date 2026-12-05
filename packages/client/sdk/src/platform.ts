import type { PresenceSnapshot } from '@clara/shared-types'

/**
 * A WebCrypto key as an instance type. Spelling this as `InstanceType` keeps
 * the public declarations usable from a Node-only TypeScript project: DOM and
 * `@types/node` both declare the `CryptoKey` value, but only the DOM lib
 * declares it as an ambient type.
 */
export type ClaraCryptoKey = InstanceType<typeof globalThis.CryptoKey>

/** A timer handle is opaque to the SDK; each platform clears its own value. */
export type ClaraTimerHandle = unknown

export type ClaraTimers = {
  setTimeout: (handler: () => void, ms?: number) => ClaraTimerHandle
  clearTimeout: (handle: ClaraTimerHandle) => void
  setInterval: (handler: () => void, ms?: number) => ClaraTimerHandle
  clearInterval: (handle: ClaraTimerHandle) => void
}

export type ClaraPresenceReason = 'visibility' | 'focus' | 'pagehide'

/** Activity and visibility tracking for the heartbeat's presence report. */
export type ClaraPresence = {
  install: (onChange: (reason: ClaraPresenceReason) => void) => () => void
  snapshot: (options?: { leaving?: boolean }) => PresenceSnapshot
}

/** Browser services the transport needs, injectable for tests and other hosts. */
export type ClaraPlatform = {
  webSocket: (url: string, protocols: string[]) => WebSocket
  timers: ClaraTimers
  fetch: typeof globalThis.fetch
  /** True when the page is HTTPS, so a `ws://` endpoint is mixed content. */
  isSecurePage: () => boolean
  presence?: ClaraPresence
  /** Batches store notifications; browsers pass requestAnimationFrame. */
  scheduleNotify?: (callback: () => void) => void
}

export const defaultTimers: ClaraTimers = {
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
  setInterval: (handler, ms) => globalThis.setInterval(handler, ms),
  clearInterval: (handle) =>
    globalThis.clearInterval(handle as ReturnType<typeof globalThis.setInterval>),
}

export const defaultPlatform: ClaraPlatform = {
  webSocket: (url, protocols) => new WebSocket(url, protocols),
  timers: defaultTimers,
  fetch: (...args) => globalThis.fetch(...args),
  isSecurePage: () => false,
  scheduleNotify: (callback) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(callback)
    else globalThis.setTimeout(callback, 16)
  },
}

/** Merge overrides, keeping the timer group whole when only one method changes. */
export function createPlatform(overrides: Partial<ClaraPlatform> = {}): ClaraPlatform {
  return {
    ...defaultPlatform,
    ...overrides,
    timers: { ...defaultTimers, ...overrides.timers },
  }
}
