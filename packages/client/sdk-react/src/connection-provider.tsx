/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  createClaraRuntime,
  defaultDeviceLabel,
  type ClaraConnectionSnapshot,
  type ClaraDeviceStore,
  type ClaraPlatform,
  type ClaraPresence,
  type ClaraRuntimeOptions,
  type ClaraRuntime,
  type PairingPayload,
} from '@clara/sdk'
import {
  createBrowserDeviceStore,
  createBrowserPlatform,
  hasPendingPairingLink,
  takePairingLink,
} from '@clara/sdk/browser'

export type ClaraProviderProps = Omit<
  ClaraRuntimeOptions,
  'storage' | 'takePairingLink' | 'hasPendingPairingLink' | 'deviceLabel' | 'platform'
> & {
  /** Defaults to IndexedDB in the browser. */
  storage?: ClaraDeviceStore
  platform?: Partial<ClaraPlatform>
  presence?: ClaraPresence
  /** Connect this pairing instead of booting from a stored device. */
  pairing?: string | PairingPayload
  children: ReactNode
}

type ClaraContextValue = {
  runtime: ClaraRuntime
  snapshot: ClaraConnectionSnapshot
  connect: (pairing: string | PairingPayload) => Promise<boolean>
  reconnect: () => Promise<boolean>
  disconnect: () => void
}

const ClaraContext = createContext<ClaraContextValue | null>(null)

/** Survives React StrictMode's development remount, unlike a ref. */
let bootStarted = false

export function ClaraProvider({ pairing, presence, children, ...options }: ClaraProviderProps) {
  const [runtime] = useState(() =>
    createClaraRuntime({
      ...options,
      storage: options.storage ?? createBrowserDeviceStore(),
      takePairingLink,
      hasPendingPairingLink,
      deviceLabel: defaultDeviceLabel,
      platform: createBrowserPlatform({
        ...options.platform,
        ...(presence ? { presence } : {}),
      }),
    })
  )
  const snapshot = useSyncExternalStore(
    runtime.connection.subscribe,
    runtime.connection.snapshot,
    runtime.connection.snapshot
  )

  useEffect(() => {
    if (bootStarted) return
    bootStarted = true
    if (pairing) void runtime.connect(pairing)
    else void runtime.boot()
    // Boot once; the runtime is stable for the provider's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const connect = useCallback((value: string | PairingPayload) => runtime.connect(value), [runtime])
  const reconnect = useCallback(() => runtime.connection.reconnect(), [runtime])
  const disconnect = useCallback(() => runtime.connection.disconnect(), [runtime])

  const value = useMemo<ClaraContextValue>(
    () => ({ runtime, snapshot, connect, reconnect, disconnect }),
    [runtime, snapshot, connect, reconnect, disconnect]
  )

  return <ClaraContext.Provider value={value}>{children}</ClaraContext.Provider>
}

export function useClara(): ClaraRuntime {
  const value = useContext(ClaraContext)
  if (!value) throw new Error('useClara must be used inside ClaraProvider')
  return value.runtime
}

export function useClaraContext(): ClaraContextValue {
  const value = useContext(ClaraContext)
  if (!value) throw new Error('useClaraConnection must be used inside ClaraProvider')
  return value
}

export function useClaraConnection() {
  const { snapshot, connect, reconnect, disconnect } = useClaraContext()
  return useMemo(
    () => ({ ...snapshot, connect, reconnect, disconnect }),
    [snapshot, connect, reconnect, disconnect]
  )
}
