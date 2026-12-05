/**
 * The composer lives inside a chat and keeps one tab per thread the person
 * has worked in. A tab stays only when its composer has input; closing it keeps
 * the local draft but removes the shortcut back to it.
 */
export type ComposerMode = 'pinned' | 'maximized' | 'minimized'

export type ComposerTarget = {
  threadID: string
  spaceID?: string
}

export function routeComposerTarget(
  spaceID: string | undefined,
  threadID: string | undefined
): ComposerTarget | null {
  if (!threadID) return null
  return { threadID, spaceID }
}

export function composerReturnPath(target: ComposerTarget | null): string | null {
  if (!target?.spaceID) return null
  return `/s/${target.spaceID}/t/${target.threadID}`
}

export function composerThreadTitle(title: string | undefined): string {
  const trimmed = title?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : 'Untitled thread'
}
