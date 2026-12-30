import type { ClaraHarnessConnection } from '@clara/api-contract'
import { harnessSupports } from '@/features/harness/capabilities'

export type DirectoryBrowserAvailability =
  { available: true; hint?: undefined } | { available: false; hint: string }

type Separator = '/' | '\\'

interface ParsedAbsolutePath {
  root: string
  separator: Separator
  segments: string[]
}

function splitPathSegments(value: string): string[] {
  return value.split(/[\\/]+/).filter((segment) => segment.length > 0)
}

function collapsePathSegments(segments: readonly string[]): string[] {
  const collapsed: string[] = []
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      collapsed.pop()
      continue
    }
    collapsed.push(segment)
  }
  return collapsed
}

function parseAbsolutePath(value: string): ParsedAbsolutePath | undefined {
  const drive = /^([A-Za-z]:)([\\/])([\s\S]*)$/.exec(value)
  if (drive) {
    const separator: Separator = drive[2] === '\\' ? '\\' : '/'
    return { root: drive[1], separator, segments: splitPathSegments(drive[3]) }
  }

  if (value.startsWith('\\\\')) {
    const [server, share, ...rest] = splitPathSegments(value.slice(2))
    if (!server) return undefined
    const root = share === undefined ? `\\\\${server}` : `\\\\${server}\\${share}`
    return { root, separator: '\\', segments: rest }
  }

  if (value.startsWith('/')) {
    return { root: '/', separator: '/', segments: splitPathSegments(value) }
  }

  if (value.startsWith('\\')) {
    return { root: '\\', separator: '\\', segments: splitPathSegments(value) }
  }

  return undefined
}

function formatAbsolutePath(
  root: string,
  separator: Separator,
  segments: readonly string[]
): string {
  if (root === '/') {
    return segments.length === 0 ? '/' : `/${segments.join(separator)}`
  }
  if (root === '\\') {
    return segments.length === 0 ? '\\' : `\\${segments.join(separator)}`
  }
  if (/^[A-Za-z]:$/.test(root)) {
    return `${root}${separator}${segments.join(separator)}`
  }
  return segments.length === 0 ? root : `${root}${separator}${segments.join(separator)}`
}

function resolveAgainstBase(base: string, relative: string): string | undefined {
  const parsedBase = parseAbsolutePath(base)
  if (!parsedBase) return undefined

  const separator: Separator =
    base.includes('\\') || relative.includes('\\') || parsedBase.separator === '\\' ? '\\' : '/'
  const segments = collapsePathSegments([...parsedBase.segments, ...splitPathSegments(relative)])
  return formatAbsolutePath(parsedBase.root, separator, segments)
}

function knownPath(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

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

/** Filter hidden folders out of a directory listing unless hidden entries are shown. */
export function filterVisibleDirectoryEntries<T extends { name: string }>(
  entries: readonly T[],
  showHidden: boolean
): T[] {
  return showHidden ? [...entries] : entries.filter((entry) => !entry.name.startsWith('.'))
}

/** Resolve a path typed into the folder picker against the picker's current folder or home. */
export function resolveTypedDirectoryPath(
  input: string,
  context: { currentPath?: string; home?: string }
): string | undefined {
  const trimmed = input.trim()
  if (!trimmed) return undefined

  const home = knownPath(context.home)
  if (trimmed === '~') return home

  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    if (!home) return trimmed
    return resolveAgainstBase(home, trimmed.slice(2)) ?? trimmed
  }

  const absolute = parseAbsolutePath(trimmed)
  if (absolute) {
    return formatAbsolutePath(
      absolute.root,
      absolute.separator,
      collapsePathSegments(absolute.segments)
    )
  }

  const base = knownPath(context.currentPath) ?? home
  if (!base) return trimmed
  return resolveAgainstBase(base, trimmed) ?? trimmed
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
