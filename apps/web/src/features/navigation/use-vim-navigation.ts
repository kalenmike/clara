import { useSyncExternalStore } from 'react'
import {
  readVimNavigation,
  saveVimNavigation,
  subscribeVimNavigation,
} from '@/features/navigation/vim-navigation'

export function useVimNavigation() {
  const enabled = useSyncExternalStore(subscribeVimNavigation, readVimNavigation, () => false)
  return { enabled, setEnabled: saveVimNavigation }
}
