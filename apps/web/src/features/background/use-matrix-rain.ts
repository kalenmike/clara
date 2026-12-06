import { useCallback, useSyncExternalStore } from 'react'
import {
  readMatrixRain,
  saveMatrixRain,
  subscribeMatrixRain,
} from '@/features/background/matrix-rain-preference'

export function useMatrixRain() {
  const enabled = useSyncExternalStore(subscribeMatrixRain, readMatrixRain, readMatrixRain)

  const setEnabled = useCallback((next: boolean) => {
    saveMatrixRain(next)
  }, [])

  return { enabled, setEnabled }
}
