import { useCallback, useSyncExternalStore } from 'react'
import {
  estimateMissingFromSource,
  readCostDisplay,
  saveCostDisplay,
  sourceFromEstimateMissing,
  subscribeCostDisplay,
} from '@/features/cost/cost-display'

export function useCostDisplay() {
  const source = useSyncExternalStore(subscribeCostDisplay, readCostDisplay, readCostDisplay)

  const setEstimateMissing = useCallback((next: boolean) => {
    saveCostDisplay(sourceFromEstimateMissing(next))
  }, [])

  return { estimateMissing: estimateMissingFromSource(source), setEstimateMissing }
}
