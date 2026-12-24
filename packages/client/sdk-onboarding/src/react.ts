import { useEffect, useState, useSyncExternalStore } from 'react'
import { Onboarding, type OnboardingOptions, type OnboardingSnapshot } from './onboarding.ts'

/** Run first-run setup for the life of the component. Options are read once. */
export function useOnboarding(options: OnboardingOptions): OnboardingSnapshot & {
  onboarding: Onboarding
} {
  const [onboarding] = useState(() => new Onboarding(options))
  const snapshot = useSyncExternalStore(
    onboarding.subscribe,
    onboarding.getSnapshot,
    onboarding.getSnapshot
  )
  useEffect(() => {
    void onboarding.check()
  }, [onboarding])
  return { ...snapshot, onboarding }
}
