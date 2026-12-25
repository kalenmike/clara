import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  HarnessSetup,
  type HarnessSetupOptions,
  type HarnessSetupSnapshot,
} from './harness-setup.ts'
import { Onboarding, type OnboardingOptions, type OnboardingSnapshot } from './onboarding.ts'
import {
  ProjectSetup,
  type ProjectSetupOptions,
  type ProjectSetupSnapshot,
} from './project-setup.ts'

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

/** Connect a first harness for the life of the component. Options are read once. */
export function useHarnessSetup(options: HarnessSetupOptions): HarnessSetupSnapshot & {
  setup: HarnessSetup
} {
  const [setup] = useState(() => new HarnessSetup(options))
  const snapshot = useSyncExternalStore(setup.subscribe, setup.getSnapshot, setup.getSnapshot)
  useEffect(() => {
    void setup.detect()
    return setup.close
  }, [setup])
  return { ...snapshot, setup }
}

/** Create a first Space and project. Options are read once. */
export function useProjectSetup(options: ProjectSetupOptions): ProjectSetupSnapshot & {
  setup: ProjectSetup
} {
  const [setup] = useState(() => new ProjectSetup(options))
  const snapshot = useSyncExternalStore(setup.subscribe, setup.getSnapshot, setup.getSnapshot)
  return { ...snapshot, setup }
}
