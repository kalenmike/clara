import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import type { ClaraRunnerLogsResponse } from '@clara/api-contract'
import type { HarnessDevice } from './harness-devices.ts'
import type { OnDemandCache, OnDemandEntry } from './on-demand-cache.ts'
import {
  fetchRunnerDetails,
  fetchRunnerLogs,
  runnerSource,
  stopRunnerWorkspace,
  type RunnerCaches,
  type RunnerDetails,
} from './runner-details.ts'

export type RunnerDetailsState = {
  details: OnDemandEntry<RunnerDetails>
  logs: OnDemandEntry<ClaraRunnerLogsResponse>
  /** False while nothing on the device can answer, such as offline adapters. */
  available: boolean
  /** The workspace being stopped. */
  stopping?: string
  stopError?: string
  loadDetails: (options?: { force?: boolean }) => void
  loadLogs: (options?: { force?: boolean }) => void
  stopWorkspace: (path: string) => Promise<boolean>
  /** Ask again on the next open, after the runner changed. */
  invalidate: () => void
}

function useEntry<T>(cache: OnDemandCache<T>, key: string): OnDemandEntry<T> {
  const read = () => cache.get(key)
  return useSyncExternalStore(cache.subscribe, read, read)
}

/** One device's runner report and log, fetched only when a surface asks. */
export function useRunnerDetails(device: HarnessDevice, caches: RunnerCaches): RunnerDetailsState {
  const key = device.key
  const current = runnerSource(device)
  const type = current?.type
  const target = current?.type === 'hub' ? current.hostname : current?.id
  // Device objects are rebuilt with every snapshot; keep the callbacks stable.
  const source = useMemo(() => {
    if (type === 'hub') return { type, ...(target ? { hostname: target } : {}) }
    return type === 'adapter' && target ? { type, id: target } : undefined
  }, [type, target])
  const details = useEntry(caches.details, key)
  const logs = useEntry(caches.logs, key)
  const [stopping, setStopping] = useState<string>()
  const [stopError, setStopError] = useState<string>()

  const loadDetails = useCallback(
    (options?: { force?: boolean }) => {
      if (!source) return
      setStopError(undefined)
      void caches.details.load(key, () => fetchRunnerDetails(source), options)
    },
    [caches, key, source]
  )
  const loadLogs = useCallback(
    (options?: { force?: boolean }) => {
      if (source) void caches.logs.load(key, () => fetchRunnerLogs(source), options)
    },
    [caches, key, source]
  )
  const invalidate = useCallback(() => {
    caches.details.invalidate(key)
    caches.logs.invalidate(key)
  }, [caches, key])

  const stopWorkspace = async (path: string): Promise<boolean> => {
    if (!source || stopping) return false
    setStopping(path)
    setStopError(undefined)
    try {
      caches.details.put(key, await stopRunnerWorkspace(source, path))
      return true
    } catch (cause) {
      setStopError(cause instanceof Error ? cause.message : String(cause))
      return false
    } finally {
      setStopping(undefined)
    }
  }

  return {
    details,
    logs,
    available: source !== undefined,
    stopping,
    stopError,
    loadDetails,
    loadLogs,
    stopWorkspace,
    invalidate,
  }
}
