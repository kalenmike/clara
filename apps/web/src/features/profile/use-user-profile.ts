import { useSyncExternalStore } from 'react'
import { readUserProfile, subscribeUserProfile } from './user-profile'

export function useUserProfile() {
  return useSyncExternalStore(subscribeUserProfile, readUserProfile, readUserProfile)
}
