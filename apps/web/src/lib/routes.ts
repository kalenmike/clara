/** Canonical web routes shared by navigation, redirects, and links. */
export const CHAT_PATH = '/'
export const SETTINGS_PATH = '/settings'
export const SETTINGS_SPACES_PATH = '/settings/spaces'

export function spaceHomePath(spaceID: string): string {
  return `/s/${encodeURIComponent(spaceID)}`
}

export function threadPath(spaceID: string, threadID: string): string {
  return `${spaceHomePath(spaceID)}/t/${encodeURIComponent(threadID)}`
}

/**
 * Where to go after closing a thread: its space start view when known, so the
 * open space stays explicit and never re-resolves from ambient state.
 */
export function spaceHomeOrChatPath(spaceID: string | null | undefined): string {
  return spaceID ? spaceHomePath(spaceID) : CHAT_PATH
}

export function settingsSpacePath(spaceID: string): string {
  return `${SETTINGS_SPACES_PATH}/${encodeURIComponent(spaceID)}`
}

/** History state passed by sidebar links that open a full-window destination. */
export type ReturnRouteState = { from?: string }

/**
 * Where a full-window destination's close button returns. Sidebar links carry
 * the chat route they came from; direct visits and invalid values fall back to
 * the remembered chat route, then chat.
 */
export function returnRoutePath(state: unknown, fallback: string = CHAT_PATH): string {
  const from = state && typeof state === 'object' ? (state as ReturnRouteState).from : undefined
  return chatRoute(from) ?? chatRoute(fallback) ?? CHAT_PATH
}

function chatRoute(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null
  const pathname = value.split(/[?#]/, 1)[0] ?? value
  return isChatPath(pathname) ? value : null
}

/** Routes that keep the space sidebar and the thread header. */
export function isChatPath(pathname: string): boolean {
  return pathname === CHAT_PATH || /^\/s\/[^/]+(?:\/t\/[^/]+)?\/?$/.test(pathname)
}

/** Routes that open a Space without a thread. */
export function isSpaceHomePath(pathname: string): boolean {
  return /^\/s\/[^/]+\/?$/.test(pathname)
}

/** Routes that mount a thread transcript and its composer dock. */
export function isThreadPath(pathname: string): boolean {
  return /^\/s\/[^/]+\/t\/[^/]+\/?$/.test(pathname)
}

/** Decoded Space and thread IDs when the pathname is a thread transcript route. */
export function threadRouteAt(pathname: string): { spaceID: string; threadID: string } | null {
  if (!isThreadPath(pathname)) return null
  const match = /^\/s\/([^/]+)\/t\/([^/]+)\/?$/.exec(pathname)
  if (!match) return null
  const spaceID = decodePathSegment(match[1])
  const threadID = decodePathSegment(match[2])
  if (spaceID === undefined || threadID === undefined) return null
  return { spaceID, threadID }
}

/** True when the pathname is the transcript route for this Space and thread. */
export function isThreadPathFor(pathname: string, spaceID: string, threadID: string): boolean {
  const route = threadRouteAt(pathname)
  return route?.spaceID === spaceID && route.threadID === threadID
}

function decodePathSegment(segment: string | undefined): string | undefined {
  if (!segment) return undefined
  try {
    return decodeURIComponent(segment)
  } catch {
    return undefined
  }
}
