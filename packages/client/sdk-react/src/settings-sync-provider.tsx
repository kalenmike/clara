/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  ClaraSettingsSyncEngine,
  normalizeSyncIntervalMs,
  type ClaraSettingsSyncStatus,
  type ClaraSyncField,
  type ClaraSyncPreferences,
} from '@clara/sdk'
import { useClaraConnection } from './connection-provider.tsx'

const EMPTY_STATUS: ClaraSettingsSyncStatus = {
  syncing: false,
  lastSyncedAt: null,
  error: null,
}

export type ClaraSettingsSyncContextValue = {
  /** The transport can carry sync actions. */
  supported: boolean
  /** The hub admin has not disabled sync. */
  serverEnabled: boolean
  /** Both the transport and the hub are ready right now. */
  available: boolean
  reason: string | null
  intervalMs: number
  enabled: Record<string, boolean>
  standaloneEnabled: Record<string, boolean>
  status: ClaraSettingsSyncStatus
  toggle: (category: string) => Promise<void>
  toggleStandalone: (standalone: string) => Promise<void>
  syncNow: () => Promise<void>
  notifyLocalChange: (key: string) => void
}

const SettingsSyncContext = createContext<ClaraSettingsSyncContextValue | null>(null)

export type ClaraSettingsSyncProviderProps<C extends string, S extends string> = {
  categories: readonly C[]
  standalone: readonly S[]
  fields: Record<C, ClaraSyncField[]>
  standaloneFields: Record<S, ClaraSyncField>
  preferences: {
    read: () => ClaraSyncPreferences<C, S>
    write: (next: ClaraSyncPreferences<C, S>) => void
    subscribe: (listener: () => void) => () => void
  }
  /** Same-tab notifications for values that bypass the frontend's save bus. */
  subscribeLocalChanges?: (listener: (key: string) => void) => () => void
  children: ReactNode
}

/**
 * Runs the generic settings-sync engine for the connected session. The
 * frontend declares every category, field, and preference store.
 */
export function ClaraSettingsSyncProvider<C extends string, S extends string>({
  categories,
  standalone,
  fields,
  standaloneFields,
  preferences,
  subscribeLocalChanges,
  children,
}: ClaraSettingsSyncProviderProps<C, S>) {
  const { config, control, relayStatus } = useClaraConnection()
  const readPreferences = preferences.read
  const writePreferences = preferences.write
  const subscribePreferences = preferences.subscribe
  const currentPreferences = useSyncExternalStore(
    subscribePreferences,
    readPreferences,
    readPreferences
  )
  const [status, setStatus] = useState<ClaraSettingsSyncStatus>(EMPTY_STATUS)
  const wasServerDisabled = useRef(false)

  const agent = relayStatus?.agent ?? undefined
  const supported = Boolean(control?.requestSync)
  const serverEnabled = agent?.syncEnabled !== false
  const online = relayStatus?.state === 'open'
  const available = supported && serverEnabled && online
  const intervalMs = normalizeSyncIntervalMs(agent?.syncIntervalMs)
  const intervalRef = useRef(intervalMs)
  intervalRef.current = intervalMs

  const engine = useMemo(() => {
    if (!control?.requestSync) return null
    return new ClaraSettingsSyncEngine<C, S>({
      categories,
      standalone,
      request: (action) => control.requestSync(action),
      fields,
      standaloneFields,
      readPreferences,
      writePreferences,
      onStatus: setStatus,
      intervalMs: intervalRef.current,
    })
  }, [categories, control, fields, readPreferences, standalone, standaloneFields, writePreferences])

  useEffect(() => {
    if (!engine || !subscribeLocalChanges) return
    return subscribeLocalChanges((key) => engine.notifyLocalChange(key))
  }, [engine, subscribeLocalChanges])

  useEffect(() => {
    engine?.setIntervalMs(intervalMs)
  }, [engine, intervalMs])

  useEffect(() => {
    if (!engine) return

    if (!serverEnabled) {
      wasServerDisabled.current = true
      engine.stop()
      return
    }

    if (!available) {
      engine.stop()
      return
    }

    const forcePull = wasServerDisabled.current
    wasServerDisabled.current = false
    engine.start(forcePull)
    return () => engine.stop()
  }, [available, engine, serverEnabled])

  const toggle = useCallback(
    async (category: string) => {
      if (!engine) return
      const current = readPreferences()
      if (current.categories[category as C]) engine.disable(category as C)
      else await engine.enable(category as C)
    },
    [engine, readPreferences]
  )

  const toggleStandalone = useCallback(
    async (standaloneID: string) => {
      if (!engine) return
      const current = readPreferences()
      if (current.standalone[standaloneID as S]) engine.disableStandalone(standaloneID as S)
      else await engine.enableStandalone(standaloneID as S)
    },
    [engine, readPreferences]
  )

  const syncNow = useCallback(async () => {
    await engine?.syncNow()
  }, [engine])

  const notifyLocalChange = useCallback(
    (key: string) => {
      engine?.notifyLocalChange(key)
    },
    [engine]
  )

  const reason = useMemo(() => {
    if (!supported) {
      return 'Settings sync needs the Clara hub. Pair with it or connect over its local WebSocket.'
    }
    if (!serverEnabled) return 'Settings sync is disabled by the hub admin.'
    if (!config) return 'Connect to a Clara hub to sync settings.'
    if (!online) return 'Connect to the Clara home server to sync settings.'
    return null
  }, [config, online, serverEnabled, supported])

  const enabled = useMemo(() => {
    const result: Record<string, boolean> = {}
    for (const category of categories) result[category] = currentPreferences.categories[category]
    return result
  }, [categories, currentPreferences])

  const standaloneEnabled = useMemo(() => {
    const result: Record<string, boolean> = {}
    for (const standaloneID of standalone) {
      result[standaloneID] = currentPreferences.standalone[standaloneID]
    }
    return result
  }, [standalone, currentPreferences])

  const value = useMemo<ClaraSettingsSyncContextValue>(
    () => ({
      supported,
      serverEnabled,
      available,
      reason,
      intervalMs,
      enabled,
      standaloneEnabled,
      status,
      toggle,
      toggleStandalone,
      syncNow,
      notifyLocalChange,
    }),
    [
      available,
      enabled,
      intervalMs,
      notifyLocalChange,
      reason,
      serverEnabled,
      standaloneEnabled,
      status,
      supported,
      syncNow,
      toggle,
      toggleStandalone,
    ]
  )

  return <SettingsSyncContext.Provider value={value}>{children}</SettingsSyncContext.Provider>
}

export function useClaraSettingsSync() {
  const value = useContext(SettingsSyncContext)
  if (!value) throw new Error('useClaraSettingsSync must be used inside ClaraSettingsSyncProvider')
  return value
}
