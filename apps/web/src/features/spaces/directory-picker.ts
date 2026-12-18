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

/** Whether the selected harness can open the host folder picker and why not. */
export function directoryBrowserAvailability(
  harness: Pick<ClaraHarnessConnection, 'online' | 'capabilities'> | undefined
): DirectoryBrowserAvailability {
  if (!harness) {
    return { available: false, hint: 'Choose a harness to browse its folders.' }
  }
  if (!harness.online) {
    return {
      available: false,
      hint: 'This harness is offline. Enter a directory path manually, or browse when it reconnects.',
    }
  }
  if (!harnessSupports(harness, 'directories.list')) {
    return {
      available: false,
      hint: 'This harness adapter cannot browse folders. Enter a path manually or update the adapter.',
    }
  }
  return { available: true }
}
