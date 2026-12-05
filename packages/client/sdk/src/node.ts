import { hostname } from 'node:os'
import { createMemoryDeviceStore } from './device-store.ts'
import type { ClaraDeviceStore } from './device-store.ts'
import { createPlatform, type ClaraPlatform } from './platform.ts'
import { connectClara as connectClaraCore, type ClaraRuntimeOptions } from './runtime.ts'

export { createMemoryDeviceStore } from './device-store.ts'
export { createFileDeviceStore } from './device-store.file.ts'
export type { ClaraSecretStore, FileDeviceStoreOptions } from './device-store.file.ts'

export type NodeConnectOptions = Omit<ClaraRuntimeOptions, 'storage' | 'platform'> & {
  storage?: ClaraDeviceStore
  platform?: Partial<ClaraPlatform>
}

/**
 * Node defaults with a guarded WebSocket. Node 22 ships a global WebSocket;
 * older runtimes must inject `platform.webSocket` instead of failing deep in the
 * transport with an undefined constructor.
 */
export function createNodePlatform(overrides: Partial<ClaraPlatform> = {}): ClaraPlatform {
  return createPlatform({
    ...overrides,
    webSocket:
      overrides.webSocket ??
      ((url, protocols) => {
        if (typeof globalThis.WebSocket !== 'function') {
          throw new Error(
            'Clara needs a global WebSocket. Use Node 22 or newer, or inject platform.webSocket.'
          )
        }
        return new globalThis.WebSocket(url, protocols)
      }),
  })
}

/** A stable, human-readable label for this machine. */
export function nodeDeviceLabel(): string {
  try {
    return hostname() || 'Clara device'
  } catch {
    return 'Clara device'
  }
}

/** Node-default `connectClara`: an in-memory device store and global WebSocket. */
export function connectClara(options: NodeConnectOptions) {
  return connectClaraCore({
    ...options,
    storage: options.storage ?? createMemoryDeviceStore(),
    deviceLabel: options.deviceLabel ?? nodeDeviceLabel,
    platform: createNodePlatform(options.platform),
  })
}
