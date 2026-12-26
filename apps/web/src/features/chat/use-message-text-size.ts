import { useCallback, useSyncExternalStore } from 'react'
import {
  readMessageTextSize,
  saveMessageTextSize,
  subscribeMessageTextSize,
  type MessageTextSize,
} from '@/features/chat/message-text-size'

export function useMessageTextSize() {
  const size = useSyncExternalStore(
    subscribeMessageTextSize,
    readMessageTextSize,
    readMessageTextSize
  )

  const setSize = useCallback((next: MessageTextSize) => {
    saveMessageTextSize(next)
  }, [])

  return { size, setSize }
}
