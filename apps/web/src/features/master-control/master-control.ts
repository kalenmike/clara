import { ClaraApiError } from '@clara/sdk'
import { isChatPath, returnRoutePath, threadRouteAt } from '@/lib/routes'

export type MasterControlKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented' | 'isComposing'
>

/** Overlays that own the keyboard. Master Control never stacks on top of them. */
export const MASTER_CONTROL_YIELD_SELECTOR = [
  '[role="dialog"]',
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="context-menu-content"]',
  '[data-slot="select-content"]',
  '[data-slot="popover-content"]',
].join(', ')

export function isMasterControlShortcut(event: MasterControlKeyEvent): boolean {
  if (event.defaultPrevented || event.isComposing) return false
  if (event.altKey || event.shiftKey) return false
  if (!event.ctrlKey && !event.metaKey) return false
  return event.key.toLowerCase() === 'p'
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const THREAD_URL_PATH = /\/s\/[^/\s?#]+\/t\/[^/\s?#]+/

function threadIDFromURL(text: string): string | null {
  const path = THREAD_URL_PATH.exec(text)?.[0]
  return path ? (threadRouteAt(path)?.threadID ?? null) : null
}

/** The thread ID in pasted text: a bare ID, or the one inside a Clara thread URL. */
export function parseThreadReference(text: string): string {
  const id = threadIDFromURL(text) ?? text.trim()
  return UUID.test(id) ? id.toLowerCase() : id
}

/** True when a general search is clearly a pasted thread reference. */
export function looksLikeThreadReference(text: string): boolean {
  return threadIDFromURL(text) !== null || UUID.test(text.trim())
}

/** The thread exists, but no Space holds it, so it has no route to open. */
export class ThreadWithoutSpaceError extends Error {
  constructor() {
    super('This thread is not in a Space. Add its project to a Space, then try again.')
    this.name = 'ThreadWithoutSpaceError'
  }
}

export function threadLookupError(error: unknown): string {
  if (error instanceof ClaraApiError && error.code === 'thread_unknown') {
    return 'No thread with that ID was found on this hub.'
  }
  if (error instanceof Error && error.message) return error.message
  return 'The thread could not be looked up. Try again.'
}

/**
 * Where the Chat command goes: the chat route the person came from, or the
 * remembered session route. Null when a chat route is already open.
 */
export function chatReturnPath(
  location: { pathname: string; state: unknown },
  fallback?: string
): string | null {
  return isChatPath(location.pathname) ? null : returnRoutePath(location.state, fallback)
}

/** Every word of the query must appear in the command's label or keywords. */
export function matchesCommand(
  command: { label: string; keywords?: string },
  query: string
): boolean {
  const text = `${command.label} ${command.keywords ?? ''}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}
