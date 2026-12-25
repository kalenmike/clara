import { useSyncExternalStore } from 'react'
import { useWakeSettings } from './use-wake-settings'
import { wakeController, type WakeSnapshot } from './wake-controller'
import type { WakeSettings } from './wake-settings'

export type UseWakeResult = WakeSnapshot & {
  settings: WakeSettings
  refresh: () => Promise<void>
  enable: () => Promise<void>
  disable: () => void
  retry: () => Promise<void>
  changeBackend: (backend: string) => Promise<void>
  changeModel: (model: string) => Promise<void>
  changeThreshold: (threshold: number) => Promise<void>
  changeAutoSend: (autoSend: boolean) => void
}

export function useWake(): UseWakeResult {
  const { settings, update } = useWakeSettings()
  const snapshot = useSyncExternalStore(
    wakeController.subscribe,
    wakeController.getSnapshot,
    wakeController.getSnapshot
  )
  return {
    settings,
    ...snapshot,
    refresh: wakeController.refresh,
    enable: wakeController.enable,
    disable: wakeController.disable,
    retry: wakeController.retry,
    changeBackend: wakeController.changeBackend,
    changeModel: wakeController.changeModel,
    changeThreshold: wakeController.changeThreshold,
    changeAutoSend: (autoSend) => update({ autoSend }),
  }
}
