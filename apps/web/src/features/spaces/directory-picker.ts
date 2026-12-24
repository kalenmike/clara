import type { ClaraHarnessConnection } from '@clara/api-contract'
import { harnessSupports } from '@/features/harness/capabilities'

export type DirectoryBrowserAvailability =
  { available: true; hint?: undefined } | { available: false; hint: string }

/** Normalize an optional directory supplied as the picker's starting point. */
export function trimDirectoryPickerPath(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/** Normalize the relative folder name typed into the new-folder form. */
export function normalizeNewDirectoryPath(value: string): string {
  return value.trim()
}

/** A new folder needs a loaded parent directory and a non-empty relative path. */
export function canSubmitNewDirectory(value: string, hasParent: boolean): boolean {
  return hasParent && normalizeNewDirectoryPath(value).length > 0
}

/**
 * If the requested starting folder fails to list, fall back to home once so the
 * picker does not trap the person on an error for a bad initial path.
 */
export function shouldFallbackFromInitialDirectory(params: {
  open: boolean
  currentPath: string | undefined
  initialPath: string | undefined
  isError: boolean
  alreadyFellBack: boolean
}): boolean {
  return (
    params.open &&
    !params.alreadyFellBack &&
    params.initialPath !== undefined &&
    params.currentPath === params.initialPath &&
    params.isError
  )
}

/** The harness that can list a device's folders, or the best one to explain why not. */
export function deviceBrowserHarness<
  T extends Pick<ClaraHarnessConnection, 'online' | 'capabilities'>,
>(harnesses: readonly T[]): T | undefined {
  return (
    harnesses.find((harness) => harness.online && harnessSupports(harness, 'directories.list')) ??
    harnesses.find((harness) => harness.online) ??
    harnesses[0]
  )
}

/** Whether the selected harness can open the host folder picker and why not. */
export function directoryBrowserAvailability(
  harness: Pick<ClaraHarnessConnection, 'online' | 'capabilities'> | undefined
): DirectoryBrowserAvailability {
  if (!harness) {
    return { available: false, hint: 'Choose a device to browse its folders.' }
  }
  if (!harness.online) {
    return {
      available: false,
      hint: 'This device is offline. Enter a directory path manually, or browse when it reconnects.',
    }
  }
  if (!harnessSupports(harness, 'directories.list')) {
    return {
      available: false,
      hint: 'This device cannot browse folders. Enter a path manually or update the adapter.',
    }
  }
  return { available: true }
}
