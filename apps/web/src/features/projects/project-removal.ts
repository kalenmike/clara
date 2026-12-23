import type { ClaraHarnessConnection, ClaraProject } from '@clara/api-contract'
import { harnessSupports } from '@/features/harness/capabilities'

/** Harnesses that are offline or whose adapter cannot delete project threads. */
export function harnessesKeepingThreads(
  project: ClaraProject,
  harnesses: readonly ClaraHarnessConnection[] | undefined
): string[] {
  const names = new Map<string, string>()
  for (const location of project.locations) {
    const harness = harnesses?.find((item) => item.harnessID === location.harnessID)
    if (location.online && harnessSupports(harness, 'projects.delete')) continue
    names.set(location.harnessID, location.harnessLabel || location.harnessKind)
  }
  return [...names.values()]
}
