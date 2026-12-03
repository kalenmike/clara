import { createMemoryDeviceStore } from './device-store.ts'
import type { ClaraDeviceStore } from './device-store.ts'
import { createPlatform, type ClaraPlatform } from './platform.ts'
import { connectClara as connectClaraCore, type ClaraRuntimeOptions } from './runtime.ts'

export { createMemoryDeviceStore } from './device-store.ts'

export type NodeConnectOptions = Omit<ClaraRuntimeOptions, 'storage' | 'platform'> & {
  storage?: ClaraDeviceStore
  platform?: Partial<ClaraPlatform>
}

/** Node-default `connectClara`: an in-memory device store and global WebSocket. */
export function connectClara(options: NodeConnectOptions) {
  return connectClaraCore({
    ...options,
    storage: options.storage ?? createMemoryDeviceStore(),
    platform: createPlatform(options.platform),
  })
}
