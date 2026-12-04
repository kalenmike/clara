/** Canonical web routes shared by navigation, redirects, and links. */
export const CHAT_PATH = '/'
export const SETTINGS_PATH = '/settings'
export const SETTINGS_PROJECTS_PATH = '/settings/projects'

export function projectHomePath(projectID: string): string {
  return `/p/${encodeURIComponent(projectID)}`
}

/**
 * Where to go after closing a session: its project start view when known, so
 * the open project stays explicit and never re-resolves from ambient state.
 */
export function projectHomeOrChatPath(projectID: string | null | undefined): string {
  return projectID && projectID !== 'global' ? projectHomePath(projectID) : CHAT_PATH
}

export function settingsProjectPath(projectID: string): string {
  return `${SETTINGS_PROJECTS_PATH}/${encodeURIComponent(projectID)}`
}

/** Routes that keep the project sidebar and the session header. */
export function isChatPath(pathname: string): boolean {
  return pathname === CHAT_PATH || /^\/p\/[^/]+(?:\/s\/[^/]+)?\/?$/.test(pathname)
}

/** Routes that mount a session transcript and its composer dock. */
export function isSessionPath(pathname: string): boolean {
  return /^\/p\/[^/]+\/s\/[^/]+\/?$/.test(pathname)
}
