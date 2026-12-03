import { useCallback, useSyncExternalStore } from 'react'
import {
  readVerbosity,
  setVerbosityLevel,
  subscribeVerbosity,
  type VerbosityLevel,
} from '@/features/chat/verbosity'

export function useVerbosity() {
  const verbosity = useSyncExternalStore(subscribeVerbosity, readVerbosity, readVerbosity)

  const setLevel = useCallback((level: VerbosityLevel, enabled: boolean) => {
    setVerbosityLevel(level, enabled)
  }, [])

  return { verbosity, setLevel }
}
