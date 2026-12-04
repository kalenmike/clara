/** Canonical web routes shared by navigation, redirects, and links. */
export const CHAT_PATH = '/'
export const SETTINGS_PATH = '/settings'
export const SETTINGS_SPACES_PATH = '/settings/spaces'

export function spaceHomePath(spaceID: string): string {
  return `/s/${encodeURIComponent(spaceID)}`
}

/**
 * Where to go after closing a session: its space start view when known, so the
 * open space stays explicit and never re-resolves from ambient state.
 */
export function spaceHomeOrChatPath(spaceID: string | null | undefined): string {
  return spaceID ? spaceHomePath(spaceID) : CHAT_PATH
}

export function settingsSpacePath(spaceID: string): string {
  return `${SETTINGS_SPACES_PATH}/${encodeURIComponent(spaceID)}`
}

/** Routes that keep the space sidebar and the session header. */
export function isChatPath(pathname: string): boolean {
  return pathname === CHAT_PATH || /^\/s\/[^/]+(?:\/s\/[^/]+)?\/?$/.test(pathname)
}

/** Routes that mount a session transcript and its composer dock. */
export function isSessionPath(pathname: string): boolean {
  return /^\/s\/[^/]+\/s\/[^/]+\/?$/.test(pathname)
}
